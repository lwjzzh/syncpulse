import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import {
  classifyFileCategory,
  computeSyncthingBlockSize,
  type BootstrapPayload,
  type LinkMode,
  type StorageMode,
  type WsServerEvent,
} from './src/shared/types.ts';
import {
  computeStorageSummary,
  generateDeviceToken,
  getAllDevices,
  getAllFiles,
  getAllSyncFolders,
  getAllTransfers,
  getConfiguredEnvPasscode,
  getDb,
  getSettings,
  hashToken,
  mapDeviceRow,
  mapFileRow,
  mapTransferRow,
  mapVersionRow,
} from './server/db.ts';
import {
  assembleBlocksToVault,
  ensureStorageDirectories,
  hasBlock,
  isValidSha256,
  normalizeRelPath,
  removeVaultFile,
  renameVaultFile,
  replaceVaultFile,
  resolveConfinedPath,
  VAULT_DIR,
  writeBlock,
} from './server/storage.ts';
import {
  generateOneClickWindowsInstaller,
  generateWindowsAgentBundle,
} from './server/windowsAgentGenerator.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// In-memory session store for authenticated web console sessions
const activeSessions = new Map<string, { createdAt: number; expiresAt: number }>();
const SESSION_TTL_MS = 1000 * 60 * 60 * 24;

// Sliding-window brute-force guard for /api/auth/unlock & /api/devices/pair (max 5 failed attempts per 5 minutes)
const unlockAttempts = new Map<string, number[]>();
const pairAttempts = new Map<string, number[]>();
const UNLOCK_WINDOW_MS = 5 * 60 * 1000;
const UNLOCK_MAX_ATTEMPTS = 5;

const SAFE_INLINE_EXACT_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
]);

function isSafeInlineMime(mime: string): boolean {
  const normalized = mime.split(';')[0].trim().toLowerCase();
  if (normalized.startsWith('video/') || normalized.startsWith('audio/')) {
    return true;
  }
  return SAFE_INLINE_EXACT_MIMES.has(normalized);
}

// Temporary newly-created device plain tokens (in-memory only for immediate copy/download)
const recentDeviceTokens = new Map<string, string>();

// Short-lived 6-digit LAN pairing codes per device (10 min expiry)
const pairingCodes = new Map<string, { code: string; expiresAt: number }>();

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const [token, sess] of activeSessions.entries()) {
    if (sess.expiresAt <= now) activeSessions.delete(token);
  }
}

function issueSessionToken(): string {
  pruneExpiredSessions();
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  activeSessions.set(token, { createdAt: now, expiresAt: now + SESSION_TTL_MS });
  return token;
}

function getBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim() || null;
  }
  return null;
}

function verifyPasscodeHash(passcode: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(passcode, salt, 32);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function createPasscodeHash(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifyRequestAuth(req: Request, allowQueryToken = false): boolean {
  // 1. Check Bearer session token
  const bearer = getBearerToken(req);
  if (bearer) {
    const sess = activeSessions.get(bearer);
    if (sess && sess.expiresAt > Date.now()) {
      return true;
    }
  }

  // 2. Check Windows Sync Agent X-Device-Token header
  const deviceToken = req.headers['x-device-token'];
  const deviceId = req.headers['x-device-id'];
  if (typeof deviceToken === 'string' && typeof deviceId === 'string') {
    const row = getDb()
      .prepare('SELECT token_hash FROM devices WHERE id = ?')
      .get(deviceId) as { token_hash: string } | undefined;
    if (row) {
      const providedHash = Buffer.from(hashToken(deviceToken), 'hex');
      const storedHash = Buffer.from(row.token_hash, 'hex');
      if (providedHash.length === storedHash.length && crypto.timingSafeEqual(providedHash, storedHash)) {
        return true;
      }
    }
  }

  // 3. Query token is permitted ONLY on explicit binary download/streaming GET routes
  if (allowQueryToken && req.method === 'GET' && typeof req.query.token === 'string') {
    const sess = activeSessions.get(req.query.token);
    if (sess && sess.expiresAt > Date.now()) {
      return true;
    }
  }

  return false;
}

function isSameOriginRequest(req: Request): boolean {
  const secFetchSite = req.headers['sec-fetch-site'];
  if (typeof secFetchSite === 'string' && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }
  const origin = req.headers.origin;
  if (!origin) return true;
  const rawHost = req.headers['x-forwarded-host'] || req.headers.host || '';
  const expectedHost = String(rawHost).split(',')[0].trim();
  if (!expectedHost) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host === expectedHost;
  } catch {
    return false;
  }
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!verifyRequestAuth(req, false)) {
    res.status(401).json({ error: '需要有效会话或设备同步令牌' });
    return;
  }
  next();
}

function requireDownloadAuth(req: Request, res: Response, next: NextFunction): void {
  if (!verifyRequestAuth(req, true)) {
    res.status(401).json({ error: '需要有效会话或设备同步令牌' });
    return;
  }
  next();
}

function formatConflictTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${y}${m}${d}-${hh}${mm}${ss}`;
}

function buildSyncthingConflictName(fileName: string, deviceId: string): string {
  const shortDev = deviceId.replace(/[^A-Za-z0-9]/g, '').slice(0, 7).toUpperCase() || 'NODE001';
  const ts = formatConflictTimestamp();
  const lastDot = fileName.lastIndexOf('.');
  if (lastDot > 0) {
    const base = fileName.slice(0, lastDot);
    const ext = fileName.slice(lastDot);
    return `${base}.sync-conflict-${ts}-${shortDev}${ext}`;
  }
  return `${fileName}.sync-conflict-${ts}-${shortDev}`;
}

async function startServer(): Promise<void> {
  ensureStorageDirectories();
  getDb();

  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  const clients = new Set<WebSocket>();

  function broadcast(type: WsServerEvent['type'], payload: unknown): void {
    const msg = JSON.stringify({
      type,
      payload,
      timestamp: new Date().toISOString(),
    } satisfies WsServerEvent);
    for (const client of clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
    }
  }

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws') {
      return;
    }
    const token = url.searchParams.get('token') || '';
    const sess = activeSessions.get(token);
    if (!sess || sess.expiresAt <= Date.now()) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.send(
      JSON.stringify({
        type: 'connected',
        payload: { connectedClients: clients.size },
        timestamp: new Date().toISOString(),
      } satisfies WsServerEvent)
    );
    ws.on('close', () => {
      clients.delete(ws);
    });
  });

  // Strict same-origin guard on /api (no wildcard CORS)
  app.use('/api', (req, res, next) => {
    if (req.headers.origin && isSameOriginRequest(req)) {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Token, X-Device-Id, X-Block-Hash');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.use(express.json({ limit: '6mb' }));

  // ==================== Auth & Personal Passcode Routes ====================

  app.get('/api/auth/status', (_req, res) => {
    const settings = getSettings();
    res.json({
      passcodeProtected: settings.passcodeProtected,
      passcodeFromEnv: settings.passcodeFromEnv,
    });
  });

  app.post('/api/auth/session', (req, res) => {
    if (!isSameOriginRequest(req)) {
      res.status(403).json({ error: '仅允许同源桌面控制台建立会话' });
      return;
    }
    const settings = getSettings();
    if (settings.passcodeProtected) {
      res.status(401).json({ requiresPasscode: true, error: '已开启个人访问口令，请输入口令解锁' });
      return;
    }
    const token = issueSessionToken();
    res.json({ token, requiresPasscode: false });
  });

  app.post('/api/auth/unlock', (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const recent = (unlockAttempts.get(clientIp) || []).filter((ts) => now - ts < UNLOCK_WINDOW_MS);
    if (recent.length >= UNLOCK_MAX_ATTEMPTS) {
      res.status(429).json({ error: '口令尝试次数过多，请 5 分钟后再试' });
      return;
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!passcode) {
      res.status(400).json({ error: '请输入访问口令' });
      return;
    }
    const envPass = getConfiguredEnvPasscode();
    if (envPass) {
      const a = Buffer.from(passcode);
      const b = Buffer.from(envPass);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        unlockAttempts.set(clientIp, [...recent, now]);
        res.status(401).json({ error: '访问口令不正确' });
        return;
      }
      unlockAttempts.delete(clientIp);
      res.json({ token: issueSessionToken() });
      return;
    }

    const row = getDb()
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('passcodeHash') as { value: string } | undefined;
    if (!row || !verifyPasscodeHash(passcode, row.value)) {
      unlockAttempts.set(clientIp, [...recent, now]);
      res.status(401).json({ error: '访问口令不正确' });
      return;
    }
    unlockAttempts.delete(clientIp);
    res.json({ token: issueSessionToken() });
  });

  app.post('/api/auth/passcode', requireAuth, (req, res) => {
    const envPass = getConfiguredEnvPasscode();
    if (envPass) {
      res.status(400).json({ error: '当前由服务端环境变量托管，请在服务端环境变量中修改' });
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!passcode) {
      getDb().prepare('DELETE FROM settings WHERE key = ?').run('passcodeHash');
      broadcast('settings:updated', getSettings());
      res.json({ ok: true, settings: getSettings() });
      return;
    }
    if (passcode.length < 4) {
      res.status(400).json({ error: '口令长度至少为 4 位' });
      return;
    }
    const hashed = createPasscodeHash(passcode);
    getDb().prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('passcodeHash', hashed);

    // Revoke all other pre-existing sessions so newly locked console cannot be accessed by old tokens
    const callerToken = getBearerToken(req);
    for (const token of activeSessions.keys()) {
      if (token !== callerToken) {
        activeSessions.delete(token);
      }
    }

    broadcast('settings:updated', getSettings());
    res.json({ ok: true, settings: getSettings() });
  });

  // ==================== Bootstrap ====================

  app.get('/api/bootstrap', requireAuth, (_req, res) => {
    const payload: BootstrapPayload = {
      files: getAllFiles(),
      devices: getAllDevices(),
      syncFolders: getAllSyncFolders(),
      transfers: getAllTransfers(),
      storage: computeStorageSummary(),
      settings: getSettings(),
    };
    res.json(payload);
  });

  // ==================== Files, Versions, Storage Optimization & Conflicts ====================

  app.get('/api/files', requireAuth, (_req, res) => {
    res.json({ files: getAllFiles() });
  });

  app.get('/api/files/:id/versions', requireAuth, (req, res) => {
    const rows = getDb()
      .prepare('SELECT * FROM file_versions WHERE file_id = ? ORDER BY version DESC, created_at DESC')
      .all(req.params.id) as Record<string, unknown>[];
    res.json({ versions: rows.map(mapVersionRow) });
  });

  app.get('/api/files/:id/download', requireDownloadAuth, (req, res) => {
    const row = getDb()
      .prepare('SELECT * FROM files WHERE id = ?')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: '文件不存在' });
      return;
    }
    const file = mapFileRow(row);
    let fullPath: string;
    try {
      fullPath = resolveConfinedPath(VAULT_DIR, file.relPath);
    } catch {
      res.status(400).json({ error: '非法文件路径' });
      return;
    }

    // Update last accessed timestamp
    const now = new Date().toISOString();
    getDb().prepare('UPDATE files SET last_accessed_at = ? WHERE id = ?').run(now, file.id);

    if (!fs.existsSync(fullPath)) {
      // Provide clean metadata manifest download for pre-seeded large video entries whose multi-GB raw payload isn't bundled in container
      const manifest = JSON.stringify(
        {
          fileName: file.name,
          relPath: file.relPath,
          sizeBytes: file.sizeBytes,
          blockSize: file.blockSize,
          blockCount: file.blockCount,
          fileHash: file.fileHash,
          storageMode: file.storageMode,
          note: '此为演示索引记录；您自行上传的视频与文档均会以真实实体文件落盘并支持原片流式播放与下载。',
        },
        null,
        2
      );
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.name + '.syncpulse-meta.json')}`);
      res.send(manifest);
      return;
    }

    const stat = fs.statSync(fullPath);
    const range = req.headers.range;
    const rawMime = file.mimeType || 'application/octet-stream';
    const allowInline = req.query.inline === '1' && isSafeInlineMime(rawMime);

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', allowInline ? rawMime : 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');

    if (!allowInline) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`);
    }

    if (range) {
      const match = /bytes=(\d*)-(\d*)/.exec(range);
      const start = match && match[1] ? parseInt(match[1], 10) : 0;
      const end = match && match[2] ? Math.min(parseInt(match[2], 10), stat.size - 1) : stat.size - 1;
      if (start >= stat.size || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(fullPath, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(stat.size));
    fs.createReadStream(fullPath).pipe(res);
  });

  app.patch('/api/files/:id/storage-mode', requireAuth, (req, res) => {
    const mode = req.body?.storageMode as StorageMode;
    if (mode !== 'local_mirror' && mode !== 'cloud_placeholder') {
      res.status(400).json({ error: '无效的存储模式' });
      return;
    }
    const existing = getDb().prepare('SELECT * FROM files WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: '文件不存在' });
      return;
    }
    const now = new Date().toISOString();
    getDb()
      .prepare('UPDATE files SET storage_mode = ?, last_accessed_at = ? WHERE id = ?')
      .run(mode, mode === 'local_mirror' ? now : String(existing.last_accessed_at), req.params.id);

    const updated = mapFileRow(getDb().prepare('SELECT * FROM files WHERE id = ?').get(req.params.id) as Record<string, unknown>);
    const storage = computeStorageSummary();
    broadcast('file:updated', updated);
    broadcast('storage:updated', storage);
    res.json({ file: updated, storage });
  });

  app.post('/api/storage/reclaim-cold', requireAuth, (req, res) => {
    const thresholdDays = Math.max(1, Number(req.body?.daysThreshold || getSettings().coldVideoDaysThreshold || 30));
    const cutoffIso = new Date(Date.now() - thresholdDays * 86400 * 1000).toISOString();

    const targets = getDb()
      .prepare(`
        SELECT id FROM files
        WHERE category = 'video'
          AND storage_mode = 'local_mirror'
          AND last_accessed_at <= ?
      `)
      .all(cutoffIso) as Array<{ id: string }>;

    const updateStmt = getDb().prepare("UPDATE files SET storage_mode = 'cloud_placeholder' WHERE id = ?");
    for (const t of targets) {
      updateStmt.run(t.id);
      const updated = mapFileRow(getDb().prepare('SELECT * FROM files WHERE id = ?').get(t.id) as Record<string, unknown>);
      broadcast('file:updated', updated);
    }

    const storage = computeStorageSummary();
    broadcast('storage:updated', storage);
    res.json({ reclaimedCount: targets.length, storage, files: getAllFiles() });
  });

  app.post('/api/files/:id/simulate-conflict', requireAuth, (req, res) => {
    const row = getDb().prepare('SELECT * FROM files WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: '文件不存在' });
      return;
    }
    const primary = mapFileRow(row);
    const conflictDeviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : 'PC-B-7F2A';
    const conflictDeviceName =
      typeof req.body?.deviceName === 'string' ? req.body.deviceName : '电脑B';

    const conflictName = buildSyncthingConflictName(primary.name, conflictDeviceId);
    const folderPrefix = primary.relPath.includes('/') ? primary.relPath.slice(0, primary.relPath.lastIndexOf('/') + 1) : '';
    const conflictRelPath = `${folderPrefix}${conflictName}`;
    const conflictId = `conflict-${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    const conflictSize = Math.round(primary.sizeBytes * 1.03) + 4096;
    const conflictHash = crypto.createHash('sha256').update(`${conflictId}:${now}`).digest('hex');

    getDb()
      .prepare(`
        INSERT INTO files (
          id, name, rel_path, folder, folder_id, category, mime_type, size_bytes,
          block_size, block_count, file_hash, duration_sec, thumbnail_url,
          storage_mode, sync_state, version, origin_device_id, origin_device_name,
          is_conflict, conflict_of_id, last_accessed_at, updated_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        conflictId,
        conflictName,
        conflictRelPath,
        primary.folder,
        primary.folderId,
        primary.category,
        primary.mimeType,
        conflictSize,
        primary.blockSize,
        Math.max(1, Math.ceil(conflictSize / primary.blockSize)),
        conflictHash,
        primary.durationSec,
        primary.thumbnailUrl,
        'local_mirror',
        'conflict',
        primary.version,
        conflictDeviceId,
        conflictDeviceName,
        1,
        primary.id,
        now,
        now,
        now
      );

    getDb().prepare("UPDATE files SET sync_state = 'conflict', updated_at = ? WHERE id = ?").run(now, primary.id);
    getDb()
      .prepare(`
        INSERT INTO file_versions (
          id, file_id, version, size_bytes, file_hash, device_name, note,
          is_conflict_copy, conflict_filename, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        `ver-${crypto.randomBytes(6).toString('hex')}`,
        primary.id,
        primary.version,
        conflictSize,
        conflictHash,
        conflictDeviceName,
        '多端并发编辑检测到版本分叉，已按 Syncthing 规范保留冲突副本',
        1,
        conflictName,
        now
      );

    const updatedPrimary = mapFileRow(getDb().prepare('SELECT * FROM files WHERE id = ?').get(primary.id) as Record<string, unknown>);
    const createdConflict = mapFileRow(getDb().prepare('SELECT * FROM files WHERE id = ?').get(conflictId) as Record<string, unknown>);
    const storage = computeStorageSummary();

    broadcast('file:updated', updatedPrimary);
    broadcast('file:synced', createdConflict);
    broadcast('folder:updated', getAllSyncFolders());
    broadcast('storage:updated', storage);
    res.json({ conflictFile: createdConflict, primaryFile: updatedPrimary, storage });
  });

  app.post('/api/files/:id/resolve-conflict', requireAuth, (req, res) => {
    const strategy = req.body?.strategy as 'keep_master' | 'use_conflict' | 'keep_both';
    if (!['keep_master', 'use_conflict', 'keep_both'].includes(strategy)) {
      res.status(400).json({ error: '无效的冲突处理策略' });
      return;
    }

    const conflictRow = getDb().prepare('SELECT * FROM files WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!conflictRow || !conflictRow.is_conflict) {
      res.status(404).json({ error: '未找到对应的冲突副本' });
      return;
    }
    const conflictFile = mapFileRow(conflictRow);
    const primaryRow = conflictFile.conflictOfId
      ? (getDb().prepare('SELECT * FROM files WHERE id = ?').get(conflictFile.conflictOfId) as Record<string, unknown> | undefined)
      : undefined;
    const now = new Date().toISOString();

    if (strategy === 'keep_master') {
      removeVaultFile(conflictFile.relPath);
      getDb().prepare('DELETE FROM files WHERE id = ?').run(conflictFile.id);
      broadcast('file:deleted', { id: conflictFile.id });
    } else if (strategy === 'use_conflict') {
      if (primaryRow) {
        const primary = mapFileRow(primaryRow);
        const nextVersion = primary.version + 1;
        replaceVaultFile(conflictFile.relPath, primary.relPath);
        getDb()
          .prepare(`
            INSERT INTO file_versions (
              id, file_id, version, size_bytes, file_hash, device_name, note,
              is_conflict_copy, conflict_filename, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)
          `)
          .run(
            `ver-${crypto.randomBytes(6).toString('hex')}`,
            primary.id,
            nextVersion,
            conflictFile.sizeBytes,
            conflictFile.fileHash,
            conflictFile.originDeviceName,
            `采用冲突副本 (${conflictFile.name}) 覆盖主版本`,
            now
          );

        getDb()
          .prepare(`
            UPDATE files
            SET size_bytes = ?, block_size = ?, block_count = ?, file_hash = ?,
                version = ?, origin_device_id = ?, origin_device_name = ?,
                updated_at = ?
            WHERE id = ?
          `)
          .run(
            conflictFile.sizeBytes,
            conflictFile.blockSize,
            conflictFile.blockCount,
            conflictFile.fileHash,
            nextVersion,
            conflictFile.originDeviceId,
            conflictFile.originDeviceName,
            now,
            primary.id
          );
      }
      removeVaultFile(conflictFile.relPath);
      getDb().prepare('DELETE FROM files WHERE id = ?').run(conflictFile.id);
      broadcast('file:deleted', { id: conflictFile.id });
    } else if (strategy === 'keep_both') {
      let cleanName = conflictFile.name.replace(/\.sync-conflict-\d{8}-\d{6}-[A-Za-z0-9]+/, '_并存版本');
      const dirPrefix = conflictFile.relPath.includes('/')
        ? conflictFile.relPath.slice(0, conflictFile.relPath.lastIndexOf('/') + 1)
        : '';
      let cleanRelPath = `${dirPrefix}${cleanName}`;

      // Prevent UNIQUE(rel_path) collision if multiple conflicts are kept
      const dup = getDb().prepare('SELECT id FROM files WHERE rel_path = ? AND id != ?').get(cleanRelPath, conflictFile.id);
      if (dup) {
        const uniqueTag = crypto.randomBytes(2).toString('hex');
        const dotIdx = cleanName.lastIndexOf('.');
        cleanName = dotIdx > 0 ? `${cleanName.slice(0, dotIdx)}_${uniqueTag}${cleanName.slice(dotIdx)}` : `${cleanName}_${uniqueTag}`;
        cleanRelPath = `${dirPrefix}${cleanName}`;
      }

      renameVaultFile(conflictFile.relPath, cleanRelPath);
      getDb()
        .prepare(`
          UPDATE files
          SET name = ?, rel_path = ?, is_conflict = 0, conflict_of_id = NULL,
              sync_state = 'synced', updated_at = ?
          WHERE id = ?
        `)
        .run(cleanName, cleanRelPath, now, conflictFile.id);
      const updatedCopy = mapFileRow(getDb().prepare('SELECT * FROM files WHERE id = ?').get(conflictFile.id) as Record<string, unknown>);
      broadcast('file:updated', updatedCopy);
    }

    if (primaryRow) {
      const remainingConflicts = (
        getDb()
          .prepare('SELECT COUNT(*) as cnt FROM files WHERE conflict_of_id = ? AND is_conflict = 1')
          .get(String(primaryRow.id)) as { cnt: number }
      ).cnt;
      getDb()
        .prepare('UPDATE files SET sync_state = ?, updated_at = ? WHERE id = ?')
        .run(remainingConflicts > 0 ? 'conflict' : 'synced', now, String(primaryRow.id));

      const updatedPrimary = mapFileRow(getDb().prepare('SELECT * FROM files WHERE id = ?').get(String(primaryRow.id)) as Record<string, unknown>);
      broadcast('file:updated', updatedPrimary);
    }

    const storage = computeStorageSummary();
    broadcast('storage:updated', storage);
    res.json({ ok: true, files: getAllFiles(), storage });
  });

  app.post('/api/files/:id/restore-version', requireAuth, (req, res) => {
    const versionId = typeof req.body?.versionId === 'string' ? req.body.versionId : '';
    const verRow = getDb()
      .prepare('SELECT * FROM file_versions WHERE id = ? AND file_id = ?')
      .get(versionId, req.params.id) as Record<string, unknown> | undefined;
    const fileRow = getDb()
      .prepare('SELECT * FROM files WHERE id = ?')
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!verRow || !fileRow) {
      res.status(404).json({ error: '未找到目标历史版本' });
      return;
    }

    const file = mapFileRow(fileRow);
    const ver = mapVersionRow(verRow);
    const nextVersion = file.version + 1;
    const now = new Date().toISOString();

    getDb()
      .prepare(`
        UPDATE files
        SET size_bytes = ?, file_hash = ?, version = ?, sync_state = 'synced', updated_at = ?
        WHERE id = ?
      `)
      .run(ver.sizeBytes, ver.fileHash, nextVersion, now, file.id);

    getDb()
      .prepare(`
        INSERT INTO file_versions (
          id, file_id, version, size_bytes, file_hash, device_name, note,
          is_conflict_copy, conflict_filename, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)
      `)
      .run(
        `ver-${crypto.randomBytes(6).toString('hex')}`,
        file.id,
        nextVersion,
        ver.sizeBytes,
        ver.fileHash,
        '主服务器版本回滚',
        `已从历史版本 v${ver.version} 恢复`,
        now
      );

    const updated = mapFileRow(getDb().prepare('SELECT * FROM files WHERE id = ?').get(file.id) as Record<string, unknown>);
    broadcast('file:updated', updated);
    res.json({ file: updated });
  });

  app.patch('/api/files/:id', requireAuth, (req, res) => {
    const row = getDb().prepare('SELECT * FROM files WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: '文件不存在' });
      return;
    }
    const existing = mapFileRow(row);
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : existing.name;
    const sanitizedName = rawName.replace(/[\\/:*?"<>|\0]/g, '').trim();
    if (!sanitizedName || sanitizedName === '.' || sanitizedName === '..') {
      res.status(400).json({ error: '文件名包含非法字符' });
      return;
    }

    let nextFolderId = existing.folderId;
    let nextFolderName = existing.folder;
    if (typeof req.body?.folderId === 'string') {
      const targetId = req.body.folderId.trim();
      if (targetId) {
        const folderRow = getDb()
          .prepare('SELECT id, name FROM sync_folders WHERE id = ?')
          .get(targetId) as { id: string; name: string } | undefined;
        if (!folderRow) {
          res.status(404).json({ error: '目标同步目录不存在' });
          return;
        }
        nextFolderId = folderRow.id;
        nextFolderName = folderRow.name;
      }
    }

    let nextRelPath: string;
    try {
      nextRelPath = normalizeRelPath(`${nextFolderName}/${sanitizedName}`);
    } catch {
      res.status(400).json({ error: '目标文件路径非法' });
      return;
    }

    const dup = getDb()
      .prepare('SELECT id FROM files WHERE rel_path = ? AND id != ?')
      .get(nextRelPath, existing.id);
    if (dup) {
      res.status(409).json({ error: '目标目录下已存在同名文件' });
      return;
    }

    if (nextRelPath !== existing.relPath) {
      renameVaultFile(existing.relPath, nextRelPath);
    }

    const now = new Date().toISOString();
    getDb()
      .prepare(`
        UPDATE files
        SET name = ?, rel_path = ?, folder = ?, folder_id = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(sanitizedName, nextRelPath, nextFolderName, nextFolderId, now, existing.id);

    const updated = mapFileRow(
      getDb().prepare('SELECT * FROM files WHERE id = ?').get(existing.id) as Record<string, unknown>
    );
    const syncFolders = getAllSyncFolders();
    broadcast('file:updated', updated);
    broadcast('folder:updated', syncFolders);
    res.json({ file: updated, syncFolders });
  });

  app.delete('/api/files/:id', requireAuth, (req, res) => {
    const row = getDb().prepare('SELECT * FROM files WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: '文件不存在' });
      return;
    }
    const file = mapFileRow(row);
    removeVaultFile(file.relPath);
    getDb().prepare('DELETE FROM file_blocks WHERE file_id = ?').run(file.id);
    getDb().prepare('DELETE FROM file_versions WHERE file_id = ?').run(file.id);
    getDb().prepare('DELETE FROM files WHERE id = ?').run(file.id);

    const storage = computeStorageSummary();
    broadcast('file:deleted', { id: file.id });
    broadcast('folder:updated', getAllSyncFolders());
    broadcast('storage:updated', storage);
    res.json({ ok: true, storage });
  });

  // ==================== Syncthing BEP-Inspired Delta & Resumable Transfer API ====================

  app.post('/api/transfers/init', requireAuth, (req, res) => {
    try {
      const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
      const rawRelPath = typeof req.body?.relPath === 'string' ? req.body.relPath : fileName;
      const requestedFolderId =
        typeof req.body?.folderId === 'string' && req.body.folderId.trim() ? req.body.folderId.trim() : null;
      const folderRow = requestedFolderId
        ? (getDb().prepare('SELECT id, name FROM sync_folders WHERE id = ?').get(requestedFolderId) as
            | { id: string; name: string }
            | undefined)
        : undefined;
      const folderId = folderRow ? folderRow.id : null;
      const folder =
        typeof req.body?.folder === 'string' && req.body.folder.trim()
          ? req.body.folder.trim()
          : folderRow?.name || '同步空间';
      const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'application/octet-stream';
      const sizeBytes = Math.max(0, Number(req.body?.sizeBytes || 0));
      const requestedBlockSize = Number(req.body?.blockSize || computeSyncthingBlockSize(sizeBytes));
      const blockSize =
        Number.isInteger(requestedBlockSize) && requestedBlockSize >= 64 * 1024 && requestedBlockSize <= 16 * 1024 * 1024
          ? requestedBlockSize
          : computeSyncthingBlockSize(sizeBytes);
      const blockHashes = Array.isArray(req.body?.blockHashes) ? (req.body.blockHashes as string[]) : [];
      const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : 'PC-A-9F3C';
      const deviceName = typeof req.body?.deviceName === 'string' ? req.body.deviceName : '电脑A';
      const linkMode: LinkMode = req.body?.linkMode === 'remote' ? 'remote' : 'lan';
      const compressionEnabled = Boolean(req.body?.compressionEnabled);
      const durationSec = typeof req.body?.durationSec === 'number' && Number.isFinite(req.body.durationSec) ? Math.round(req.body.durationSec) : null;
      const thumbnailUrl =
        typeof req.body?.thumbnailUrl === 'string' &&
        req.body.thumbnailUrl.startsWith('data:image/') &&
        req.body.thumbnailUrl.length <= 512 * 1024
          ? req.body.thumbnailUrl
          : null;
      const baseVersion = typeof req.body?.baseVersion === 'number' ? req.body.baseVersion : null;

      if (!fileName || blockHashes.length === 0 || blockHashes.length > 20000 || !blockHashes.every(isValidSha256)) {
        res.status(400).json({ error: '缺少有效的文件名或 SHA-256 分块哈希清单' });
        return;
      }

      const relPath = normalizeRelPath(rawRelPath);
      const category = classifyFileCategory(fileName, mimeType);
      const now = new Date().toISOString();

      // Check existing blocks on server (true content-addressed delta sync!)
      const reusedIndices: number[] = [];
      const missingIndices: number[] = [];
      let bytesSavedDelta = 0;

      for (let i = 0; i < blockHashes.length; i++) {
        const expectedBlockLen =
          i === blockHashes.length - 1
            ? Math.max(0, sizeBytes - i * blockSize)
            : blockSize;
        if (hasBlock(blockHashes[i])) {
          reusedIndices.push(i);
          bytesSavedDelta += expectedBlockLen;
        } else {
          missingIndices.push(i);
        }
      }

      const sessionId = `tx-${crypto.randomBytes(6).toString('hex')}`;
      getDb()
        .prepare(`
          INSERT INTO transfer_sessions (
            id, file_name, rel_path, folder, folder_id, category, mime_type, size_bytes,
            block_size, total_blocks, expected_hashes_json, received_indices_json,
            reused_indices_json, duration_sec, thumbnail_url, device_id, device_name,
            link_mode, compression_enabled, base_version, status, bytes_transferred,
            bytes_saved_delta, speed_bps, started_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          sessionId,
          fileName,
          relPath,
          folder,
          folderId,
          category,
          mimeType,
          sizeBytes,
          blockSize,
          blockHashes.length,
          JSON.stringify(blockHashes),
          '[]',
          JSON.stringify(reusedIndices),
          durationSec,
          thumbnailUrl,
          deviceId,
          deviceName,
          linkMode,
          compressionEnabled ? 1 : 0,
          baseVersion,
          'active',
          0,
          bytesSavedDelta,
          0,
          now,
          now
        );

      const session = mapTransferRow(
        getDb().prepare('SELECT * FROM transfer_sessions WHERE id = ?').get(sessionId) as Record<string, unknown>
      );
      broadcast('transfer:updated', session);
      res.json({ session, missingIndices, reusedIndices });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '初始化分块传输失败' });
    }
  });

  app.put(
    '/api/transfers/:id/block/:index',
    requireAuth,
    express.raw({ type: 'application/octet-stream', limit: '20mb' }),
    (req, res) => {
      const sessionId = req.params.id;
      const blockIndex = Number(req.params.index);
      const row = getDb()
        .prepare('SELECT * FROM transfer_sessions WHERE id = ?')
        .get(sessionId) as Record<string, unknown> | undefined;

      if (!row) {
        res.status(404).json({ error: '传输会话不存在' });
        return;
      }
      if (row.status === 'cancelled') {
        res.status(409).json({ error: '该传输任务已取消' });
        return;
      }

      const expectedHashes = JSON.parse(String(row.expected_hashes_json)) as string[];
      if (!Number.isInteger(blockIndex) || blockIndex < 0 || blockIndex >= expectedHashes.length) {
        res.status(400).json({ error: '无效的分块序号' });
        return;
      }

      const expectedHash = expectedHashes[blockIndex];
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const check = writeBlock(expectedHash, buffer);
      if (!check.verified) {
        res.status(422).json({
          error: '分块 SHA-256 校验失败，请重新传输该块',
          expected: expectedHash,
          actual: check.actualHash,
        });
        return;
      }

      const receivedSet = new Set<number>(JSON.parse(String(row.received_indices_json || '[]')) as number[]);
      const isNew = !receivedSet.has(blockIndex);
      receivedSet.add(blockIndex);

      const bytesTransferred = Number(row.bytes_transferred) + (isNew ? buffer.length : 0);
      const startedMs = new Date(String(row.started_at)).getTime();
      const elapsedSec = Math.max(0.2, (Date.now() - startedMs) / 1000);
      const speedBps = Math.round(bytesTransferred / elapsedSec);
      const now = new Date().toISOString();

      getDb()
        .prepare(`
          UPDATE transfer_sessions
          SET received_indices_json = ?, bytes_transferred = ?, speed_bps = ?,
              status = CASE WHEN status = 'paused' THEN 'paused' ELSE 'active' END,
              updated_at = ?
          WHERE id = ?
        `)
        .run(JSON.stringify(Array.from(receivedSet).sort((a, b) => a - b)), bytesTransferred, speedBps, now, sessionId);

      const updated = mapTransferRow(
        getDb().prepare('SELECT * FROM transfer_sessions WHERE id = ?').get(sessionId) as Record<string, unknown>
      );
      broadcast('transfer:updated', updated);
      res.json({ session: updated, blockIndex, verified: true });
    }
  );

  app.post('/api/transfers/:id/pause', requireAuth, (req, res) => {
    const now = new Date().toISOString();
    getDb()
      .prepare("UPDATE transfer_sessions SET status = 'paused', speed_bps = 0, updated_at = ? WHERE id = ? AND status = 'active'")
      .run(now, req.params.id);
    const row = getDb().prepare('SELECT * FROM transfer_sessions WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: '传输会话不存在' });
      return;
    }
    const session = mapTransferRow(row);
    broadcast('transfer:updated', session);
    res.json({ session });
  });

  app.post('/api/transfers/:id/resume', requireAuth, (req, res) => {
    const row = getDb().prepare('SELECT * FROM transfer_sessions WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: '传输会话不存在' });
      return;
    }
    const now = new Date().toISOString();
    getDb()
      .prepare("UPDATE transfer_sessions SET status = 'active', updated_at = ? WHERE id = ?")
      .run(now, req.params.id);

    const expectedHashes = JSON.parse(String(row.expected_hashes_json)) as string[];
    const received = new Set<number>(JSON.parse(String(row.received_indices_json || '[]')) as number[]);
    const reused = new Set<number>(JSON.parse(String(row.reused_indices_json || '[]')) as number[]);
    const missingIndices: number[] = [];

    for (let i = 0; i < expectedHashes.length; i++) {
      if (!received.has(i) && !reused.has(i) && !hasBlock(expectedHashes[i])) {
        missingIndices.push(i);
      }
    }

    const session = mapTransferRow(
      getDb().prepare('SELECT * FROM transfer_sessions WHERE id = ?').get(req.params.id) as Record<string, unknown>
    );
    broadcast('transfer:updated', session);
    res.json({ session, missingIndices });
  });

  app.post('/api/transfers/:id/cancel', requireAuth, (req, res) => {
    const now = new Date().toISOString();
    getDb()
      .prepare("UPDATE transfer_sessions SET status = 'cancelled', speed_bps = 0, updated_at = ? WHERE id = ?")
      .run(now, req.params.id);
    const row = getDb().prepare('SELECT * FROM transfer_sessions WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: '传输会话不存在' });
      return;
    }
    const session = mapTransferRow(row);
    broadcast('transfer:updated', session);
    res.json({ session });
  });

  app.post('/api/transfers/:id/complete', requireAuth, (req, res) => {
    const row = getDb()
      .prepare('SELECT * FROM transfer_sessions WHERE id = ?')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: '传输会话不存在' });
      return;
    }
    if (row.status === 'cancelled') {
      res.status(409).json({ error: '传输会话已取消，无法合并' });
      return;
    }
    if (row.status === 'completed') {
      const existingFile = getDb().prepare('SELECT * FROM files WHERE rel_path = ?').get(String(row.rel_path)) as Record<string, unknown> | undefined;
      res.json({
        file: existingFile ? mapFileRow(existingFile) : null,
        session: mapTransferRow(row),
        storage: computeStorageSummary(),
      });
      return;
    }

    const session = mapTransferRow(row);
    const expectedHashes = JSON.parse(String(row.expected_hashes_json)) as string[];

    try {
      const existingRow = getDb()
        .prepare('SELECT * FROM files WHERE rel_path = ?')
        .get(session.relPath) as Record<string, unknown> | undefined;

      let targetRelPath = session.relPath;
      let targetFileName = session.fileName;
      let isConflict = false;
      let conflictOfId: string | null = null;
      let fileId = existingRow ? String(existingRow.id) : `file-${crypto.randomBytes(6).toString('hex')}`;
      let nextVersion = existingRow ? Number(existingRow.version) + 1 : 1;

      // Version conflict detection: if client edited based on an older version than master, preserve Syncthing conflict copy
      if (existingRow && session.baseVersion !== null && session.baseVersion < Number(existingRow.version)) {
        isConflict = true;
        conflictOfId = String(existingRow.id);
        targetFileName = buildSyncthingConflictName(session.fileName, session.deviceId);
        const dirPart = session.relPath.includes('/')
          ? session.relPath.slice(0, session.relPath.lastIndexOf('/') + 1)
          : '';
        targetRelPath = `${dirPart}${targetFileName}`;
        fileId = `conflict-${crypto.randomBytes(6).toString('hex')}`;
        nextVersion = Number(existingRow.version);
      }

      const assembled = assembleBlocksToVault(expectedHashes, targetRelPath);
      const now = new Date().toISOString();

      const sessionFolderId =
        row.folder_id !== null && row.folder_id !== undefined && String(row.folder_id).trim()
          ? String(row.folder_id)
          : null;

      if (existingRow && !isConflict) {
        // Archive previous snapshot before updating
        getDb()
          .prepare(`
            UPDATE files
            SET size_bytes = ?, block_size = ?, block_count = ?, file_hash = ?,
                duration_sec = COALESCE(?, duration_sec),
                thumbnail_url = COALESCE(?, thumbnail_url),
                folder_id = COALESCE(?, folder_id),
                storage_mode = 'local_mirror', sync_state = 'synced',
                version = ?, origin_device_id = ?, origin_device_name = ?,
                last_accessed_at = ?, updated_at = ?
            WHERE id = ?
          `)
          .run(
            assembled.sizeBytes,
            session.blockSize,
            expectedHashes.length,
            assembled.fileHash,
            session.durationSec,
            session.thumbnailUrl,
            sessionFolderId,
            nextVersion,
            session.deviceId,
            session.deviceName,
            now,
            now,
            fileId
          );
      } else {
        getDb()
          .prepare(`
            INSERT INTO files (
              id, name, rel_path, folder, folder_id, category, mime_type, size_bytes,
              block_size, block_count, file_hash, duration_sec, thumbnail_url,
              storage_mode, sync_state, version, origin_device_id, origin_device_name,
              is_conflict, conflict_of_id, last_accessed_at, updated_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'local_mirror', ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            fileId,
            targetFileName,
            targetRelPath,
            session.folder,
            sessionFolderId,
            session.category,
            session.mimeType,
            assembled.sizeBytes,
            session.blockSize,
            expectedHashes.length,
            assembled.fileHash,
            session.durationSec,
            session.thumbnailUrl,
            isConflict ? 'conflict' : 'synced',
            nextVersion,
            session.deviceId,
            session.deviceName,
            isConflict ? 1 : 0,
            conflictOfId,
            now,
            now,
            now
          );

        if (isConflict && conflictOfId) {
          getDb().prepare("UPDATE files SET sync_state = 'conflict', updated_at = ? WHERE id = ?").run(now, conflictOfId);
        }
      }

      // Persist BEP block index
      getDb().prepare('DELETE FROM file_blocks WHERE file_id = ?').run(fileId);
      const insertBlock = getDb().prepare(`
        INSERT INTO file_blocks (file_id, block_index, block_hash, block_size, offset_bytes)
        VALUES (?, ?, ?, ?, ?)
      `);
      const txInsertBlocks = getDb().transaction(() => {
        for (let i = 0; i < expectedHashes.length; i++) {
          const offset = i * session.blockSize;
          const bLen = i === expectedHashes.length - 1 ? Math.max(0, assembled.sizeBytes - offset) : session.blockSize;
          insertBlock.run(fileId, i, expectedHashes[i], bLen, offset);
        }
      });
      txInsertBlocks();

      // Record version snapshot
      const reusedRatio =
        expectedHashes.length > 0 ? Math.round((session.reusedIndices.length / expectedHashes.length) * 100) : 0;
      getDb()
        .prepare(`
          INSERT INTO file_versions (
            id, file_id, version, size_bytes, file_hash, device_name, note,
            is_conflict_copy, conflict_filename, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          `ver-${crypto.randomBytes(6).toString('hex')}`,
          isConflict && conflictOfId ? conflictOfId : fileId,
          nextVersion,
          assembled.sizeBytes,
          assembled.fileHash,
          session.deviceName,
          isConflict
            ? '版本冲突自动保留副本'
            : reusedRatio > 0
              ? `增量差分同步完成（复用 ${reusedRatio}% 已有数据块）`
              : '分块校验完成并同步至主服务器',
          isConflict ? 1 : 0,
          isConflict ? targetFileName : null,
          now
        );

      getDb()
        .prepare("UPDATE transfer_sessions SET status = 'completed', updated_at = ? WHERE id = ?")
        .run(now, session.id);

      getDb()
        .prepare("UPDATE devices SET last_seen_at = ?, status = 'online' WHERE id = ?")
        .run(now, session.deviceId);

      const completedSession = mapTransferRow(
        getDb().prepare('SELECT * FROM transfer_sessions WHERE id = ?').get(session.id) as Record<string, unknown>
      );
      const syncedFile = mapFileRow(
        getDb().prepare('SELECT * FROM files WHERE id = ?').get(fileId) as Record<string, unknown>
      );
      const storage = computeStorageSummary();

      broadcast('transfer:updated', completedSession);
      broadcast('file:synced', syncedFile);
      broadcast('folder:updated', getAllSyncFolders());
      broadcast('storage:updated', storage);
      res.json({ file: syncedFile, session: completedSession, storage });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '合并分块落盘失败' });
    }
  });

  // ==================== Devices & Windows Background Agent Generator ====================

  app.get('/api/devices', requireAuth, (_req, res) => {
    res.json({ devices: getAllDevices() });
  });

  app.post('/api/devices', requireAuth, (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const syncPath = typeof req.body?.syncPath === 'string' ? req.body.syncPath.trim() : 'D:\\SyncSpace';
    const osName = typeof req.body?.os === 'string' && req.body.os.trim() ? req.body.os.trim() : 'Windows 11 Pro';
    const networkMode: LinkMode = 'lan';
    const ipAddress =
      typeof req.body?.ipAddress === 'string' && req.body.ipAddress.trim()
        ? req.body.ipAddress.trim()
        : '192.168.1.128 (千兆局域网)';
    const ignorePatterns =
      typeof req.body?.ignorePatterns === 'string'
        ? req.body.ignorePatterns
        : getSettings().globalIgnorePatterns;

    if (!name) {
      res.status(400).json({ error: '请输入设备名称' });
      return;
    }

    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const id = `WIN-${suffix}`;
    const tok = generateDeviceToken();
    recentDeviceTokens.set(id, tok.raw);
    const now = new Date().toISOString();

    getDb()
      .prepare(`
        INSERT INTO devices (
          id, name, os, sync_path, network_mode, ip_address, status,
          last_seen_at, synced_percent, local_used_bytes, ignore_patterns,
          is_master, token_hash, token_preview
        ) VALUES (?, ?, ?, ?, ?, ?, 'online', ?, 100, 0, ?, 0, ?, ?)
      `)
      .run(id, name, osName, syncPath, networkMode, ipAddress, now, ignorePatterns, tok.hash, tok.preview);

    // Automatically register a default shared sync folder for the new computer
    const defaultFolderId = `folder-${crypto.randomBytes(4).toString('hex')}`;
    const defaultFolderName = `${name}的同步目录`;
    getDb()
      .prepare(`
        INSERT INTO sync_folders (id, device_id, name, local_path, sync_mode, created_at)
        VALUES (?, ?, ?, ?, 'bidirectional', ?)
      `)
      .run(defaultFolderId, id, defaultFolderName, syncPath, now);

    const device = mapDeviceRow(getDb().prepare('SELECT * FROM devices WHERE id = ?').get(id) as Record<string, unknown>);
    const syncFolders = getAllSyncFolders();
    broadcast('device:updated', device);
    broadcast('folder:updated', syncFolders);
    res.status(201).json({ device, plainToken: tok.raw, syncFolders });
  });

  app.patch('/api/devices/:id', requireAuth, (req, res) => {
    const existing = getDb().prepare('SELECT * FROM devices WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: '设备不存在' });
      return;
    }
    const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : String(existing.name);
    const syncPath = typeof req.body?.syncPath === 'string' && req.body.syncPath.trim() ? req.body.syncPath.trim() : String(existing.sync_path);
    const networkMode: LinkMode = req.body?.networkMode === 'remote' ? 'remote' : req.body?.networkMode === 'lan' ? 'lan' : (existing.network_mode as LinkMode);
    const ignorePatterns = typeof req.body?.ignorePatterns === 'string' ? req.body.ignorePatterns : String(existing.ignore_patterns);

    getDb()
      .prepare('UPDATE devices SET name = ?, sync_path = ?, network_mode = ?, ignore_patterns = ? WHERE id = ?')
      .run(name, syncPath, networkMode, ignorePatterns, req.params.id);

    const updated = mapDeviceRow(getDb().prepare('SELECT * FROM devices WHERE id = ?').get(req.params.id) as Record<string, unknown>);
    broadcast('device:updated', updated);
    broadcast('folder:updated', getAllSyncFolders());
    res.json({ device: updated, syncFolders: getAllSyncFolders() });
  });

  app.post('/api/devices/:id/rotate-token', requireAuth, (req, res) => {
    const existing = getDb().prepare('SELECT * FROM devices WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: '设备不存在' });
      return;
    }
    const tok = generateDeviceToken();
    recentDeviceTokens.set(req.params.id, tok.raw);
    getDb()
      .prepare('UPDATE devices SET token_hash = ?, token_preview = ? WHERE id = ?')
      .run(tok.hash, tok.preview, req.params.id);

    const updated = mapDeviceRow(getDb().prepare('SELECT * FROM devices WHERE id = ?').get(req.params.id) as Record<string, unknown>);
    broadcast('device:updated', updated);
    res.json({ device: updated, plainToken: tok.raw });
  });

  app.post('/api/devices/:id/pairing-code', requireAuth, (req, res) => {
    const existing = getDb().prepare('SELECT id, name FROM devices WHERE id = ?').get(req.params.id) as
      | { id: string; name: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: '设备不存在' });
      return;
    }
    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAt = Date.now() + 10 * 60 * 1000;
    pairingCodes.set(existing.id, { code, expiresAt });
    res.json({
      deviceId: existing.id,
      deviceName: existing.name,
      code,
      expiresAt: new Date(expiresAt).toISOString(),
    });
  });

  app.post('/api/devices/pair', requireAuth, (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const recent = (pairAttempts.get(clientIp) || []).filter((ts) => now - ts < UNLOCK_WINDOW_MS);
    if (recent.length >= UNLOCK_MAX_ATTEMPTS) {
      res.status(429).json({ error: '配对码尝试次数过多，请 5 分钟后再试' });
      return;
    }

    const code = typeof req.body?.code === 'string' ? req.body.code.replace(/\s+/g, '') : '';
    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ error: '请输入 6 位数字配对码' });
      return;
    }

    const providedBuf = Buffer.from(code, 'utf-8');
    let matchedDeviceId: string | null = null;
    for (const [devId, entry] of pairingCodes.entries()) {
      if (entry.expiresAt <= now) {
        pairingCodes.delete(devId);
        continue;
      }
      const expectedBuf = Buffer.from(entry.code, 'utf-8');
      if (providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf)) {
        matchedDeviceId = devId;
        break;
      }
    }
    if (!matchedDeviceId) {
      pairAttempts.set(clientIp, [...recent, now]);
      res.status(404).json({ error: '配对码无效或已过期，请重新生成' });
      return;
    }
    pairAttempts.delete(clientIp);
    pairingCodes.delete(matchedDeviceId);
    const isoNow = new Date().toISOString();
    getDb().prepare("UPDATE devices SET status = 'online', last_seen_at = ? WHERE id = ?").run(isoNow, matchedDeviceId);
    const row = getDb().prepare('SELECT * FROM devices WHERE id = ?').get(matchedDeviceId) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: '对应电脑节点已不存在' });
      return;
    }
    const device = mapDeviceRow(row);
    broadcast('device:updated', device);
    res.json({ device, syncFolders: getAllSyncFolders() });
  });

  app.get('/api/devices/:id/quick-installer', requireDownloadAuth, (req, res) => {
    const row = getDb().prepare('SELECT * FROM devices WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: '设备不存在' });
      return;
    }
    const device = mapDeviceRow(row);
    const settings = getSettings();
    const hostUrl = `${req.protocol}://${req.headers['x-forwarded-host'] || req.headers.host || '192.168.1.10:3000'}`;
    const masterUrl = settings.masterLanUrl || hostUrl;

    // Ensure the one-click installer always carries a valid, immediately usable device token
    let plainToken = recentDeviceTokens.get(device.id);
    if (!plainToken) {
      const tok = generateDeviceToken();
      recentDeviceTokens.set(device.id, tok.raw);
      getDb()
        .prepare('UPDATE devices SET token_hash = ?, token_preview = ? WHERE id = ?')
        .run(tok.hash, tok.preview, device.id);
      plainToken = tok.raw;
    }

    const installerCmd = generateOneClickWindowsInstaller(device, settings, masterUrl, plainToken, getAllSyncFolders());
    const safeFileName = `云脉同步-${device.name.replace(/[\\/:*?"<>|]/g, '')}-一键安装.cmd`;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeFileName)}`);
    res.send(installerCmd);
  });

  app.delete('/api/devices/:id', requireAuth, (req, res) => {
    const existing = getDb().prepare('SELECT is_master FROM devices WHERE id = ?').get(req.params.id) as { is_master: number } | undefined;
    if (!existing) {
      res.status(404).json({ error: '设备不存在' });
      return;
    }
    if (existing.is_master) {
      res.status(400).json({ error: '不可移除主服务器节点' });
      return;
    }
    recentDeviceTokens.delete(req.params.id);
    pairingCodes.delete(req.params.id);
    getDb().prepare('UPDATE files SET folder_id = NULL WHERE folder_id IN (SELECT id FROM sync_folders WHERE device_id = ?)').run(req.params.id);
    getDb().prepare('DELETE FROM sync_folders WHERE device_id = ?').run(req.params.id);
    getDb().prepare('DELETE FROM devices WHERE id = ?').run(req.params.id);
    const syncFolders = getAllSyncFolders();
    broadcast('folder:updated', syncFolders);
    res.json({ ok: true, devices: getAllDevices(), syncFolders });
  });

  // ==================== Cross-Device Shared Sync Folders CRUD ====================

  app.get('/api/sync-folders', requireAuth, (_req, res) => {
    res.json({ syncFolders: getAllSyncFolders() });
  });

  app.post('/api/sync-folders', requireAuth, (req, res) => {
    const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const localPath = typeof req.body?.localPath === 'string' ? req.body.localPath.trim() : '';
    const syncMode = req.body?.syncMode === 'smart_placeholder' ? 'smart_placeholder' : 'bidirectional';

    if (!deviceId || !name || !localPath) {
      res.status(400).json({ error: '请选择所属电脑，并填写目录名称与本机路径' });
      return;
    }

    const devRow = getDb().prepare('SELECT id FROM devices WHERE id = ?').get(deviceId);
    if (!devRow) {
      res.status(404).json({ error: '目标电脑不存在' });
      return;
    }

    const folderId = `folder-${crypto.randomBytes(5).toString('hex')}`;
    const now = new Date().toISOString();
    getDb()
      .prepare(`
        INSERT INTO sync_folders (id, device_id, name, local_path, sync_mode, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run(folderId, deviceId, name, localPath, syncMode, now);

    const syncFolders = getAllSyncFolders();
    const folder = syncFolders.find((f) => f.id === folderId) || null;
    broadcast('folder:updated', syncFolders);
    res.status(201).json({ folder, syncFolders });
  });

  app.patch('/api/sync-folders/:id', requireAuth, (req, res) => {
    const existing = getDb()
      .prepare('SELECT * FROM sync_folders WHERE id = ?')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: '同步目录不存在' });
      return;
    }

    const name =
      typeof req.body?.name === 'string' && req.body.name.trim()
        ? req.body.name.trim()
        : String(existing.name);
    const localPath =
      typeof req.body?.localPath === 'string' && req.body.localPath.trim()
        ? req.body.localPath.trim()
        : String(existing.local_path);
    const syncMode =
      req.body?.syncMode === 'smart_placeholder' || req.body?.syncMode === 'bidirectional'
        ? req.body.syncMode
        : String(existing.sync_mode);

    getDb()
      .prepare('UPDATE sync_folders SET name = ?, local_path = ?, sync_mode = ? WHERE id = ?')
      .run(name, localPath, syncMode, req.params.id);

    if (name !== String(existing.name)) {
      getDb().prepare('UPDATE files SET folder = ? WHERE folder_id = ?').run(name, req.params.id);
    }

    const syncFolders = getAllSyncFolders();
    const folder = syncFolders.find((f) => f.id === req.params.id) || null;
    broadcast('folder:updated', syncFolders);
    res.json({ folder, syncFolders });
  });

  app.delete('/api/sync-folders/:id', requireAuth, (req, res) => {
    const existing = getDb().prepare('SELECT id FROM sync_folders WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: '同步目录不存在' });
      return;
    }
    getDb().prepare('UPDATE files SET folder_id = NULL WHERE folder_id = ?').run(req.params.id);
    getDb().prepare('DELETE FROM sync_folders WHERE id = ?').run(req.params.id);

    const syncFolders = getAllSyncFolders();
    broadcast('folder:deleted', { id: req.params.id });
    broadcast('folder:updated', syncFolders);
    res.json({ ok: true, syncFolders });
  });

  app.get('/api/devices/:id/agent-bundle', requireDownloadAuth, (req, res) => {
    const row = getDb().prepare('SELECT * FROM devices WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: '设备不存在' });
      return;
    }
    const device = mapDeviceRow(row);
    const settings = getSettings();
    const hostUrl = `${req.protocol}://${req.headers['x-forwarded-host'] || req.headers.host || '192.168.1.10:3000'}`;
    const masterUrl = settings.masterLanUrl || hostUrl;
    const tokenHint = recentDeviceTokens.get(device.id) || '请点击“重置令牌”生成并填入专属设备令牌';

    const bundle = generateWindowsAgentBundle(device, settings, masterUrl, tokenHint, getAllSyncFolders());
    const fileParam = typeof req.query.file === 'string' ? req.query.file : '';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'private, no-store');

    if (fileParam === 'agent') {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="syncpulse-agent.mjs"');
      res.send(bundle.agentScript);
      return;
    }
    if (fileParam === 'ps1') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="start-syncpulse.ps1"');
      res.send(bundle.powershellLauncher);
      return;
    }
    if (fileParam === 'bat') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="install-windows-task.bat"');
      res.send(bundle.taskInstallerBat);
      return;
    }
    if (fileParam === 'stignore') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename=".stignore"');
      res.send(bundle.stignoreFile);
      return;
    }

    res.json({ device, bundle });
  });

  // ==================== Settings ====================

  app.patch('/api/settings', requireAuth, (req, res) => {
    const upsert = getDb().prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
    if (typeof req.body?.masterDisplayPath === 'string') upsert.run('masterDisplayPath', req.body.masterDisplayPath.trim());
    if (typeof req.body?.masterLanUrl === 'string') {
      const candidate = req.body.masterLanUrl.trim();
      if (candidate) {
        try {
          const parsed = new URL(candidate);
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            res.status(400).json({ error: '主服务器地址仅支持 http:// 或 https:// 协议' });
            return;
          }
          upsert.run('masterLanUrl', candidate);
        } catch {
          res.status(400).json({ error: '无效的主服务器 URL 格式' });
          return;
        }
      }
    }
    if (req.body?.defaultLinkMode === 'lan' || req.body?.defaultLinkMode === 'remote') {
      upsert.run('defaultLinkMode', req.body.defaultLinkMode);
    }
    if (typeof req.body?.remoteCompression === 'boolean') {
      upsert.run('remoteCompression', String(req.body.remoteCompression));
    }
    if (typeof req.body?.coldVideoDaysThreshold === 'number' && req.body.coldVideoDaysThreshold >= 1) {
      upsert.run('coldVideoDaysThreshold', String(Math.round(req.body.coldVideoDaysThreshold)));
    }
    if (typeof req.body?.globalIgnorePatterns === 'string') {
      upsert.run('globalIgnorePatterns', req.body.globalIgnorePatterns);
    }
    const updated = getSettings();
    broadcast('settings:updated', updated);
    res.json({ settings: updated });
  });

  // ==================== Vite / Static Frontend ====================

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SyncPulse Master Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SyncPulse server:', err);
  process.exit(1);
});

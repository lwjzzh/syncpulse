import Database from 'better-sqlite3';
import crypto from 'crypto';
import {
  type DeviceNode,
  type FileVersion,
  type LinkMode,
  type StorageMode,
  type StorageSummary,
  type SyncFile,
  type SyncFolder,
  type SyncSettings,
  type TransferSession,
} from '../src/shared/types.ts';
import { DB_PATH, ensureStorageDirectories, removeVaultFile, vaultFileExists } from './storage.ts';

let db: Database.Database;

export const DEFAULT_IGNORE_PATTERNS = [
  '~$*.docx',
  '~$*.xlsx',
  '~$*.pptx',
  '*.tmp',
  '*.part',
  'Thumbs.db',
  'desktop.ini',
  '.DS_Store',
  'Adobe Premiere Pro Auto-Save/**',
].join('\n');

export function getConfiguredEnvPasscode(): string {
  const raw = (process.env.SYNCPULSE_LOCK_PASSCODE || '').trim();
  if (!raw || /^(MY_|YOUR_|CHANGE_ME)/i.test(raw)) return '';
  return raw;
}

export function getDb(): Database.Database {
  if (!db) {
    ensureStorageDirectories();
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    initSchema();
    purgeLegacyMockSeedData();
    seedMinimalWorkspaceIfEmpty();
  }
  return db;
}

function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      rel_path TEXT NOT NULL UNIQUE,
      folder TEXT NOT NULL DEFAULT '默认同步目录',
      category TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      block_size INTEGER NOT NULL,
      block_count INTEGER NOT NULL,
      file_hash TEXT NOT NULL,
      duration_sec INTEGER,
      thumbnail_url TEXT,
      storage_mode TEXT NOT NULL DEFAULT 'local_mirror',
      sync_state TEXT NOT NULL DEFAULT 'synced',
      version INTEGER NOT NULL DEFAULT 1,
      origin_device_id TEXT NOT NULL,
      origin_device_name TEXT NOT NULL,
      is_conflict INTEGER NOT NULL DEFAULT 0,
      conflict_of_id TEXT,
      last_accessed_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS file_blocks (
      file_id TEXT NOT NULL,
      block_index INTEGER NOT NULL,
      block_hash TEXT NOT NULL,
      block_size INTEGER NOT NULL,
      offset_bytes INTEGER NOT NULL,
      PRIMARY KEY (file_id, block_index)
    );
    CREATE INDEX IF NOT EXISTS idx_file_blocks_hash ON file_blocks(block_hash);

    CREATE TABLE IF NOT EXISTS transfer_sessions (
      id TEXT PRIMARY KEY,
      file_name TEXT NOT NULL,
      rel_path TEXT NOT NULL,
      folder TEXT NOT NULL,
      category TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      block_size INTEGER NOT NULL,
      total_blocks INTEGER NOT NULL,
      expected_hashes_json TEXT NOT NULL,
      received_indices_json TEXT NOT NULL,
      reused_indices_json TEXT NOT NULL,
      duration_sec INTEGER,
      thumbnail_url TEXT,
      device_id TEXT NOT NULL,
      device_name TEXT NOT NULL,
      link_mode TEXT NOT NULL DEFAULT 'lan',
      compression_enabled INTEGER NOT NULL DEFAULT 0,
      base_version INTEGER,
      status TEXT NOT NULL DEFAULT 'active',
      bytes_transferred INTEGER NOT NULL DEFAULT 0,
      bytes_saved_delta INTEGER NOT NULL DEFAULT 0,
      speed_bps INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      os TEXT NOT NULL,
      sync_path TEXT NOT NULL,
      network_mode TEXT NOT NULL DEFAULT 'lan',
      ip_address TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'online',
      last_seen_at TEXT NOT NULL,
      synced_percent REAL NOT NULL DEFAULT 100,
      local_used_bytes INTEGER NOT NULL DEFAULT 0,
      ignore_patterns TEXT NOT NULL DEFAULT '',
      is_master INTEGER NOT NULL DEFAULT 0,
      token_hash TEXT NOT NULL,
      token_preview TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS file_versions (
      id TEXT PRIMARY KEY,
      file_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      size_bytes INTEGER NOT NULL,
      file_hash TEXT NOT NULL,
      device_name TEXT NOT NULL,
      note TEXT NOT NULL,
      is_conflict_copy INTEGER NOT NULL DEFAULT 0,
      conflict_filename TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_folders (
      id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL,
      name TEXT NOT NULL,
      local_path TEXT NOT NULL,
      sync_mode TEXT NOT NULL DEFAULT 'bidirectional',
      created_at TEXT NOT NULL
    );
  `);

  const fileCols = db.prepare('PRAGMA table_info(files)').all() as Array<{ name: string }>;
  if (!fileCols.some((c) => c.name === 'folder_id')) {
    db.exec('ALTER TABLE files ADD COLUMN folder_id TEXT');
  }
  const txCols = db.prepare('PRAGMA table_info(transfer_sessions)').all() as Array<{ name: string }>;
  if (!txCols.some((c) => c.name === 'folder_id')) {
    db.exec('ALTER TABLE transfer_sessions ADD COLUMN folder_id TEXT');
  }
}

/**
 * One-time idempotent cleanup that removes any legacy seeded mock files, transfers,
 * demo devices, and dummy companion files while preserving real user-uploaded data.
 */
function purgeLegacyMockSeedData(): void {
  const alreadyCleaned = db
    .prepare("SELECT value FROM settings WHERE key = 'mockDataPurgedV3'")
    .get() as { value: string } | undefined;
  if (alreadyCleaned?.value === '1') return;

  const legacyFileIds = [
    'file-vid-kyoto',
    'file-vid-studio',
    'file-vid-fjord',
    'file-vid-desk',
    'file-doc-script',
    'file-doc-script-conflict',
    'file-doc-budget',
    'file-doc-deck',
    'file-doc-lut',
  ];

  const selectFile = db.prepare('SELECT id, rel_path FROM files WHERE id = ?');
  const deleteFile = db.prepare('DELETE FROM files WHERE id = ?');
  const deleteBlocks = db.prepare('DELETE FROM file_blocks WHERE file_id = ?');
  const deleteVersions = db.prepare('DELETE FROM file_versions WHERE file_id = ?');

  for (const id of legacyFileIds) {
    const row = selectFile.get(id) as { id: string; rel_path: string } | undefined;
    if (row) {
      removeVaultFile(row.rel_path);
      deleteFile.run(id);
      deleteBlocks.run(id);
      deleteVersions.run(id);
    }
  }

  // Remove any conflict copies derived from legacy mock files
  const conflictRows = db
    .prepare("SELECT id, rel_path FROM files WHERE conflict_of_id LIKE 'file-vid-%' OR conflict_of_id LIKE 'file-doc-%'")
    .all() as Array<{ id: string; rel_path: string }>;
  for (const row of conflictRows) {
    removeVaultFile(row.rel_path);
    deleteFile.run(row.id);
    deleteBlocks.run(row.id);
    deleteVersions.run(row.id);
  }

  // Remove legacy seeded or automated test transfer sessions
  db.prepare(
    "DELETE FROM transfer_sessions WHERE id LIKE 'tx-seed-%' OR file_name IN ('smoke_test.png', 'e2e_check_doc.txt')"
  ).run();

  // Remove legacy demo devices and empty demo folders if they contain no real user files
  const legacyFolderIds = ['folder-a-videos', 'folder-b-docs', 'folder-c-archive'];
  for (const fid of legacyFolderIds) {
    const cnt = (
      db.prepare('SELECT COUNT(*) as cnt FROM files WHERE folder_id = ?').get(fid) as { cnt: number }
    ).cnt;
    if (cnt === 0) {
      db.prepare('DELETE FROM sync_folders WHERE id = ?').run(fid);
    }
  }

  const legacyDemoDeviceIds = ['PC-B-7F2A', 'PC-C-4D1E'];
  for (const did of legacyDemoDeviceIds) {
    const folderCnt = (
      db.prepare('SELECT COUNT(*) as cnt FROM sync_folders WHERE device_id = ?').get(did) as { cnt: number }
    ).cnt;
    const fileCnt = (
      db.prepare('SELECT COUNT(*) as cnt FROM files WHERE origin_device_id = ?').get(did) as { cnt: number }
    ).cnt;
    if (folderCnt === 0 && fileCnt === 0) {
      db.prepare('DELETE FROM devices WHERE id = ?').run(did);
    }
  }

  // Reset local_used_bytes on remaining devices to actual real usage (0 if empty)
  db.prepare('UPDATE devices SET local_used_bytes = 0 WHERE id IN (?, ?)').run('MASTER-NAS', 'PC-A-9F3C');
  db.prepare("UPDATE devices SET name = '主服务器' WHERE id = 'MASTER-NAS'").run();
  db.prepare("UPDATE devices SET name = '电脑A' WHERE id = 'PC-A-9F3C'").run();

  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('mockDataPurgedV3', '1')").run();
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateDeviceToken(): { raw: string; hash: string; preview: string } {
  const raw = `sp_${crypto.randomBytes(20).toString('hex')}`;
  return {
    raw,
    hash: hashToken(raw),
    preview: `${raw.slice(0, 7)}••••${raw.slice(-4)}`,
  };
}

function seedMinimalWorkspaceIfEmpty(): void {
  const now = new Date().toISOString();

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  insertSetting.run('masterDisplayPath', 'E:\\SyncPulse_MasterVault');
  insertSetting.run('masterLanUrl', process.env.APP_URL || 'http://192.168.1.10:3000');
  insertSetting.run('defaultLinkMode', 'lan');
  insertSetting.run('remoteCompression', 'true');
  insertSetting.run('coldVideoDaysThreshold', '30');
  insertSetting.run('globalIgnorePatterns', DEFAULT_IGNORE_PATTERNS);

  const deviceCount = (db.prepare('SELECT COUNT(*) as cnt FROM devices').get() as { cnt: number }).cnt;
  if (deviceCount === 0) {
    const insertDevice = db.prepare(`
      INSERT INTO devices (
        id, name, os, sync_path, network_mode, ip_address, status,
        last_seen_at, synced_percent, local_used_bytes, ignore_patterns,
        is_master, token_hash, token_preview
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const masterTok = generateDeviceToken();
    insertDevice.run(
      'MASTER-NAS',
      '主服务器',
      'Windows / Node 局域网主节点',
      'E:\\SyncPulse_MasterVault',
      'lan',
      '192.168.1.10',
      'online',
      now,
      100,
      0,
      DEFAULT_IGNORE_PATTERNS,
      1,
      masterTok.hash,
      masterTok.preview
    );

    const pcATok = generateDeviceToken();
    insertDevice.run(
      'PC-A-9F3C',
      '电脑A',
      'Windows 11 (千兆局域网)',
      'D:\\SyncSpace',
      'lan',
      '局域网本机',
      'online',
      now,
      100,
      0,
      DEFAULT_IGNORE_PATTERNS,
      0,
      pcATok.hash,
      pcATok.preview
    );
  }

  const folderCount = (db.prepare('SELECT COUNT(*) as cnt FROM sync_folders').get() as { cnt: number }).cnt;
  if (folderCount === 0) {
    const firstClient = db
      .prepare('SELECT id, sync_path FROM devices WHERE is_master = 0 ORDER BY name ASC LIMIT 1')
      .get() as { id: string; sync_path: string } | undefined;
    if (firstClient) {
      db.prepare(`
        INSERT OR IGNORE INTO sync_folders (id, device_id, name, local_path, sync_mode, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        'folder-a-default',
        firstClient.id,
        '我的同步目录',
        firstClient.sync_path || 'D:\\SyncSpace',
        'bidirectional',
        now
      );
    }
  }
}

export function mapFileRow(row: Record<string, unknown>): SyncFile {
  const relPath = String(row.rel_path);
  return {
    id: String(row.id),
    name: String(row.name),
    relPath,
    folder: String(row.folder),
    folderId: row.folder_id ? String(row.folder_id) : null,
    category: row.category as SyncFile['category'],
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes),
    blockSize: Number(row.block_size),
    blockCount: Number(row.block_count),
    fileHash: String(row.file_hash),
    durationSec: row.duration_sec !== null && row.duration_sec !== undefined ? Number(row.duration_sec) : null,
    thumbnailUrl: row.thumbnail_url ? String(row.thumbnail_url) : null,
    storageMode: row.storage_mode as StorageMode,
    syncState: row.sync_state as SyncFile['syncState'],
    version: Number(row.version),
    originDeviceId: String(row.origin_device_id),
    originDeviceName: String(row.origin_device_name),
    isConflict: Boolean(row.is_conflict),
    conflictOfId: row.conflict_of_id ? String(row.conflict_of_id) : null,
    hasPhysicalFile: vaultFileExists(relPath),
    lastAccessedAt: String(row.last_accessed_at),
    updatedAt: String(row.updated_at),
    createdAt: String(row.created_at),
  };
}

export function mapTransferRow(row: Record<string, unknown>): TransferSession {
  return {
    id: String(row.id),
    fileName: String(row.file_name),
    relPath: String(row.rel_path),
    folder: String(row.folder),
    category: row.category as TransferSession['category'],
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes),
    blockSize: Number(row.block_size),
    totalBlocks: Number(row.total_blocks),
    receivedIndices: JSON.parse(String(row.received_indices_json || '[]')) as number[],
    reusedIndices: JSON.parse(String(row.reused_indices_json || '[]')) as number[],
    durationSec: row.duration_sec !== null && row.duration_sec !== undefined ? Number(row.duration_sec) : null,
    thumbnailUrl: row.thumbnail_url ? String(row.thumbnail_url) : null,
    deviceId: String(row.device_id),
    deviceName: String(row.device_name),
    linkMode: row.link_mode as LinkMode,
    compressionEnabled: Boolean(row.compression_enabled),
    baseVersion: row.base_version !== null && row.base_version !== undefined ? Number(row.base_version) : null,
    status: row.status as TransferSession['status'],
    bytesTransferred: Number(row.bytes_transferred),
    bytesSavedDelta: Number(row.bytes_saved_delta),
    speedBps: Number(row.speed_bps),
    startedAt: String(row.started_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapDeviceRow(row: Record<string, unknown>): DeviceNode {
  return {
    id: String(row.id),
    name: String(row.name),
    os: String(row.os),
    syncPath: String(row.sync_path),
    networkMode: row.network_mode as LinkMode,
    ipAddress: String(row.ip_address),
    status: row.status as DeviceNode['status'],
    lastSeenAt: String(row.last_seen_at),
    syncedPercent: Number(row.synced_percent),
    localUsedBytes: Number(row.local_used_bytes),
    ignorePatterns: String(row.ignore_patterns),
    isMaster: Boolean(row.is_master),
    tokenPreview: String(row.token_preview),
  };
}

export function mapVersionRow(row: Record<string, unknown>): FileVersion {
  return {
    id: String(row.id),
    fileId: String(row.file_id),
    version: Number(row.version),
    sizeBytes: Number(row.size_bytes),
    fileHash: String(row.file_hash),
    deviceName: String(row.device_name),
    note: String(row.note),
    isConflictCopy: Boolean(row.is_conflict_copy),
    conflictFilename: row.conflict_filename ? String(row.conflict_filename) : null,
    createdAt: String(row.created_at),
  };
}

export function getAllFiles(): SyncFile[] {
  const rows = getDb()
    .prepare('SELECT * FROM files ORDER BY updated_at DESC')
    .all() as Record<string, unknown>[];
  return rows.map(mapFileRow);
}

export function getAllDevices(): DeviceNode[] {
  const rows = getDb()
    .prepare('SELECT * FROM devices ORDER BY is_master DESC, name ASC')
    .all() as Record<string, unknown>[];
  return rows.map(mapDeviceRow);
}

export function getAllSyncFolders(): SyncFolder[] {
  const rows = getDb()
    .prepare(`
      SELECT
        sf.id,
        sf.device_id,
        COALESCE(d.name, sf.device_id) AS device_name,
        sf.name,
        sf.local_path,
        sf.sync_mode,
        sf.created_at,
        COUNT(f.id) AS file_count,
        COALESCE(SUM(f.size_bytes), 0) AS total_bytes
      FROM sync_folders sf
      LEFT JOIN devices d ON d.id = sf.device_id
      LEFT JOIN files f ON f.folder_id = sf.id
      GROUP BY sf.id
      ORDER BY sf.created_at ASC
    `)
    .all() as Record<string, unknown>[];

  return rows.map((r) => ({
    id: String(r.id),
    deviceId: String(r.device_id),
    deviceName: String(r.device_name),
    name: String(r.name),
    localPath: String(r.local_path),
    syncMode: r.sync_mode === 'smart_placeholder' ? 'smart_placeholder' : 'bidirectional',
    fileCount: Number(r.file_count || 0),
    totalBytes: Number(r.total_bytes || 0),
    createdAt: String(r.created_at),
  }));
}

export function getAllTransfers(): TransferSession[] {
  const rows = getDb()
    .prepare('SELECT * FROM transfer_sessions ORDER BY updated_at DESC LIMIT 40')
    .all() as Record<string, unknown>[];
  return rows.map(mapTransferRow);
}

export function getSettings(): SyncSettings {
  const rows = getDb().prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const envPass = getConfiguredEnvPasscode();
  const dbPass = map.get('passcodeHash') || '';

  return {
    masterDisplayPath: map.get('masterDisplayPath') || 'E:\\SyncPulse_MasterVault',
    masterLanUrl: map.get('masterLanUrl') || process.env.APP_URL || 'http://192.168.1.10:3000',
    defaultLinkMode: (map.get('defaultLinkMode') as LinkMode) || 'lan',
    remoteCompression: map.get('remoteCompression') !== 'false',
    coldVideoDaysThreshold: Number(map.get('coldVideoDaysThreshold') || '30'),
    globalIgnorePatterns: map.get('globalIgnorePatterns') ?? DEFAULT_IGNORE_PATTERNS,
    passcodeProtected: Boolean(envPass || dbPass),
    passcodeFromEnv: Boolean(envPass),
  };
}

export function computeStorageSummary(): StorageSummary {
  const files = getAllFiles();
  let masterTotalBytes = 0;
  let localUsedBytes = 0;
  let reclaimedByPlaceholderBytes = 0;
  let videoBytes = 0;
  let imageBytes = 0;
  let documentBytes = 0;
  let otherBytes = 0;
  let conflictAndVersionBytes = 0;
  let placeholderCount = 0;
  let conflictCount = 0;

  for (const f of files) {
    masterTotalBytes += f.sizeBytes;
    if (f.storageMode === 'local_mirror') {
      localUsedBytes += f.sizeBytes;
    } else {
      placeholderCount += 1;
      reclaimedByPlaceholderBytes += f.sizeBytes;
    }

    if (f.isConflict) {
      conflictCount += 1;
      conflictAndVersionBytes += f.sizeBytes;
    } else if (f.category === 'video') {
      videoBytes += f.sizeBytes;
    } else if (f.category === 'image') {
      imageBytes += f.sizeBytes;
    } else if (f.category === 'document') {
      documentBytes += f.sizeBytes;
    } else {
      otherBytes += f.sizeBytes;
    }
  }

  const versionRow = getDb()
    .prepare('SELECT COALESCE(SUM(size_bytes), 0) as total FROM file_versions WHERE is_conflict_copy = 0')
    .get() as { total: number };
  const historyOverhead = Math.round(Math.max(0, Number(versionRow.total) - masterTotalBytes));
  conflictAndVersionBytes += historyOverhead;

  const deltaRow = getDb()
    .prepare('SELECT COALESCE(SUM(bytes_saved_delta), 0) as saved FROM transfer_sessions')
    .get() as { saved: number };

  return {
    masterTotalBytes,
    masterCapacityBytes: 4 * 1024 * 1024 * 1024 * 1024,
    localUsedBytes,
    localCapacityBytes: 512 * 1024 * 1024 * 1024,
    reclaimedByPlaceholderBytes,
    videoBytes,
    imageBytes,
    documentBytes,
    otherBytes,
    conflictAndVersionBytes,
    totalDeltaSavedBytes: Number(deltaRow.saved || 0),
    totalFiles: files.length,
    placeholderCount,
    conflictCount,
  };
}

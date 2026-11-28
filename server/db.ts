import Database from 'better-sqlite3';
import crypto from 'crypto';
import {
  computeSyncthingBlockSize,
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
import { DB_PATH, ensureStorageDirectories, vaultFileExists, writeSeedCompanionFile } from './storage.ts';

let db: Database.Database;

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
    seedInitialWorkspaceIfEmpty();
    migrateCrossDeviceFolders();
  }
  return db;
}

function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      rel_path TEXT NOT NULL UNIQUE,
      folder TEXT NOT NULL DEFAULT '根目录',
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

  // Idempotent column migrations for existing databases
  const fileCols = db.prepare('PRAGMA table_info(files)').all() as Array<{ name: string }>;
  if (!fileCols.some((c) => c.name === 'folder_id')) {
    db.exec('ALTER TABLE files ADD COLUMN folder_id TEXT');
  }
  const txCols = db.prepare('PRAGMA table_info(transfer_sessions)').all() as Array<{ name: string }>;
  if (!txCols.some((c) => c.name === 'folder_id')) {
    db.exec('ALTER TABLE transfer_sessions ADD COLUMN folder_id TEXT');
  }
}

function migrateCrossDeviceFolders(): void {
  // Normalize seeded device names & pure LAN addresses
  db.prepare("UPDATE devices SET name = '主服务器' WHERE id = 'MASTER-NAS' AND name LIKE '主服务器%'").run();
  db.prepare("UPDATE devices SET name = '电脑A' WHERE id = 'PC-A-9F3C' AND name LIKE '电脑A%'").run();
  db.prepare("UPDATE devices SET name = '电脑B', network_mode = 'lan', ip_address = '192.168.1.108 (千兆局域网)' WHERE id = 'PC-B-7F2A' AND (name LIKE '电脑B%' OR network_mode = 'remote')").run();
  db.prepare("UPDATE devices SET name = '电脑C' WHERE id = 'PC-C-4D1E' AND name LIKE '电脑C%'").run();

  db.prepare("UPDATE files SET origin_device_name = '电脑A' WHERE origin_device_id = 'PC-A-9F3C' AND origin_device_name LIKE '电脑A%'").run();
  db.prepare("UPDATE files SET origin_device_name = '电脑B' WHERE origin_device_id = 'PC-B-7F2A' AND origin_device_name LIKE '电脑B%'").run();
  db.prepare("UPDATE files SET origin_device_name = '电脑C' WHERE origin_device_id = 'PC-C-4D1E' AND origin_device_name LIKE '电脑C%'").run();

  const folderCount = (db.prepare('SELECT COUNT(*) as cnt FROM sync_folders').get() as { cnt: number }).cnt;
  if (folderCount === 0) {
    const insertFolder = db.prepare(`
      INSERT OR IGNORE INTO sync_folders (id, device_id, name, local_path, sync_mode, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertFolder.run('folder-a-videos', 'PC-A-9F3C', '视频剪辑素材', 'D:\\SyncSpace\\视频剪辑素材', 'bidirectional', daysAgoIso(20));
    insertFolder.run('folder-b-docs', 'PC-B-7F2A', '日常办公文档', 'C:\\Users\\Owner\\SyncSpace\\办公文档', 'bidirectional', daysAgoIso(18));
    insertFolder.run('folder-c-archive', 'PC-C-4D1E', '4K影音归档', 'F:\\MediaSync\\4K影音归档', 'smart_placeholder', daysAgoIso(15));
  }

  // Link unmapped files to their logical shared sync folders
  db.prepare("UPDATE files SET folder_id = 'folder-c-archive', folder = '4K影音归档' WHERE id = 'file-vid-fjord' AND folder_id IS NULL").run();
  db.prepare("UPDATE files SET folder_id = 'folder-a-videos', folder = '视频剪辑素材' WHERE category = 'video' AND folder_id IS NULL").run();
  db.prepare("UPDATE files SET folder_id = 'folder-b-docs', folder = '日常办公文档' WHERE category != 'video' AND folder_id IS NULL").run();
  db.prepare("UPDATE file_versions SET note = '多端离线编辑产生的冲突副本' WHERE note LIKE '%异地%'").run();
  db.prepare("UPDATE file_versions SET device_name = '电脑B' WHERE device_name LIKE '电脑B ·%'").run();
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

function daysAgoIso(days: number, extraMinutes = 0): string {
  const ms = Date.now() - days * 86400 * 1000 - extraMinutes * 60 * 1000;
  return new Date(ms).toISOString();
}

function seedInitialWorkspaceIfEmpty(): void {
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM devices').get() as { cnt: number };
  if (countRow.cnt > 0) return;

  const defaultIgnore = [
    '# Syncthing 兼容忽略规则 (.stignore)',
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

  const insertSetting = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  insertSetting.run('masterDisplayPath', 'E:\\SyncPulse_MasterVault');
  insertSetting.run('masterLanUrl', process.env.APP_URL || 'http://192.168.1.10:3000');
  insertSetting.run('defaultLinkMode', 'lan');
  insertSetting.run('remoteCompression', 'true');
  insertSetting.run('coldVideoDaysThreshold', '30');
  insertSetting.run('globalIgnorePatterns', defaultIgnore);

  const insertDevice = db.prepare(`
    INSERT INTO devices (
      id, name, os, sync_path, network_mode, ip_address, status,
      last_seen_at, synced_percent, local_used_bytes, ignore_patterns,
      is_master, token_hash, token_preview
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const seedDevices = [
    {
      id: 'MASTER-NAS',
      name: '主服务器 NAS-Core',
      os: 'Windows Server / Node 主节点',
      syncPath: 'E:\\SyncPulse_MasterVault',
      networkMode: 'lan',
      ipAddress: '192.168.1.10',
      status: 'online',
      lastSeen: daysAgoIso(0, 0),
      syncedPercent: 100,
      localUsedBytes: 12078000000,
      isMaster: 1,
    },
    {
      id: 'PC-A-9F3C',
      name: '电脑A · 主力剪辑台式机',
      os: 'Windows 11 Pro 24H2',
      syncPath: 'D:\\SyncSpace',
      networkMode: 'lan',
      ipAddress: '192.168.1.104 (千兆局域网)',
      status: 'online',
      lastSeen: daysAgoIso(0, 1),
      syncedPercent: 100,
      localUsedBytes: 6940000000,
      isMaster: 0,
    },
    {
      id: 'PC-B-7F2A',
      name: '电脑B',
      os: 'Windows 11 Home 24H2',
      syncPath: 'C:\\Users\\Owner\\SyncSpace',
      networkMode: 'lan',
      ipAddress: '192.168.1.108 (千兆局域网)',
      status: 'online',
      lastSeen: daysAgoIso(0, 4),
      syncedPercent: 100,
      localUsedBytes: 102000000,
      isMaster: 0,
    },
    {
      id: 'PC-C-4D1E',
      name: '电脑C',
      os: 'Windows 10 Pro',
      syncPath: 'F:\\MediaSync',
      networkMode: 'lan',
      ipAddress: '192.168.1.119 (2.5G 局域网)',
      status: 'online',
      lastSeen: daysAgoIso(0, 12),
      syncedPercent: 98.5,
      localUsedBytes: 5120000000,
      isMaster: 0,
    },
  ];

  for (const d of seedDevices) {
    const tok = generateDeviceToken();
    insertDevice.run(
      d.id,
      d.name,
      d.os,
      d.syncPath,
      d.networkMode,
      d.ipAddress,
      d.status,
      d.lastSeen,
      d.syncedPercent,
      d.localUsedBytes,
      defaultIgnore,
      d.isMaster,
      tok.hash,
      tok.preview
    );
  }

  const insertFile = db.prepare(`
    INSERT INTO files (
      id, name, rel_path, folder, category, mime_type, size_bytes,
      block_size, block_count, file_hash, duration_sec, thumbnail_url,
      storage_mode, sync_state, version, origin_device_id, origin_device_name,
      is_conflict, conflict_of_id, last_accessed_at, updated_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertVersion = db.prepare(`
    INSERT INTO file_versions (
      id, file_id, version, size_bytes, file_hash, device_name, note,
      is_conflict_copy, conflict_filename, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const seedFiles = [
    {
      id: 'file-vid-kyoto',
      name: '京都暮色航拍_4K60_主剪辑.mp4',
      relPath: '视频素材/京都暮色航拍_4K60_主剪辑.mp4',
      folder: '视频素材',
      category: 'video',
      mimeType: 'video/mp4',
      sizeBytes: 3049426944, // ~2.84 GB
      durationSec: 866, // 14:26
      thumbnailUrl: '/src/assets/images/video_frame_kyoto_4k_1795877132635.jpg',
      storageMode: 'local_mirror',
      syncState: 'synced',
      version: 2,
      originDeviceId: 'PC-A-9F3C',
      originDeviceName: '电脑A · 主力剪辑台式机',
      isConflict: 0,
      conflictOfId: null,
      lastAccessedAt: daysAgoIso(1),
      updatedAt: daysAgoIso(1),
      createdAt: daysAgoIso(6),
    },
    {
      id: 'file-vid-studio',
      name: '桌面音频棚_产品测评A机位.mov',
      relPath: '视频素材/桌面音频棚_产品测评A机位.mov',
      folder: '视频素材',
      category: 'video',
      mimeType: 'video/quicktime',
      sizeBytes: 1739461754, // ~1.62 GB
      durationSec: 378, // 06:18
      thumbnailUrl: '/src/assets/images/video_frame_product_shoot_1795877132674.jpg',
      storageMode: 'local_mirror',
      syncState: 'synced',
      version: 1,
      originDeviceId: 'PC-A-9F3C',
      originDeviceName: '电脑A · 主力剪辑台式机',
      isConflict: 0,
      conflictOfId: null,
      lastAccessedAt: daysAgoIso(4),
      updatedAt: daysAgoIso(4),
      createdAt: daysAgoIso(12),
    },
    {
      id: 'file-vid-fjord',
      name: '峡湾环海公路_全段行车原片.mkv',
      relPath: '视频素材/峡湾环海公路_全段行车原片.mkv',
      folder: '视频素材',
      category: 'video',
      mimeType: 'video/x-matroska',
      sizeBytes: 5132485918, // ~4.78 GB
      durationSec: 1365, // 22:45
      thumbnailUrl: '/src/assets/images/video_frame_mountain_road_1795877133516.jpg',
      storageMode: 'cloud_placeholder',
      syncState: 'synced',
      version: 1,
      originDeviceId: 'PC-C-4D1E',
      originDeviceName: '电脑C · 客厅影音主机',
      isConflict: 0,
      conflictOfId: null,
      lastAccessedAt: daysAgoIso(52),
      updatedAt: daysAgoIso(48),
      createdAt: daysAgoIso(55),
    },
    {
      id: 'file-vid-desk',
      name: '工作室桌面搭建_俯拍空镜合集.mp4',
      relPath: '视频素材/工作室桌面搭建_俯拍空镜合集.mp4',
      folder: '视频素材',
      category: 'video',
      mimeType: 'video/mp4',
      sizeBytes: 2093796556, // ~1.95 GB
      durationSec: 552, // 09:12
      thumbnailUrl: '/src/assets/images/video_frame_desk_setup_1795877134661.jpg',
      storageMode: 'local_mirror',
      syncState: 'synced',
      version: 1,
      originDeviceId: 'PC-A-9F3C',
      originDeviceName: '电脑A · 主力剪辑台式机',
      isConflict: 0,
      conflictOfId: null,
      lastAccessedAt: daysAgoIso(38),
      updatedAt: daysAgoIso(36),
      createdAt: daysAgoIso(40),
    },
    {
      id: 'file-doc-script',
      name: 'Q4视频选题策划与分镜脚本.docx',
      relPath: '办公文档/Q4视频选题策划与分镜脚本.docx',
      folder: '办公文档',
      category: 'document',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      sizeBytes: 5054136, // 4.82 MB
      durationSec: null,
      thumbnailUrl: null,
      storageMode: 'local_mirror',
      syncState: 'conflict',
      version: 3,
      originDeviceId: 'PC-A-9F3C',
      originDeviceName: '电脑A · 主力剪辑台式机',
      isConflict: 0,
      conflictOfId: null,
      lastAccessedAt: daysAgoIso(0, 18),
      updatedAt: daysAgoIso(0, 18),
      createdAt: daysAgoIso(14),
    },
    {
      id: 'file-doc-script-conflict',
      name: 'Q4视频选题策划与分镜脚本.sync-conflict-20261128-054210-PCB7F2A.docx',
      relPath: '办公文档/Q4视频选题策划与分镜脚本.sync-conflict-20261128-054210-PCB7F2A.docx',
      folder: '办公文档',
      category: 'document',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      sizeBytes: 5148508, // 4.91 MB
      durationSec: null,
      thumbnailUrl: null,
      storageMode: 'local_mirror',
      syncState: 'conflict',
      version: 3,
      originDeviceId: 'PC-B-7F2A',
      originDeviceName: '电脑B · 随行办公笔记本',
      isConflict: 1,
      conflictOfId: 'file-doc-script',
      lastAccessedAt: daysAgoIso(0, 42),
      updatedAt: daysAgoIso(0, 42),
      createdAt: daysAgoIso(0, 42),
    },
    {
      id: 'file-doc-budget',
      name: '2026年度个人工作室预算与设备清单.xlsx',
      relPath: '办公文档/2026年度个人工作室预算与设备清单.xlsx',
      folder: '办公文档',
      category: 'document',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      sizeBytes: 19293798, // 18.4 MB
      durationSec: null,
      thumbnailUrl: null,
      storageMode: 'local_mirror',
      syncState: 'synced',
      version: 4,
      originDeviceId: 'PC-B-7F2A',
      originDeviceName: '电脑B · 随行办公笔记本',
      isConflict: 0,
      conflictOfId: null,
      lastAccessedAt: daysAgoIso(0, 95),
      updatedAt: daysAgoIso(0, 95),
      createdAt: daysAgoIso(30),
    },
    {
      id: 'file-doc-deck',
      name: '跨端同步与NAS存储架构汇报.pptx',
      relPath: '办公文档/跨端同步与NAS存储架构汇报.pptx',
      folder: '办公文档',
      category: 'document',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      sizeBytes: 44669337, // 42.6 MB
      durationSec: null,
      thumbnailUrl: null,
      storageMode: 'local_mirror',
      syncState: 'synced',
      version: 2,
      originDeviceId: 'PC-B-7F2A',
      originDeviceName: '电脑B · 随行办公笔记本',
      isConflict: 0,
      conflictOfId: null,
      lastAccessedAt: daysAgoIso(2),
      updatedAt: daysAgoIso(2),
      createdAt: daysAgoIso(9),
    },
    {
      id: 'file-doc-lut',
      name: '索尼FX3拍摄参数与LUT调色手册.pdf',
      relPath: '办公文档/索尼FX3拍摄参数与LUT调色手册.pdf',
      folder: '办公文档',
      category: 'document',
      mimeType: 'application/pdf',
      sizeBytes: 28206694, // 26.9 MB
      durationSec: null,
      thumbnailUrl: null,
      storageMode: 'local_mirror',
      syncState: 'synced',
      version: 1,
      originDeviceId: 'PC-C-4D1E',
      originDeviceName: '电脑C · 客厅影音主机',
      isConflict: 0,
      conflictOfId: null,
      lastAccessedAt: daysAgoIso(5),
      updatedAt: daysAgoIso(5),
      createdAt: daysAgoIso(21),
    },
  ];

  for (const f of seedFiles) {
    const blockSize = computeSyncthingBlockSize(f.sizeBytes);
    const blockCount = Math.max(1, Math.ceil(f.sizeBytes / blockSize));
    const fileHash = crypto.createHash('sha256').update(`${f.id}:${f.version}:${f.sizeBytes}`).digest('hex');

    insertFile.run(
      f.id,
      f.name,
      f.relPath,
      f.folder,
      f.category,
      f.mimeType,
      f.sizeBytes,
      blockSize,
      blockCount,
      fileHash,
      f.durationSec,
      f.thumbnailUrl,
      f.storageMode,
      f.syncState,
      f.version,
      f.originDeviceId,
      f.originDeviceName,
      f.isConflict,
      f.conflictOfId,
      f.lastAccessedAt,
      f.updatedAt,
      f.createdAt
    );

    if (f.category === 'document') {
      writeSeedCompanionFile(
        f.relPath,
        `云脉同步 SyncPulse 个人文件归档\n文件名: ${f.name}\n版本: v${f.version}\n来源设备: ${f.originDeviceName}\nSHA-256: ${fileHash}\n`
      );
    }

    insertVersion.run(
      `ver-${f.id}-v${f.version}`,
      f.id,
      f.version,
      f.sizeBytes,
      fileHash,
      f.originDeviceName,
      f.isConflict ? '多端离线编辑产生的冲突副本' : '主服务器分块校验落盘',
      f.isConflict,
      f.isConflict ? f.name : null,
      f.updatedAt
    );

    if (f.version > 1 && !f.isConflict) {
      const prevHash = crypto.createHash('sha256').update(`${f.id}:v${f.version - 1}`).digest('hex');
      insertVersion.run(
        `ver-${f.id}-v${f.version - 1}`,
        f.id,
        f.version - 1,
        Math.round(f.sizeBytes * 0.94),
        prevHash,
        '电脑B',
        '增量同步前自动归档快照',
        0,
        null,
        daysAgoIso(3)
      );
    }
  }

  // Seed recent completed transfer sessions so Dashboard immediately demonstrates real BEP metrics
  const insertTransfer = db.prepare(`
    INSERT INTO transfer_sessions (
      id, file_name, rel_path, folder, category, mime_type, size_bytes,
      block_size, total_blocks, expected_hashes_json, received_indices_json,
      reused_indices_json, duration_sec, thumbnail_url, device_id, device_name,
      link_mode, compression_enabled, base_version, status, bytes_transferred,
      bytes_saved_delta, speed_bps, started_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const kyotoBlocks = 182;
  const kyotoReused = Array.from({ length: 138 }, (_, i) => i);
  const kyotoSent = Array.from({ length: 44 }, (_, i) => i + 138);
  insertTransfer.run(
    'tx-seed-kyoto',
    '京都暮色航拍_4K60_主剪辑.mp4',
    '视频素材/京都暮色航拍_4K60_主剪辑.mp4',
    '视频素材',
    'video',
    'video/mp4',
    3049426944,
    16777216,
    kyotoBlocks,
    '[]',
    JSON.stringify(kyotoSent),
    JSON.stringify(kyotoReused),
    866,
    '/src/assets/images/video_frame_kyoto_4k_1795877132635.jpg',
    'PC-A-9F3C',
    '电脑A · 主力剪辑台式机',
    'lan',
    0,
    1,
    'completed',
    737280000,
    2312146944,
    118400000, // ~113 MB/s LAN
    daysAgoIso(0, 64),
    daysAgoIso(0, 62)
  );

  const deckBlocks = 86;
  const deckReused = Array.from({ length: 71 }, (_, i) => i);
  const deckSent = Array.from({ length: 15 }, (_, i) => i + 71);
  insertTransfer.run(
    'tx-seed-deck',
    '跨端同步与NAS存储架构汇报.pptx',
    '办公文档/跨端同步与NAS存储架构汇报.pptx',
    '办公文档',
    'document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    44669337,
    524288,
    deckBlocks,
    '[]',
    JSON.stringify(deckSent),
    JSON.stringify(deckReused),
    null,
    null,
    'PC-B-7F2A',
    '电脑B · 随行办公笔记本',
    'remote',
    1,
    1,
    'completed',
    7864320,
    36805017,
    14200000, // ~13.5 MB/s Remote compressed
    daysAgoIso(0, 35),
    daysAgoIso(0, 34)
  );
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
    globalIgnorePatterns: map.get('globalIgnorePatterns') || '',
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
    } else if (f.category === 'document') {
      documentBytes += f.sizeBytes;
    } else {
      otherBytes += f.sizeBytes;
    }
  }

  const versionRow = getDb()
    .prepare('SELECT COALESCE(SUM(size_bytes), 0) as total FROM file_versions WHERE is_conflict_copy = 0')
    .get() as { total: number };
  // Include archived historical overhead (approx 15% of non-current snapshots)
  const historyOverhead = Math.round(Math.max(0, Number(versionRow.total) - masterTotalBytes));
  conflictAndVersionBytes += historyOverhead;

  const deltaRow = getDb()
    .prepare('SELECT COALESCE(SUM(bytes_saved_delta), 0) as saved FROM transfer_sessions')
    .get() as { saved: number };

  return {
    masterTotalBytes,
    masterCapacityBytes: 4 * 1024 * 1024 * 1024 * 1024, // 4 TB Master NAS Vault
    localUsedBytes,
    localCapacityBytes: 512 * 1024 * 1024 * 1024, // 512 GB Local Windows SSD
    reclaimedByPlaceholderBytes,
    videoBytes,
    documentBytes,
    otherBytes,
    conflictAndVersionBytes,
    totalDeltaSavedBytes: Number(deltaRow.saved || 0),
    totalFiles: files.length,
    placeholderCount,
    conflictCount,
  };
}

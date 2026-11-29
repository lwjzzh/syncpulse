export type FileCategory = 'video' | 'image' | 'document' | 'other';
export type StorageMode = 'local_mirror' | 'cloud_placeholder';
export type SyncState = 'synced' | 'syncing' | 'conflict';
export type LinkMode = 'lan' | 'remote';
export type TransferStatus = 'active' | 'paused' | 'completed' | 'cancelled' | 'error';
export type DeviceStatus = 'online' | 'syncing' | 'offline';

export interface SyncFile {
  id: string;
  name: string;
  relPath: string;
  folder: string;
  folderId: string | null;
  category: FileCategory;
  mimeType: string;
  sizeBytes: number;
  blockSize: number;
  blockCount: number;
  fileHash: string;
  durationSec: number | null;
  thumbnailUrl: string | null;
  storageMode: StorageMode;
  syncState: SyncState;
  version: number;
  originDeviceId: string;
  originDeviceName: string;
  isConflict: boolean;
  conflictOfId: string | null;
  hasPhysicalFile: boolean;
  lastAccessedAt: string;
  updatedAt: string;
  createdAt: string;
}

export interface SyncFolder {
  id: string;
  deviceId: string;
  deviceName: string;
  name: string;
  localPath: string;
  syncMode: 'bidirectional' | 'smart_placeholder';
  fileCount: number;
  totalBytes: number;
  createdAt: string;
}

export interface FileVersion {
  id: string;
  fileId: string;
  version: number;
  sizeBytes: number;
  fileHash: string;
  deviceName: string;
  note: string;
  isConflictCopy: boolean;
  conflictFilename: string | null;
  createdAt: string;
}

export interface TransferSession {
  id: string;
  fileName: string;
  relPath: string;
  folder: string;
  category: FileCategory;
  mimeType: string;
  sizeBytes: number;
  blockSize: number;
  totalBlocks: number;
  receivedIndices: number[];
  reusedIndices: number[];
  durationSec: number | null;
  thumbnailUrl: string | null;
  deviceId: string;
  deviceName: string;
  linkMode: LinkMode;
  compressionEnabled: boolean;
  baseVersion: number | null;
  status: TransferStatus;
  bytesTransferred: number;
  bytesSavedDelta: number;
  speedBps: number;
  startedAt: string;
  updatedAt: string;
}

export interface DeviceNode {
  id: string;
  name: string;
  os: string;
  syncPath: string;
  networkMode: LinkMode;
  ipAddress: string;
  status: DeviceStatus;
  lastSeenAt: string;
  syncedPercent: number;
  localUsedBytes: number;
  ignorePatterns: string;
  isMaster: boolean;
  tokenPreview: string;
}

export interface StorageSummary {
  masterTotalBytes: number;
  masterCapacityBytes: number;
  localUsedBytes: number;
  localCapacityBytes: number;
  reclaimedByPlaceholderBytes: number;
  videoBytes: number;
  imageBytes: number;
  documentBytes: number;
  otherBytes: number;
  conflictAndVersionBytes: number;
  totalDeltaSavedBytes: number;
  totalFiles: number;
  placeholderCount: number;
  conflictCount: number;
}

export interface SyncSettings {
  masterDisplayPath: string;
  masterLanUrl: string;
  defaultLinkMode: LinkMode;
  remoteCompression: boolean;
  coldVideoDaysThreshold: number;
  globalIgnorePatterns: string;
  passcodeProtected: boolean;
  passcodeFromEnv: boolean;
}

export interface BootstrapPayload {
  files: SyncFile[];
  devices: DeviceNode[];
  syncFolders: SyncFolder[];
  transfers: TransferSession[];
  storage: StorageSummary;
  settings: SyncSettings;
}

export interface WsServerEvent {
  type:
    | 'connected'
    | 'file:synced'
    | 'file:updated'
    | 'file:deleted'
    | 'folder:updated'
    | 'folder:deleted'
    | 'transfer:updated'
    | 'device:updated'
    | 'device:deleted'
    | 'storage:updated'
    | 'settings:updated';
  payload: unknown;
  timestamp: string;
}

/**
 * Syncthing BEP v1 dynamic block sizing (128 KiB to 16 MiB)
 * Targets roughly 1,000 - 2,000 blocks per file to balance delta granularity and index compactness.
 */
export function computeSyncthingBlockSize(fileSize: number): number {
  const KiB = 1024;
  const MiB = 1024 * 1024;
  if (fileSize <= 4 * MiB) return 128 * KiB;
  if (fileSize <= 16 * MiB) return 256 * KiB;
  if (fileSize <= 64 * MiB) return 512 * KiB;
  if (fileSize <= 256 * MiB) return 1 * MiB;
  if (fileSize <= 512 * MiB) return 2 * MiB;
  if (fileSize <= 1024 * MiB) return 4 * MiB;
  if (fileSize <= 2048 * MiB) return 8 * MiB;
  return 16 * MiB;
}

export function classifyFileCategory(fileName: string, mimeType = ''): FileCategory {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (
    mimeType.startsWith('video/') ||
    ['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v', 'flv', 'wmv', 'ts'].includes(ext)
  ) {
    return 'video';
  }
  if (
    mimeType.startsWith('image/') ||
    ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'heic', 'heif', 'ico', 'tif', 'tiff'].includes(ext)
  ) {
    return 'image';
  }
  if (
    mimeType.includes('pdf') ||
    mimeType.includes('word') ||
    mimeType.includes('spreadsheet') ||
    mimeType.includes('presentation') ||
    mimeType.startsWith('text/') ||
    ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'csv', 'rtf', 'pages', 'numbers', 'key'].includes(ext)
  ) {
    return 'document';
  }
  return 'other';
}

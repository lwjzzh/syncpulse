import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const DATA_ROOT = process.env.SYNC_VAULT_DIR
  ? path.resolve(process.env.SYNC_VAULT_DIR)
  : path.resolve(process.cwd(), 'sync_data');

export const DB_PATH = path.join(DATA_ROOT, 'syncpulse.db');
export const VAULT_DIR = path.join(DATA_ROOT, 'vault');
export const BLOCKS_DIR = path.join(DATA_ROOT, 'blocks');
export const STAGING_DIR = path.join(DATA_ROOT, 'staging');

export function ensureStorageDirectories(): void {
  for (const dir of [DATA_ROOT, VAULT_DIR, BLOCKS_DIR, STAGING_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

/**
 * Sanitizes a user-provided relative path and verifies strict confinement inside baseDir.
 */
export function normalizeRelPath(input: string): string {
  const cleaned = input
    .replace(/\\/g, '/')
    .replace(/\0/g, '')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .join('/');

  if (!cleaned) {
    throw new Error('无效的文件路径');
  }
  return cleaned;
}

export function resolveConfinedPath(baseDir: string, relPath: string): string {
  const safeRel = normalizeRelPath(relPath);
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, safeRel);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('路径越权检查失败');
  }
  return resolvedTarget;
}

export function isValidSha256(hash: string): boolean {
  return /^[a-f0-9]{64}$/i.test(hash);
}

export function getBlockFilePath(blockHash: string): string {
  if (!isValidSha256(blockHash)) {
    throw new Error('无效的分块哈希格式');
  }
  const normalized = blockHash.toLowerCase();
  const resolved = path.resolve(BLOCKS_DIR, normalized);
  if (!resolved.startsWith(path.resolve(BLOCKS_DIR) + path.sep)) {
    throw new Error('分块路径越权');
  }
  return resolved;
}

export function hasBlock(blockHash: string): boolean {
  if (!isValidSha256(blockHash)) return false;
  return fs.existsSync(getBlockFilePath(blockHash));
}

export function writeBlock(expectedHash: string, buffer: Buffer): { verified: boolean; actualHash: string } {
  const actualHash = crypto.createHash('sha256').update(buffer).digest('hex');
  if (actualHash !== expectedHash.toLowerCase()) {
    return { verified: false, actualHash };
  }
  const target = getBlockFilePath(actualHash);
  if (!fs.existsSync(target)) {
    const tmp = `${target}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, buffer);
    fs.renameSync(tmp, target);
  }
  return { verified: true, actualHash };
}

export function assembleBlocksToVault(blockHashes: string[], relPath: string): {
  fullPath: string;
  fileHash: string;
  sizeBytes: number;
} {
  const fullPath = resolveConfinedPath(VAULT_DIR, relPath);
  const parentDir = path.dirname(fullPath);
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
  }

  const tmpPath = path.join(STAGING_DIR, `assemble_${crypto.randomBytes(8).toString('hex')}.tmp`);
  const hashSum = crypto.createHash('sha256');
  let totalBytes = 0;

  const fd = fs.openSync(tmpPath, 'w');
  try {
    for (const blockHash of blockHashes) {
      const blockPath = getBlockFilePath(blockHash);
      if (!fs.existsSync(blockPath)) {
        throw new Error(`缺失数据块: ${blockHash.slice(0, 12)}`);
      }
      const chunk = fs.readFileSync(blockPath);
      fs.writeSync(fd, chunk);
      hashSum.update(chunk);
      totalBytes += chunk.length;
    }
  } finally {
    fs.closeSync(fd);
  }

  fs.renameSync(tmpPath, fullPath);
  return {
    fullPath,
    fileHash: hashSum.digest('hex'),
    sizeBytes: totalBytes,
  };
}

export function vaultFileExists(relPath: string): boolean {
  try {
    const fullPath = resolveConfinedPath(VAULT_DIR, relPath);
    return fs.existsSync(fullPath);
  } catch {
    return false;
  }
}

export function removeVaultFile(relPath: string): void {
  try {
    const fullPath = resolveConfinedPath(VAULT_DIR, relPath);
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
    }
  } catch {
    // Ignore missing or invalid file on cleanup
  }
}

export function writeSeedCompanionFile(relPath: string, content: string): void {
  const fullPath = resolveConfinedPath(VAULT_DIR, relPath);
  const parentDir = path.dirname(fullPath);
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
  }
  if (!fs.existsSync(fullPath)) {
    fs.writeFileSync(fullPath, content, 'utf-8');
  }
}

export function renameVaultFile(oldRelPath: string, newRelPath: string): void {
  const srcPath = resolveConfinedPath(VAULT_DIR, oldRelPath);
  const dstPath = resolveConfinedPath(VAULT_DIR, newRelPath);
  if (!fs.existsSync(srcPath)) return;
  const dstDir = path.dirname(dstPath);
  if (!fs.existsSync(dstDir)) {
    fs.mkdirSync(dstDir, { recursive: true });
  }
  fs.renameSync(srcPath, dstPath);
}

export function replaceVaultFile(srcRelPath: string, dstRelPath: string): void {
  const srcPath = resolveConfinedPath(VAULT_DIR, srcRelPath);
  const dstPath = resolveConfinedPath(VAULT_DIR, dstRelPath);
  if (!fs.existsSync(srcPath)) return;
  const dstDir = path.dirname(dstPath);
  if (!fs.existsSync(dstDir)) {
    fs.mkdirSync(dstDir, { recursive: true });
  }
  const tmpPath = `${dstPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.copyFileSync(srcPath, tmpPath);
  fs.renameSync(tmpPath, dstPath);
}


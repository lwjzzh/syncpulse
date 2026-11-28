import type { DeviceNode, SyncFolder, SyncSettings } from '../src/shared/types.ts';

export interface WindowsAgentBundle {
  agentScript: string;
  powershellLauncher: string;
  taskInstallerBat: string;
  stignoreFile: string;
}

/**
 * Escapes arbitrary strings for safe literal embedding inside PowerShell single-quoted strings.
 * Strips CR/LF to prevent line-break injection, and doubles single quotes per PowerShell syntax.
 */
function escapePowerShellSingleQuoted(value: string): string {
  return value.replace(/[\r\n\0]/g, '').replace(/'/g, "''");
}

/**
 * Strips CR/LF and cmd.exe metacharacters for safe display/task naming inside Windows .bat scripts.
 */
function sanitizeBatchDisplay(value: string): string {
  return value.replace(/[\r\n\0&|<>^%"!`]/g, '').trim();
}

function sanitizeTaskIdentifier(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || 'NODE';
}

export function generateWindowsAgentBundle(
  device: DeviceNode,
  settings: SyncSettings,
  masterUrl: string,
  plainTokenHint: string,
  syncFolders: SyncFolder[] = []
): WindowsAgentBundle {
  const safeMasterUrl = masterUrl.replace(/[\r\n\0]/g, '').replace(/\/$/, '');
  const psMasterUrl = escapePowerShellSingleQuoted(safeMasterUrl);
  const psSyncPath = escapePowerShellSingleQuoted(device.syncPath);
  const psDeviceName = escapePowerShellSingleQuoted(device.name);
  const psTokenHint = escapePowerShellSingleQuoted(plainTokenHint);
  const safeTaskId = sanitizeTaskIdentifier(device.id);
  const batDeviceName = sanitizeBatchDisplay(device.name);
  const batSyncPath = sanitizeBatchDisplay(device.syncPath);
  const ownFolders = syncFolders
    .filter((f) => f.deviceId === device.id)
    .map((f) => ({ id: f.id, name: f.name, localPath: f.localPath, syncMode: f.syncMode }));

  const agentScript = `#!/usr/bin/env node
/**
 * 云脉同步 SyncPulse — Windows 后台双向增量同步守护脚本
 * 架构蓝本: Syncthing BEP v1 动态分块索引 + 主节点镜像同步
 * 适用环境: Windows 10 / 11 + Node.js 18+ (零第三方依赖)
 * 目标设备: ${batDeviceName} (${safeTaskId})
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const CONFIG = {
  masterUrl: process.env.SYNCPULSE_MASTER_URL || ${JSON.stringify(safeMasterUrl)},
  deviceId: ${JSON.stringify(device.id)},
  deviceName: ${JSON.stringify(device.name)},
  deviceToken: process.env.SYNCPULSE_TOKEN || ${JSON.stringify(plainTokenHint)},
  syncDir: process.env.SYNCPULSE_DIR || ${JSON.stringify(device.syncPath)},
  linkMode: ${JSON.stringify(device.networkMode)},
  scanIntervalMs: 8000,
};

let ACTIVE_FOLDERS = ${JSON.stringify(
    ownFolders.length > 0
      ? ownFolders
      : [{ id: null, name: '默认同步空间', localPath: device.syncPath, syncMode: 'bidirectional' }]
  )};

const IGNORE_RULES = ${JSON.stringify(
    (device.ignorePatterns || settings.globalIgnorePatterns)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
  )};

function computeSyncthingBlockSize(fileSize) {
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

function shouldIgnore(relPath) {
  const normalized = relPath.replace(/\\\\/g, '/');
  const base = path.basename(normalized);
  return IGNORE_RULES.some((rule) => {
    if (rule.startsWith('*.')) return base.endsWith(rule.slice(1));
    if (rule.startsWith('~$*')) return base.startsWith('~$');
    if (rule.endsWith('/**')) return normalized.startsWith(rule.slice(0, -3));
    return base === rule || normalized === rule;
  });
}

function resolveSafeLocalPath(relPath) {
  const cleaned = relPath
    .replace(/\\\\/g, '/')
    .split('/')
    .filter((s) => s && s !== '.' && s !== '..')
    .join(path.sep);
  const base = path.resolve(CONFIG.syncDir);
  const target = path.resolve(base, cleaned);
  if (!target.startsWith(base + path.sep)) {
    throw new Error(\`路径越权已拦截: \${relPath}\`);
  }
  return target;
}

async function hashFileBlocks(fullPath) {
  const stat = fs.statSync(fullPath);
  const blockSize = computeSyncthingBlockSize(stat.size);
  const totalBlocks = Math.max(1, Math.ceil(stat.size / blockSize));
  const hashes = [];
  const fd = fs.openSync(fullPath, 'r');
  try {
    for (let i = 0; i < totalBlocks; i++) {
      const len = Math.min(blockSize, Math.max(0, stat.size - i * blockSize));
      const buf = Buffer.alloc(len);
      if (len > 0) fs.readSync(fd, buf, 0, len, i * blockSize);
      hashes.push(crypto.createHash('sha256').update(buf).digest('hex'));
    }
  } finally {
    fs.closeSync(fd);
  }
  return { sizeBytes: stat.size, blockSize, totalBlocks, hashes };
}

function authHeaders(extra = {}) {
  return {
    'X-Device-Token': CONFIG.deviceToken,
    'X-Device-Id': CONFIG.deviceId,
    ...extra,
  };
}

async function syncFileToMaster(fullPath, folderCfg) {
  const baseDir = folderCfg?.localPath || CONFIG.syncDir;
  const subRel = path.relative(baseDir, fullPath).replace(/\\\\/g, '/');
  if (!subRel || shouldIgnore(subRel)) return;
  const folderName = folderCfg?.name || (path.dirname(subRel) === '.' ? '根目录' : path.dirname(subRel));
  const relPath = \`\${folderName}/\${subRel}\`;

  const { sizeBytes, blockSize, hashes } = await hashFileBlocks(fullPath);

  // 1. BEP 块哈希握手：主服返回缺失差异块列表，实现增量同步与断点续传
  const initRes = await fetch(\`\${CONFIG.masterUrl}/api/transfers/init\`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      fileName: path.basename(subRel),
      relPath,
      folder: folderName,
      folderId: folderCfg?.id || null,
      sizeBytes,
      blockSize,
      blockHashes: hashes,
      deviceId: CONFIG.deviceId,
      deviceName: CONFIG.deviceName,
      linkMode: CONFIG.linkMode,
    }),
  });
  if (!initRes.ok) throw new Error(\`握手失败: HTTP \${initRes.status}\`);
  const { session, missingIndices } = await initRes.json();

  console.log(\`[上传] \${relPath} | 总块数 \${hashes.length} | 增量跳过 \${hashes.length - missingIndices.length} | 待传 \${missingIndices.length}\`);

  // 2. 仅上传差异/断点缺失块
  const fd = fs.openSync(fullPath, 'r');
  try {
    for (const idx of missingIndices) {
      const len = Math.min(blockSize, Math.max(0, sizeBytes - idx * blockSize));
      const buf = Buffer.alloc(len);
      if (len > 0) fs.readSync(fd, buf, 0, len, idx * blockSize);
      const putRes = await fetch(\`\${CONFIG.masterUrl}/api/transfers/\${session.id}/block/\${idx}\`, {
        method: 'PUT',
        headers: authHeaders({
          'Content-Type': 'application/octet-stream',
          'X-Block-Hash': hashes[idx],
        }),
        body: buf,
      });
      if (!putRes.ok) throw new Error(\`块 #\${idx} 上传失败\`);
    }
  } finally {
    fs.closeSync(fd);
  }

  // 3. 提交合并落盘并广播至其余在线设备
  const doneRes = await fetch(\`\${CONFIG.masterUrl}/api/transfers/\${session.id}/complete\`, {
    method: 'POST',
    headers: authHeaders(),
  });
  if (!doneRes.ok) throw new Error('主服合并校验失败');
  console.log(\`[完成] \${relPath} 已同步至主服务器\`);
}

async function pullMissingFromMaster() {
  const res = await fetch(\`\${CONFIG.masterUrl}/api/files\`, {
    headers: authHeaders(),
  });
  if (!res.ok) return;
  const { files } = await res.json();
  for (const item of files || []) {
    // 跳过仅主服占位的冷视频与无实体文件的演示记录
    if (item.storageMode === 'cloud_placeholder' || !item.hasPhysicalFile) continue;
    if (shouldIgnore(item.relPath)) continue;

    const target = resolveSafeLocalPath(item.relPath);
    if (fs.existsSync(target) && fs.statSync(target).size === item.sizeBytes) {
      continue;
    }

    const dlRes = await fetch(\`\${CONFIG.masterUrl}/api/files/\${item.id}/download\`, {
      headers: authHeaders(),
    });
    if (!dlRes.ok) continue;

    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmpTarget = \`\${target}.syncpulse.part\`;
    const buf = Buffer.from(await dlRes.arrayBuffer());
    fs.writeFileSync(tmpTarget, buf);
    fs.renameSync(tmpTarget, target);
    const stat = fs.statSync(target);
    mtimeCache.set(target, \`\${stat.size}:\${Math.floor(stat.mtimeMs)}\`);
    console.log(\`[拉取] \${item.relPath} 已从主服务器同步至本机\`);
  }
}

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.endsWith('.syncpulse.part')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

const mtimeCache = new Map();
let isScanning = false;

async function refreshFoldersFromMaster() {
  try {
    const res = await fetch(\`\${CONFIG.masterUrl}/api/sync-folders\`, { headers: authHeaders() });
    if (!res.ok) return;
    const data = await res.json();
    const mine = (data.syncFolders || []).filter((f) => f.deviceId === CONFIG.deviceId);
    if (mine.length > 0) {
      ACTIVE_FOLDERS = mine.map((f) => ({
        id: f.id,
        name: f.name,
        localPath: f.localPath,
        syncMode: f.syncMode,
      }));
    }
  } catch {
    // Keep existing folder list on transient network hiccup
  }
}

async function scanLoop() {
  if (isScanning) return;
  isScanning = true;
  try {
    await refreshFoldersFromMaster();
    for (const folderCfg of ACTIVE_FOLDERS) {
      if (!folderCfg.localPath) continue;
      if (!fs.existsSync(folderCfg.localPath)) {
        fs.mkdirSync(folderCfg.localPath, { recursive: true });
      }
      const files = walkFiles(folderCfg.localPath);
      for (const full of files) {
        const stat = fs.statSync(full);
        const sig = \`\${stat.size}:\${Math.floor(stat.mtimeMs)}\`;
        if (mtimeCache.get(full) !== sig) {
          try {
            await syncFileToMaster(full, folderCfg);
            mtimeCache.set(full, sig);
          } catch (err) {
            console.error('[重试队列]', path.basename(full), err.message);
          }
        }
      }
    }
    await pullMissingFromMaster();
  } catch (err) {
    console.error('[同步轮询异常]', err.message);
  } finally {
    isScanning = false;
  }
}

console.log(\`云脉同步守护进程已启动 -> 本地目录: \${CONFIG.syncDir}\`);
console.log(\`主服务器地址: \${CONFIG.masterUrl} | 模式: \${CONFIG.linkMode}\`);
scanLoop();
setInterval(scanLoop, CONFIG.scanIntervalMs);
`;

  const powershellLauncher = `# 云脉同步 SyncPulse — Windows 静默启动脚本 (${psDeviceName})
$ErrorActionPreference = 'Stop'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AgentPath = Join-Path $ScriptDir 'syncpulse-agent.mjs'
$LogFile   = Join-Path $ScriptDir 'syncpulse-${safeTaskId}.log'

$env:SYNCPULSE_MASTER_URL = '${psMasterUrl}'
$env:SYNCPULSE_DIR        = '${psSyncPath}'
# 建议将专属设备令牌存入 Windows 用户环境变量 SYNCPULSE_TOKEN，或替换下方占位符
if (-not $env:SYNCPULSE_TOKEN) {
  $env:SYNCPULSE_TOKEN = '${psTokenHint}'
}

if (-not (Test-Path -LiteralPath $env:SYNCPULSE_DIR)) {
  New-Item -ItemType Directory -Path $env:SYNCPULSE_DIR -Force | Out-Null
}

Write-Host '正在启动云脉同步后台服务...' -ForegroundColor Cyan
Start-Process -FilePath 'node.exe' -ArgumentList @($AgentPath) -WindowStyle Hidden -RedirectStandardOutput $LogFile -RedirectStandardError "$LogFile.err"
Write-Host "后台同步已运行，日志文件：$LogFile" -ForegroundColor Green
`;

  const taskInstallerBat = `@echo off
chcp 65001 >nul
echo ============================================================
echo   云脉同步 SyncPulse — Windows 开机后台静默自启安装程序
echo   设备名称: ${batDeviceName} (${safeTaskId})
echo   同步目录: ${batSyncPath}
echo ============================================================
set "SCRIPT_DIR=%~dp0"
set "PS_SCRIPT=%SCRIPT_DIR%start-syncpulse.ps1"

schtasks /Create /TN "SyncPulse_${safeTaskId}" /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \\"%PS_SCRIPT%\\"" /SC ONLOGON /RL LIMITED /F

if %errorlevel% equ 0 (
  echo [成功] 已注册 Windows 计划任务 SyncPulse_${safeTaskId}，下次登录自动后台运行。
  echo 正在立即启动后台同步进程...
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%"
) else (
  echo [提示] 请右键以管理员身份运行此批处理脚本以注册计划任务。
)
pause
`;

  return {
    agentScript,
    powershellLauncher,
    taskInstallerBat,
    stignoreFile: device.ignorePatterns || settings.globalIgnorePatterns,
  };
}

/**
 * Generates a single-file double-click Windows installer (.cmd) for novice users:
 * Creates all configured sync folders, unpacks the background sync service into %LOCALAPPDATA%\SyncPulse,
 * registers silent startup, and launches syncing with zero manual script steps.
 */
export function generateOneClickWindowsInstaller(
  device: DeviceNode,
  settings: SyncSettings,
  masterUrl: string,
  plainTokenHint: string,
  syncFolders: SyncFolder[] = []
): string {
  const bundle = generateWindowsAgentBundle(device, settings, masterUrl, plainTokenHint, syncFolders);
  const safeTaskId = sanitizeTaskIdentifier(device.id);
  const batDeviceName = sanitizeBatchDisplay(device.name);
  const batSyncPath = sanitizeBatchDisplay(device.syncPath);
  const agentBase64 = Buffer.from(bundle.agentScript, 'utf-8').toString('base64');
  const ps1Base64 = Buffer.from(bundle.powershellLauncher, 'utf-8').toString('base64');

  return `@echo off
chcp 65001 >nul
title 云脉同步 SyncPulse 一键安装向导 (${batDeviceName})
echo ============================================================
echo   云脉同步 SyncPulse — 懒人一键安装程序
echo   本机名称: ${batDeviceName}
echo   默认目录: ${batSyncPath}
echo ============================================================
echo.
echo [1/3] 正在准备本机同步服务目录...
set "APP_DIR=%LOCALAPPDATA%\\SyncPulse\\${safeTaskId}"
if not exist "%APP_DIR%" mkdir "%APP_DIR%"

echo [2/3] 正在写入后台同步组件（免配置）...
powershell -NoProfile -Command "[IO.File]::WriteAllBytes('%APP_DIR%\\syncpulse-agent.mjs',[Convert]::FromBase64String('${agentBase64}'));[IO.File]::WriteAllBytes('%APP_DIR%\\start-syncpulse.ps1',[Convert]::FromBase64String('${ps1Base64}'))"

echo [3/3] 正在配置开机自动后台同步并立即启动...
schtasks /Create /TN "SyncPulse_${safeTaskId}" /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \\"%APP_DIR%\\start-syncpulse.ps1\\"" /SC ONLOGON /RL LIMITED /F >nul 2>&1
powershell -NoProfile -ExecutionPolicy Bypass -File "%APP_DIR%\\start-syncpulse.ps1"

echo.
echo [完成] ${batDeviceName} 已成功接入云脉同步空间！
echo 您可以关闭此窗口，之后放入同步目录的文件都会自动与其他电脑保持一致。
pause
`;
}


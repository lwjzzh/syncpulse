import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  Download,
  FileText,
  Film,
  FolderInput,
  GitBranch,
  HardDrive,
  History,
  Pencil,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { FileVersion, SyncFile, SyncFolder } from '../shared/types';
import {
  formatBytes,
  formatDuration,
  formatRelativeTime,
  formatShortHash,
  getDocumentVisual,
} from '../lib/format';

interface FileInspectorDrawerProps {
  file: SyncFile | null;
  syncFolders: SyncFolder[];
  authToken: string;
  onClose: () => void;
  onToggleStorageMode: (file: SyncFile) => void;
  onDownloadFile: (file: SyncFile) => void;
  onSimulateConflict: (file: SyncFile) => void;
  onRestoreVersion: (file: SyncFile, versionId: string) => void;
  onUpdateFile: (fileId: string, patch: { name?: string; folderId?: string }) => Promise<{ ok: boolean; error?: string }>;
  onDeleteFile: (file: SyncFile) => void;
}

export function FileInspectorDrawer({
  file,
  syncFolders,
  authToken,
  onClose,
  onToggleStorageMode,
  onDownloadFile,
  onSimulateConflict,
  onRestoreVersion,
  onUpdateFile,
  onDeleteFile,
}: FileInspectorDrawerProps) {
  const [versions, setVersions] = useState<FileVersion[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [editError, setEditError] = useState('');

  useEffect(() => {
    setConfirmDelete(false);
    setIsRenaming(false);
    setEditError('');
    if (!file) {
      setVersions([]);
      return;
    }
    let cancelled = false;
    setLoadingVersions(true);
    fetch(`/api/files/${file.id}/versions`, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((res) => (res.ok ? res.json() : { versions: [] }))
      .then((data: { versions: FileVersion[] }) => {
        if (!cancelled) setVersions(data.versions || []);
      })
      .catch(() => {
        if (!cancelled) setVersions([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingVersions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file?.id, file?.version, authToken]);

  if (!file) return null;

  const isVideo = file.category === 'video';
  const isPlaceholder = file.storageMode === 'cloud_placeholder';
  const doc = getDocumentVisual(file.name);
  const inlineMediaUrl = `/api/files/${file.id}/download?inline=1&token=${encodeURIComponent(authToken)}`;

  return (
    <aside className="w-[310px] shrink-0 h-full bg-[#FBFBFD] border-l border-black/[0.08] flex flex-col overflow-hidden">
      {/* Header */}
      <div className="h-[46px] px-4 border-b border-black/[0.07] bg-[#FBFBFD]/90 flex items-center justify-between shrink-0">
        <span className="text-[12.5px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">文件简介</span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-[6px] text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.05] transition-colors cursor-pointer"
          aria-label="关闭简介面板"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Visual Preview / Native Video Playback */}
        <div className="rounded-[10px] overflow-hidden border border-black/[0.08] bg-[#161618] shadow-[0_2px_8px_rgba(0,0,0,0.06)]">
          {isVideo ? (
            file.hasPhysicalFile ? (
              <video
                src={inlineMediaUrl}
                poster={file.thumbnailUrl || undefined}
                controls
                className="w-full max-h-[152px] aspect-video bg-black"
              />
            ) : file.thumbnailUrl ? (
              <div className="relative aspect-video max-h-[152px] w-full">
                <img
                  src={file.thumbnailUrl}
                  alt={file.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 ring-1 ring-inset ring-black/10 pointer-events-none" />
                <div className="absolute bottom-1.5 right-1.5 px-1.5 py-[2px] rounded-[5px] bg-black/72 backdrop-blur-xs text-white text-[10px] font-mono tabular-nums">
                  {formatDuration(file.durationSec)}
                </div>
              </div>
            ) : (
              <div className="h-[136px] flex items-center justify-center text-white/70">
                <Film className="w-7 h-7" />
              </div>
            )
          ) : (
            <div className="h-[116px] bg-gradient-to-b from-[#FFFFFF] to-[#F7F7FA] flex flex-col items-center justify-center p-3">
              <div
                className="finder-doc-sheet w-[52px] h-[64px] rounded-[7px] flex flex-col items-center justify-center gap-1"
                style={{ color: doc.accentColor }}
              >
                <FileText className="w-4 h-4" />
                <span className="text-[9.5px] font-bold tracking-wider uppercase">{doc.ext}</span>
              </div>
              <span className="text-[11px] font-medium text-[#6E6E73] mt-2">{doc.label}</span>
            </div>
          )}
        </div>

        {/* File Title, Inline Rename & Path */}
        <div>
          {isRenaming ? (
            <div className="space-y-1.5">
              <input
                type="text"
                autoFocus
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key === 'Escape') {
                    setIsRenaming(false);
                    setEditError('');
                  } else if (e.key === 'Enter' && renameDraft.trim()) {
                    const res = await onUpdateFile(file.id, { name: renameDraft.trim() });
                    if (res.ok) {
                      setIsRenaming(false);
                      setEditError('');
                    } else {
                      setEditError(res.error || '重命名失败');
                    }
                  }
                }}
                className="w-full h-8 px-2.5 text-[12.5px] bg-white border border-[#007AFF] rounded-[7px] shadow-[0_0_0_2.5px_rgba(0,122,255,0.14)] focus:outline-none"
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsRenaming(false);
                    setEditError('');
                  }}
                  className="px-2 py-1 text-[11.5px] text-[#6E6E73] hover:text-[#1D1D1F] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!renameDraft.trim()) return;
                    const res = await onUpdateFile(file.id, { name: renameDraft.trim() });
                    if (res.ok) {
                      setIsRenaming(false);
                      setEditError('');
                    } else {
                      setEditError(res.error || '重命名失败');
                    }
                  }}
                  className="px-2.5 py-1 rounded-[6px] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] text-white text-[11.5px] font-medium cursor-pointer"
                >
                  保存
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#1D1D1F] break-all leading-snug">
                {file.name}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setRenameDraft(file.name);
                  setIsRenaming(true);
                  setEditError('');
                }}
                className="p-1 rounded-[6px] text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.05] shrink-0 cursor-pointer"
                title="重命名文件"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <p className="text-[11px] font-mono text-[#86868B] mt-1 break-all">
            {file.relPath}
          </p>
          {editError && <p className="text-[11.5px] text-[#DC2626] mt-1">{editError}</p>}
        </div>

        {/* Primary Actions */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onDownloadFile(file)}
            className="h-[32px] px-3 rounded-[7px] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] hover:from-[#0E7DF7] hover:to-[#006BE0] text-white text-[12px] font-medium flex items-center justify-center gap-1.5 shadow-[0_1px_2px_rgba(0,122,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.25)] transition-all cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>下载原文件</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleStorageMode(file)}
            className="h-[32px] px-3 rounded-[7px] border border-black/[0.11] bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] text-[12px] font-medium flex items-center justify-center gap-1.5 shadow-[0_0.5px_1px_rgba(0,0,0,0.04)] transition-colors cursor-pointer"
          >
            {isPlaceholder ? (
              <>
                <HardDrive className="w-3.5 h-3.5 text-[#007AFF]" />
                <span>拉取到本地</span>
              </>
            ) : (
              <>
                <Cloud className="w-3.5 h-3.5 text-[#007AFF]" />
                <span>释放本机空间</span>
              </>
            )}
          </button>
        </div>

        {/* Cross-Device Folder Placement / Move */}
        {syncFolders.length > 0 && (
          <div className="pt-3.5 border-t border-black/[0.07]">
            <label
              htmlFor="move-folder-select"
              className="flex items-center gap-1.5 text-[11px] font-semibold text-[#86868B] mb-1.5"
            >
              <FolderInput className="w-3.5 h-3.5" />
              <span>所在共享同步目录</span>
            </label>
            <select
              id="move-folder-select"
              value={file.folderId || ''}
              onChange={async (e) => {
                const nextId = e.target.value;
                if (!nextId || nextId === file.folderId) return;
                const res = await onUpdateFile(file.id, { folderId: nextId });
                if (!res.ok) setEditError(res.error || '移动目录失败');
                else setEditError('');
              }}
              className="w-full h-8 px-2.5 text-[12px] bg-white border border-black/[0.11] rounded-[7px] text-[#1D1D1F] focus:outline-none focus:border-[#007AFF] shadow-[0_0.5px_1px_rgba(0,0,0,0.04)] cursor-pointer"
            >
              {!file.folderId && <option value="">未归属目录 ({file.folder})</option>}
              {syncFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.deviceName} · {f.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Syncthing BEP v1 Block Index Specification */}
        <div className="pt-3.5 border-t border-black/[0.07]">
          <div className="text-[11px] font-semibold text-[#86868B] mb-2">
            Syncthing 分块索引信息
          </div>
          <div className="divide-y divide-black/[0.05] text-[12px]">
            <div className="py-1.5 flex justify-between gap-2">
              <span className="text-[#86868B]">存储策略</span>
              <span className="font-medium text-[#1D1D1F]">
                {isPlaceholder ? '仅主服占位' : '本地与主服镜像'}
              </span>
            </div>
            <div className="py-1.5 flex justify-between gap-2">
              <span className="text-[#86868B]">文件体积</span>
              <span className="font-mono tabular-nums text-[#1D1D1F]">
                {formatBytes(file.sizeBytes)}
              </span>
            </div>
            {isVideo && (
              <div className="py-1.5 flex justify-between gap-2">
                <span className="text-[#86868B]">视频时长</span>
                <span className="font-mono tabular-nums text-[#1D1D1F]">
                  {formatDuration(file.durationSec)}
                </span>
              </div>
            )}
            <div className="py-1.5 flex justify-between gap-2">
              <span className="text-[#86868B]">BEP 动态分块</span>
              <span className="font-mono tabular-nums text-[#1D1D1F]">
                {formatBytes(file.blockSize, 0)} × {file.blockCount} 块
              </span>
            </div>
            <div className="py-1.5 flex justify-between gap-2">
              <span className="text-[#86868B]">SHA-256 指纹</span>
              <span className="font-mono text-[#6E6E73]" title={file.fileHash}>
                {formatShortHash(file.fileHash)}
              </span>
            </div>
            <div className="py-1.5 flex justify-between gap-2">
              <span className="text-[#86868B]">最近同步电脑</span>
              <span className="text-[#1D1D1F] truncate">{file.originDeviceName}</span>
            </div>
            <div className="py-1.5 flex justify-between gap-2">
              <span className="text-[#86868B]">版本号 / 更新</span>
              <span className="font-mono tabular-nums text-[#1D1D1F]">
                v{file.version} · {formatRelativeTime(file.updatedAt)}
              </span>
            </div>
          </div>
        </div>

        {/* Version History & Conflict Testing */}
        <div className="pt-3.5 border-t border-black/[0.07]">
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-[11px] font-semibold text-[#86868B] flex items-center gap-1.5">
              <History className="w-3.5 h-3.5" />
              历史版本与冲突快照
            </span>
            {!file.isConflict && (
              <button
                type="button"
                onClick={() => onSimulateConflict(file)}
                className="text-[11px] text-[#007AFF] hover:underline flex items-center gap-1 cursor-pointer"
                title="生成一条遵循 Syncthing 命名规范的多端并发冲突副本用于验证冲突管理流程"
              >
                <GitBranch className="w-3 h-3" />
                <span>模拟冲突</span>
              </button>
            )}
          </div>

          {loadingVersions ? (
            <div className="space-y-2">
              <div className="h-12 rounded-lg bg-[#EFEFF2] animate-pulse" />
              <div className="h-12 rounded-lg bg-[#EFEFF2] animate-pulse" />
            </div>
          ) : versions.length === 0 ? (
            <p className="text-[12px] text-[#86868B]">暂无更多历史版本记录</p>
          ) : (
            <div className="space-y-2">
              {versions.map((v) => (
                <div
                  key={v.id}
                  className="p-2.5 rounded-[8px] bg-white border border-black/[0.08] text-[12px] shadow-[0_0.5px_1px_rgba(0,0,0,0.03)]"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-medium text-[#1D1D1F] tabular-nums">
                      v{v.version}
                      {v.isConflictCopy && (
                        <span className="ml-1.5 text-[#D97706] font-sans text-[11px]">
                          冲突副本
                        </span>
                      )}
                    </span>
                    <span className="text-[11px] text-[#86868B] tabular-nums">
                      {formatRelativeTime(v.createdAt)}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[#6E6E73] mt-1 leading-relaxed">{v.note}</p>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#86868B]">
                    <span className="font-mono tabular-nums">{formatBytes(v.sizeBytes, 1)}</span>
                    {v.version !== file.version && !v.isConflictCopy && (
                      <button
                        type="button"
                        onClick={() => onRestoreVersion(file, v.id)}
                        className="text-[#007AFF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        恢复此版本
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Delete Zone */}
        <div className="pt-3.5 border-t border-black/[0.07]">
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="w-full py-2 rounded-[7px] text-[12px] font-medium text-[#DC2626] hover:bg-[#FEE2E2]/60 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>从同步空间移出文件</span>
            </button>
          ) : (
            <div className="p-3 rounded-[9px] bg-[#FEF2F2] border border-[#FECACA] space-y-2.5">
              <div className="flex items-start gap-2 text-[12px] text-[#991B1B]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>确认从局域网主服务器及所有关联电脑删除此文件吗？</span>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-2.5 py-1 rounded-[6px] text-[12px] text-[#6E6E73] hover:bg-white cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteFile(file)}
                  className="px-2.5 py-1 rounded-[6px] text-[12px] font-medium bg-[#DC2626] text-white hover:bg-[#B91C1C] cursor-pointer"
                >
                  确认删除
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

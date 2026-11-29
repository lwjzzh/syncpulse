import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  Download,
  Eye,
  FileText,
  Film,
  FolderInput,
  HardDrive,
  History,
  Image as ImageIcon,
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
  getDocumentVisual,
} from '../lib/format';

interface FileInspectorDrawerProps {
  file: SyncFile | null;
  syncFolders: SyncFolder[];
  authToken: string;
  onClose: () => void;
  onPreviewFile: (file: SyncFile) => void;
  onToggleStorageMode: (file: SyncFile) => void;
  onDownloadFile: (file: SyncFile) => void;
  onRestoreVersion: (file: SyncFile, versionId: string) => void;
  onUpdateFile: (fileId: string, patch: { name?: string; folderId?: string }) => Promise<{ ok: boolean; error?: string }>;
  onDeleteFile: (file: SyncFile) => void;
}

export function FileInspectorDrawer({
  file,
  syncFolders,
  authToken,
  onClose,
  onPreviewFile,
  onToggleStorageMode,
  onDownloadFile,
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
  const [previewFailed, setPreviewFailed] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
    setIsRenaming(false);
    setEditError('');
    setPreviewFailed(false);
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
  const isImage = file.category === 'image';
  const isPlaceholder = file.storageMode === 'cloud_placeholder';
  const doc = getDocumentVisual(file.name);
  const inlineMediaUrl = `/api/files/${file.id}/download?inline=1&token=${encodeURIComponent(authToken)}`;
  const imageSrc = file.thumbnailUrl || (file.hasPhysicalFile ? inlineMediaUrl : '');

  return (
    <aside className="w-[300px] shrink-0 h-full bg-[#FBFBFD] border-l border-black/[0.08] flex flex-col overflow-hidden">
      {/* Header */}
      <div className="h-[46px] px-4 border-b border-black/[0.07] bg-[#FBFBFD]/90 flex items-center justify-between shrink-0">
        <span className="text-[12.5px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">文件属性</span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-[6px] text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.05] transition-colors cursor-pointer"
          aria-label="关闭属性面板"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Visual Preview */}
        <div
          onClick={() => onPreviewFile(file)}
          className="rounded-[10px] overflow-hidden border border-black/[0.08] bg-[#F2F2F5] shadow-[0_2px_8px_rgba(0,0,0,0.05)] cursor-pointer group relative"
        >
          {isImage ? (
            imageSrc && !previewFailed ? (
              <div className="aspect-[4/3] w-full bg-[#F2F2F5]">
                <img
                  src={imageSrc}
                  alt={file.name}
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewFailed(true)}
                  className="w-full h-full object-contain"
                />
              </div>
            ) : (
              <div className="h-[130px] flex items-center justify-center text-[#86868B]">
                <ImageIcon className="w-7 h-7" />
              </div>
            )
          ) : isVideo ? (
            file.thumbnailUrl && !previewFailed ? (
              <div className="relative aspect-video w-full bg-[#161618]">
                <img
                  src={file.thumbnailUrl}
                  alt={file.name}
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewFailed(true)}
                  className="w-full h-full object-cover"
                />
                <div className="absolute bottom-1.5 right-1.5 px-1.5 py-[2px] rounded-[5px] bg-black/72 text-white text-[10px] font-mono tabular-nums">
                  {formatDuration(file.durationSec)}
                </div>
              </div>
            ) : (
              <div className="h-[130px] bg-[#161618] flex items-center justify-center text-white/70">
                <Film className="w-7 h-7" />
              </div>
            )
          ) : (
            <div className="h-[116px] bg-gradient-to-b from-[#FFFFFF] to-[#F7F7FA] flex flex-col items-center justify-center p-3">
              <div
                className="finder-doc-sheet w-[50px] h-[62px] rounded-[7px] flex flex-col items-center justify-center gap-1"
                style={{ color: doc.accentColor }}
              >
                <FileText className="w-4 h-4" />
                <span className="text-[9.5px] font-bold tracking-wider uppercase">{doc.ext}</span>
              </div>
              <span className="text-[11px] font-medium text-[#6E6E73] mt-2">{doc.label}</span>
            </div>
          )}

          <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity px-2 py-0.5 rounded-md bg-black/65 text-white text-[11px] inline-flex items-center gap-1">
            <Eye className="w-3 h-3" />
            <span>大图预览</span>
          </div>
        </div>

        {/* File Title & Inline Rename */}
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
                className="w-full h-8 px-2.5 text-[12.5px] bg-white border border-[#007AFF] rounded-[7px] focus:outline-none"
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
                  className="px-2.5 py-1 rounded-[6px] bg-[#007AFF] text-white text-[11.5px] font-medium cursor-pointer"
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
                title="重命名"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {editError && <p className="text-[11.5px] text-[#DC2626] mt-1">{editError}</p>}
        </div>

        {/* Primary Actions */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onDownloadFile(file)}
            className="h-[32px] px-3 rounded-[7px] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] hover:from-[#0E7DF7] hover:to-[#006BE0] text-white text-[12px] font-medium flex items-center justify-center gap-1.5 shadow-[0_1px_2px_rgba(0,122,255,0.28)] transition-all cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>下载</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleStorageMode(file)}
            className="h-[32px] px-3 rounded-[7px] border border-black/[0.11] bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] text-[12px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            {isPlaceholder ? (
              <>
                <HardDrive className="w-3.5 h-3.5 text-[#007AFF]" />
                <span>下载本地</span>
              </>
            ) : (
              <>
                <Cloud className="w-3.5 h-3.5 text-[#007AFF]" />
                <span>释放空间</span>
              </>
            )}
          </button>
        </div>

        {/* Folder Placement */}
        {syncFolders.length > 0 && (
          <div className="pt-3.5 border-t border-black/[0.07]">
            <label
              htmlFor="move-folder-select"
              className="flex items-center gap-1.5 text-[11px] font-semibold text-[#86868B] mb-1.5"
            >
              <FolderInput className="w-3.5 h-3.5" />
              <span>所在同步目录</span>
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
              className="w-full h-8 px-2.5 text-[12px] bg-white border border-black/[0.11] rounded-[7px] text-[#1D1D1F] focus:outline-none focus:border-[#007AFF] cursor-pointer"
            >
              {!file.folderId && <option value="">{file.folder}</option>}
              {syncFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.deviceName} · {f.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Basic File Info */}
        <div className="pt-3.5 border-t border-black/[0.07]">
          <div className="text-[11px] font-semibold text-[#86868B] mb-2">基本信息</div>
          <div className="divide-y divide-black/[0.05] text-[12px]">
            <div className="py-1.5 flex justify-between gap-2">
              <span className="text-[#86868B]">大小</span>
              <span className="font-mono tabular-nums text-[#1D1D1F]">{formatBytes(file.sizeBytes)}</span>
            </div>
            <div className="py-1.5 flex justify-between gap-2">
              <span className="text-[#86868B]">存储状态</span>
              <span className="font-medium text-[#1D1D1F]">
                {isPlaceholder ? '仅主服占位' : '本地已同步'}
              </span>
            </div>
            {isVideo && file.durationSec !== null && (
              <div className="py-1.5 flex justify-between gap-2">
                <span className="text-[#86868B]">时长</span>
                <span className="font-mono tabular-nums text-[#1D1D1F]">
                  {formatDuration(file.durationSec)}
                </span>
              </div>
            )}
            <div className="py-1.5 flex justify-between gap-2">
              <span className="text-[#86868B]">来源电脑</span>
              <span className="text-[#1D1D1F] truncate">{file.originDeviceName}</span>
            </div>
            <div className="py-1.5 flex justify-between gap-2">
              <span className="text-[#86868B]">更新时间</span>
              <span className="tabular-nums text-[#1D1D1F]">{formatRelativeTime(file.updatedAt)}</span>
            </div>
          </div>
        </div>

        {/* Version History */}
        <div className="pt-3.5 border-t border-black/[0.07]">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#86868B] mb-2.5">
            <History className="w-3.5 h-3.5" />
            <span>历史版本</span>
          </div>

          {loadingVersions ? (
            <div className="h-12 rounded-lg bg-[#EFEFF2] animate-pulse" />
          ) : versions.length === 0 ? (
            <p className="text-[12px] text-[#86868B]">当前为最新版本</p>
          ) : (
            <div className="space-y-2">
              {versions.map((v) => (
                <div
                  key={v.id}
                  className="p-2.5 rounded-[8px] bg-white border border-black/[0.08] text-[12px]"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-medium text-[#1D1D1F] tabular-nums">
                      v{v.version}
                    </span>
                    <span className="text-[11px] text-[#86868B] tabular-nums">
                      {formatRelativeTime(v.createdAt)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-[#86868B]">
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
              <span>删除文件</span>
            </button>
          ) : (
            <div className="p-3 rounded-[9px] bg-[#FEF2F2] border border-[#FECACA] space-y-2.5">
              <div className="flex items-start gap-2 text-[12px] text-[#991B1B]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>确认删除此文件？会同步移除所有电脑上的副本。</span>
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

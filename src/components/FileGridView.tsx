import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Film,
  Folder,
  HardDrive,
  Play,
  Upload,
} from 'lucide-react';
import type { SyncFile, SyncFolder } from '../shared/types';
import { formatBytes, formatDuration, getDocumentVisual } from '../lib/format';

interface FileGridViewProps {
  files: SyncFile[];
  selectedFileId: string | null;
  selectedFolder: SyncFolder | null;
  onSelectFile: (file: SyncFile) => void;
  onToggleStorageMode: (file: SyncFile) => void;
  onUploadClick: () => void;
}

function VideoThumbnailCard({
  file,
  selected,
  onSelect,
  onToggleStorageMode,
}: {
  file: SyncFile;
  selected: boolean;
  onSelect: () => void;
  onToggleStorageMode: () => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const isPlaceholder = file.storageMode === 'cloud_placeholder';

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={`group flex flex-col rounded-[12px] p-1.5 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] ${
        selected
          ? 'bg-[#007AFF]/[0.09] ring-1 ring-[#007AFF]/35'
          : 'hover:bg-[#F5F5F7]/90'
      }`}
    >
      {/* 16:9 Extracted Video Frame Thumbnail */}
      <div
        className={`relative aspect-video w-full rounded-[8px] overflow-hidden bg-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.08)] transition-all duration-150 ${
          selected ? 'ring-2 ring-[#007AFF]' : 'ring-1 ring-inset ring-black/[0.08]'
        }`}
      >
        {file.thumbnailUrl && !imgFailed ? (
          <img
            src={file.thumbnailUrl}
            alt={file.name}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={`w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03] ${
              isPlaceholder ? 'opacity-85' : 'opacity-100'
            }`}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#2C2C2E] to-[#1C1C1E] text-white/75">
            <Film className="w-6 h-6 mb-1 opacity-80" />
            <span className="text-[10.5px] font-mono">视频帧</span>
          </div>
        )}

        {/* Measured bottom scrim for legibility + hover play affordance */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-black/5 to-transparent opacity-80 group-hover:opacity-100 transition-opacity duration-150" />

        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150">
          <div className="w-8 h-8 rounded-full bg-white/95 text-[#1D1D1F] flex items-center justify-center shadow-[0_4px_12px_rgba(0,0,0,0.22)]">
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
          </div>
        </div>

        {/* Quick hover toggle for Cold Placeholder / Local Mirror */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleStorageMode();
          }}
          title={isPlaceholder ? '下载到本地磁盘' : '释放本地空间（转为仅主服占位）'}
          className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity duration-150 px-2 py-0.5 rounded-[5px] bg-white/92 backdrop-blur-md text-[10.5px] font-medium text-[#1D1D1F] hover:bg-white shadow-xs cursor-pointer"
        >
          {isPlaceholder ? '拉取本地' : '释放空间'}
        </button>

        {/* Bottom-right duration stamp + bottom-left placeholder indicator */}
        <div className="absolute bottom-1.5 right-1.5 px-1.5 py-[1px] rounded-[4px] bg-black/68 backdrop-blur-xs text-white text-[10px] font-mono font-medium tabular-nums tracking-tight">
          {formatDuration(file.durationSec)}
        </div>

        {isPlaceholder && (
          <div
            className="absolute bottom-1.5 left-1.5 flex items-center gap-1 px-1.5 py-[1px] rounded-[4px] bg-black/68 backdrop-blur-xs text-white text-[10px]"
            title="冷视频按需占位：原片保存在局域网主服务器，本机仅保留缩略图"
          >
            <Cloud className="w-2.5 h-2.5 text-[#5AC8FA]" />
            <span>占位</span>
          </div>
        )}
      </div>

      {/* Below Thumbnail: Filename + Duration + Clean Unboxed Metadata */}
      <div className="pt-2 px-0.5">
        <div
          className={`text-[12.5px] font-medium leading-snug truncate ${
            selected ? 'text-[#007AFF]' : 'text-[#1D1D1F]'
          }`}
          title={file.name}
        >
          {file.name}
        </div>
        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#6E6E73] tabular-nums">
          <span className="font-mono font-medium text-[#1D1D1F]">
            {formatDuration(file.durationSec)}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{formatBytes(file.sizeBytes, 1)}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-0.5 truncate">
            {file.syncState === 'conflict' ? (
              <>
                <AlertTriangle className="w-3 h-3 text-[#D97706] shrink-0" />
                <span className="text-[#D97706]">冲突</span>
              </>
            ) : isPlaceholder ? (
              <>
                <Cloud className="w-3 h-3 text-[#007AFF] shrink-0" />
                <span>仅主服</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3 h-3 text-[#16A34A] shrink-0" />
                <span>已同步</span>
              </>
            )}
          </span>
        </div>
      </div>
    </div>
  );
}

function DocumentCard({
  file,
  selected,
  onSelect,
}: {
  file: SyncFile;
  selected: boolean;
  onSelect: () => void;
}) {
  const doc = getDocumentVisual(file.name);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={`group flex flex-col rounded-[12px] p-1.5 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] ${
        selected
          ? 'bg-[#007AFF]/[0.09] ring-1 ring-[#007AFF]/35'
          : 'hover:bg-[#F5F5F7]/90'
      }`}
    >
      {/* Authentic macOS Finder Folded-Corner Document Sheet */}
      <div
        className={`relative aspect-video w-full rounded-[8px] border flex items-center justify-center transition-all duration-150 ${
          selected
            ? 'border-[#007AFF] bg-white'
            : 'border-black/[0.07] bg-gradient-to-b from-[#FAFAFC] to-[#F4F4F7] group-hover:from-[#FFFFFF] group-hover:to-[#F7F7FA]'
        }`}
      >
        <div className="finder-doc-sheet w-[54px] h-[68px] rounded-[5px] flex flex-col justify-between p-2 transition-transform duration-150 group-hover:-translate-y-0.5">
          <div className="space-y-[4px] mt-1 pr-2">
            <div className="h-[3px] w-5 rounded-full bg-[#D1D1D6]" />
            <div className="h-[2.5px] w-8 rounded-full bg-[#E5E5EA]" />
            <div className="h-[2.5px] w-7 rounded-full bg-[#E5E5EA]" />
            <div className="h-[2.5px] w-6 rounded-full bg-[#EFEFF2]" />
          </div>
          <div
            className="text-[9px] font-mono font-semibold tracking-wider text-center py-[2px] rounded-[3px]"
            style={{ backgroundColor: doc.tintBg, color: doc.accentColor }}
          >
            {doc.ext}
          </div>
        </div>

        {file.isConflict && (
          <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 px-1.5 py-[1px] rounded-[4px] bg-[#FEF3C7] text-[#B45309] text-[10px] font-medium">
            <AlertTriangle className="w-2.5 h-2.5" />
            <span>冲突副本</span>
          </div>
        )}
      </div>

      {/* Below Icon: Filename + Clean Unboxed Metadata */}
      <div className="pt-2 px-0.5">
        <div
          className={`text-[12.5px] font-medium leading-snug truncate ${
            selected ? 'text-[#007AFF]' : 'text-[#1D1D1F]'
          }`}
          title={file.name}
        >
          {file.name}
        </div>
        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#6E6E73] tabular-nums">
          <span className="truncate">{doc.label}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono shrink-0">{formatBytes(file.sizeBytes, 1)}</span>
          <span aria-hidden="true">·</span>
          {file.syncState === 'conflict' ? (
            <span className="text-[#D97706] shrink-0">冲突</span>
          ) : (
            <span className="inline-flex items-center gap-0.5 shrink-0">
              <HardDrive className="w-3 h-3 text-[#16A34A]" />
              <span>v{file.version}</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export function FileGridView({
  files,
  selectedFileId,
  selectedFolder,
  onSelectFile,
  onToggleStorageMode,
  onUploadClick,
}: FileGridViewProps) {
  return (
    <div className="min-h-full flex flex-col">
      {/* Quiet macOS Folder Context Header when browsing a specific computer's shared folder */}
      {selectedFolder && (
        <div className="px-6 py-3 border-b border-black/[0.06] bg-[#FAFAFC]/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Folder className="w-4 h-4 text-[#007AFF] shrink-0" />
            <span className="text-[13px] font-semibold text-[#1D1D1F] whitespace-nowrap">
              {selectedFolder.deviceName} · {selectedFolder.name}
            </span>
            <span className="text-[11.5px] font-mono text-[#86868B] truncate">
              {selectedFolder.localPath}
            </span>
          </div>
          <div className="flex items-center gap-2 text-[12px] text-[#6E6E73] tabular-nums whitespace-nowrap">
            <span>{files.length} 个项目</span>
            <span aria-hidden="true">·</span>
            <span>{selectedFolder.syncMode === 'bidirectional' ? '局域网双向全量同步' : '冷视频按需省空间占位'}</span>
          </div>
        </div>
      )}

      {files.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-24 px-6 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#F5F5F7] border border-black/[0.07] flex items-center justify-center mb-4">
            <Upload className="w-5 h-5 text-[#86868B]" />
          </div>
          <p className="text-[15px] font-medium text-[#1D1D1F]">
            {selectedFolder ? `「${selectedFolder.name}」目录下暂无文件` : '当前视图暂无匹配文件'}
          </p>
          <p className="text-[12.5px] text-[#86868B] mt-1 max-w-sm">
            直接拖拽视频或办公文档到窗口内，即可启动局域网高速分块增量同步。
          </p>
          <button
            type="button"
            onClick={onUploadClick}
            className="mt-5 px-4 py-2 rounded-[8px] bg-[#007AFF] hover:bg-[#0066D6] text-white text-[13px] font-medium shadow-[0_1px_2px_rgba(0,122,255,0.28)] transition-colors cursor-pointer"
          >
            上传文件到当前目录
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(178px,1fr))] gap-x-3.5 gap-y-4 p-5">
          {files.map((file) =>
            file.category === 'video' ? (
              <VideoThumbnailCard
                key={file.id}
                file={file}
                selected={selectedFileId === file.id}
                onSelect={() => onSelectFile(file)}
                onToggleStorageMode={() => onToggleStorageMode(file)}
              />
            ) : (
              <DocumentCard
                key={file.id}
                file={file}
                selected={selectedFileId === file.id}
                onSelect={() => onSelectFile(file)}
              />
            )
          )}
        </div>
      )}
    </div>
  );
}

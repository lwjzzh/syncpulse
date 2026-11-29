import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  Film,
  Folder,
  Image as ImageIcon,
  MoreHorizontal,
  Play,
  Upload,
} from 'lucide-react';
import type { SyncFile, SyncFolder } from '../shared/types';
import { formatBytes, formatDuration, getDocumentVisual } from '../lib/format';

interface FileGridViewProps {
  files: SyncFile[];
  selectedFileId: string | null;
  selectedFolder: SyncFolder | null;
  authToken: string;
  onSelectFile: (file: SyncFile) => void;
  onClearSelection: () => void;
  onPreviewFile: (file: SyncFile) => void;
  onContextMenuFile: (e: React.MouseEvent, file: SyncFile) => void;
  onContextMenuEmpty: (e: React.MouseEvent) => void;
  onUploadClick: () => void;
}

function ImageThumbnailCard({
  file,
  selected,
  authToken,
  onSelect,
  onPreview,
  onContextMenu,
}: {
  file: SyncFile;
  selected: boolean;
  authToken: string;
  onSelect: () => void;
  onPreview: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const isPlaceholder = file.storageMode === 'cloud_placeholder';
  const imgSrc =
    file.thumbnailUrl ||
    (file.hasPhysicalFile
      ? `/api/files/${file.id}/download?inline=1&token=${encodeURIComponent(authToken)}`
      : '');

  useEffect(() => {
    setImgFailed(false);
  }, [imgSrc]);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onPreview();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect();
        onContextMenu(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onPreview();
        } else if (e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={`group flex flex-col rounded-[12px] p-1.5 transition-all duration-150 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] ${
        selected
          ? 'bg-[#007AFF]/[0.09] ring-1 ring-[#007AFF]/35'
          : 'hover:bg-[#F5F5F7]/90'
      }`}
    >
      <div
        className={`relative aspect-[4/3] w-full rounded-[8px] overflow-hidden bg-[#F2F2F5] shadow-[0_1px_3px_rgba(0,0,0,0.06)] transition-all duration-150 ${
          selected ? 'ring-2 ring-[#007AFF]' : 'ring-1 ring-inset ring-black/[0.07]'
        }`}
      >
        {imgSrc && !imgFailed ? (
          <img
            src={imgSrc}
            alt={file.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={`w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03] ${
              isPlaceholder ? 'opacity-85' : 'opacity-100'
            }`}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-[#F5F5F7] text-[#86868B]">
            <ImageIcon className="w-6 h-6 mb-1 opacity-70" />
            <span className="text-[10.5px]">图片</span>
          </div>
        )}

        {/* Quick context menu trigger button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
            onContextMenu(e);
          }}
          title="更多操作（右键同样可打开）"
          className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity duration-150 w-6 h-6 rounded-[6px] bg-white/92 backdrop-blur-md text-[#1D1D1F] hover:bg-white shadow-xs flex items-center justify-center cursor-pointer"
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
        </button>

        {isPlaceholder && (
          <div
            className="absolute bottom-1.5 left-1.5 flex items-center gap-1 px-1.5 py-[1px] rounded-[4px] bg-black/65 backdrop-blur-xs text-white text-[10px]"
            title="仅主服占位，不占本机空间"
          >
            <Cloud className="w-2.5 h-2.5 text-[#5AC8FA]" />
            <span>占位</span>
          </div>
        )}
      </div>

      <div className="pt-2 px-0.5">
        <div
          className={`text-[12.5px] font-medium leading-snug truncate ${
            selected ? 'text-[#007AFF]' : 'text-[#1D1D1F]'
          }`}
          title={file.name}
        >
          {file.name}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#86868B] tabular-nums">
          <span className="font-mono">{formatBytes(file.sizeBytes, 1)}</span>
          {isPlaceholder && <span>· 仅主服</span>}
        </div>
      </div>
    </div>
  );
}

function VideoThumbnailCard({
  file,
  selected,
  onSelect,
  onPreview,
  onContextMenu,
}: {
  file: SyncFile;
  selected: boolean;
  onSelect: () => void;
  onPreview: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const isPlaceholder = file.storageMode === 'cloud_placeholder';

  useEffect(() => {
    setImgFailed(false);
  }, [file.thumbnailUrl]);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onPreview();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect();
        onContextMenu(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onPreview();
        } else if (e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={`group flex flex-col rounded-[12px] p-1.5 transition-all duration-150 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] ${
        selected
          ? 'bg-[#007AFF]/[0.09] ring-1 ring-[#007AFF]/35'
          : 'hover:bg-[#F5F5F7]/90'
      }`}
    >
      <div
        className={`relative aspect-[4/3] w-full rounded-[8px] overflow-hidden bg-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.08)] transition-all duration-150 ${
          selected ? 'ring-2 ring-[#007AFF]' : 'ring-1 ring-inset ring-black/[0.08]'
        }`}
      >
        {file.thumbnailUrl && !imgFailed ? (
          <img
            src={file.thumbnailUrl}
            alt={file.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={`w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03] ${
              isPlaceholder ? 'opacity-85' : 'opacity-100'
            }`}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#2C2C2E] to-[#1C1C1E] text-white/75">
            <Film className="w-6 h-6 mb-1 opacity-80" />
            <span className="text-[10.5px]">视频</span>
          </div>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent opacity-80 group-hover:opacity-100 transition-opacity duration-150" />

        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150 pointer-events-none">
          <div className="w-8 h-8 rounded-full bg-white/95 text-[#1D1D1F] flex items-center justify-center shadow-[0_4px_12px_rgba(0,0,0,0.22)]">
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
            onContextMenu(e);
          }}
          title="更多操作（右键同样可打开）"
          className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity duration-150 w-6 h-6 rounded-[6px] bg-white/92 backdrop-blur-md text-[#1D1D1F] hover:bg-white shadow-xs flex items-center justify-center cursor-pointer"
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
        </button>

        <div className="absolute bottom-1.5 right-1.5 px-1.5 py-[1px] rounded-[4px] bg-black/68 backdrop-blur-xs text-white text-[10px] font-mono font-medium tabular-nums">
          {formatDuration(file.durationSec)}
        </div>

        {isPlaceholder && (
          <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 px-1.5 py-[1px] rounded-[4px] bg-black/68 backdrop-blur-xs text-white text-[10px]">
            <Cloud className="w-2.5 h-2.5 text-[#5AC8FA]" />
            <span>占位</span>
          </div>
        )}
      </div>

      <div className="pt-2 px-0.5">
        <div
          className={`text-[12.5px] font-medium leading-snug truncate ${
            selected ? 'text-[#007AFF]' : 'text-[#1D1D1F]'
          }`}
          title={file.name}
        >
          {file.name}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#86868B] tabular-nums">
          <span className="font-mono text-[#1D1D1F]">{formatDuration(file.durationSec)}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{formatBytes(file.sizeBytes, 1)}</span>
        </div>
      </div>
    </div>
  );
}

function DocumentCard({
  file,
  selected,
  onSelect,
  onPreview,
  onContextMenu,
}: {
  file: SyncFile;
  selected: boolean;
  onSelect: () => void;
  onPreview: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
}) {
  const doc = getDocumentVisual(file.name);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onPreview();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect();
        onContextMenu(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onPreview();
        } else if (e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={`group flex flex-col rounded-[12px] p-1.5 transition-all duration-150 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] ${
        selected
          ? 'bg-[#007AFF]/[0.09] ring-1 ring-[#007AFF]/35'
          : 'hover:bg-[#F5F5F7]/90'
      }`}
    >
      <div
        className={`relative aspect-[4/3] w-full rounded-[8px] border flex items-center justify-center transition-all duration-150 ${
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

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
            onContextMenu(e);
          }}
          title="更多操作（右键同样可打开）"
          className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity duration-150 w-6 h-6 rounded-[6px] bg-white/95 text-[#1D1D1F] hover:bg-white shadow-xs border border-black/[0.06] flex items-center justify-center cursor-pointer"
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
        </button>

        {file.isConflict && (
          <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 px-1.5 py-[1px] rounded-[4px] bg-[#FEF3C7] text-[#B45309] text-[10px] font-medium">
            <AlertTriangle className="w-2.5 h-2.5" />
            <span>冲突</span>
          </div>
        )}
      </div>

      <div className="pt-2 px-0.5">
        <div
          className={`text-[12.5px] font-medium leading-snug truncate ${
            selected ? 'text-[#007AFF]' : 'text-[#1D1D1F]'
          }`}
          title={file.name}
        >
          {file.name}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#86868B] tabular-nums">
          <span className="font-mono">{formatBytes(file.sizeBytes, 1)}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{doc.label}</span>
        </div>
      </div>
    </div>
  );
}

export function FileGridView({
  files,
  selectedFileId,
  selectedFolder,
  authToken,
  onSelectFile,
  onClearSelection,
  onPreviewFile,
  onContextMenuFile,
  onContextMenuEmpty,
  onUploadClick,
}: FileGridViewProps) {
  return (
    <div
      className="min-h-full flex flex-col"
      onClick={onClearSelection}
      onContextMenu={(e) => {
        e.preventDefault();
        onContextMenuEmpty(e);
      }}
    >
      {selectedFolder && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="px-6 py-2.5 border-b border-black/[0.06] bg-[#FAFAFC]/80 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Folder className="w-4 h-4 text-[#007AFF] shrink-0" />
            <span className="text-[12.5px] font-medium text-[#1D1D1F] whitespace-nowrap">
              {selectedFolder.deviceName} · {selectedFolder.name}
            </span>
            <span className="text-[11.5px] font-mono text-[#86868B] truncate">
              {selectedFolder.localPath}
            </span>
          </div>
          <span className="text-[11.5px] text-[#86868B] tabular-nums whitespace-nowrap">
            {files.length} 个文件 · {selectedFolder.syncMode === 'bidirectional' ? '双向同步' : '按需占位'}
          </span>
        </div>
      )}

      {files.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-24 px-6 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#F5F5F7] border border-black/[0.07] flex items-center justify-center mb-4">
            <Upload className="w-5 h-5 text-[#86868B]" />
          </div>
          <p className="text-[15px] font-medium text-[#1D1D1F]">
            {selectedFolder ? `「${selectedFolder.name}」还是空的` : '同步空间还是空的'}
          </p>
          <p className="text-[12.5px] text-[#86868B] mt-1 max-w-sm">
            直接把图片、视频或文档拖进窗口，或点击下方按钮上传，局域网内其他电脑会自动同步。
          </p>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onUploadClick();
            }}
            className="mt-5 px-4 py-2 rounded-[8px] bg-[#007AFF] hover:bg-[#0066D6] text-white text-[13px] font-medium shadow-[0_1px_2px_rgba(0,122,255,0.28)] transition-colors cursor-pointer"
          >
            上传文件
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-x-3 gap-y-4 p-5">
          {files.map((file) =>
            file.category === 'image' ? (
              <ImageThumbnailCard
                key={file.id}
                file={file}
                selected={selectedFileId === file.id}
                authToken={authToken}
                onSelect={() => onSelectFile(file)}
                onPreview={() => onPreviewFile(file)}
                onContextMenu={(e) => onContextMenuFile(e, file)}
              />
            ) : file.category === 'video' ? (
              <VideoThumbnailCard
                key={file.id}
                file={file}
                selected={selectedFileId === file.id}
                onSelect={() => onSelectFile(file)}
                onPreview={() => onPreviewFile(file)}
                onContextMenu={(e) => onContextMenuFile(e, file)}
              />
            ) : (
              <DocumentCard
                key={file.id}
                file={file}
                selected={selectedFileId === file.id}
                onSelect={() => onSelectFile(file)}
                onPreview={() => onPreviewFile(file)}
                onContextMenu={(e) => onContextMenuFile(e, file)}
              />
            )
          )}
        </div>
      )}
    </div>
  );
}

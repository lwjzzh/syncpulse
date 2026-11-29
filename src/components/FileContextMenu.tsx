import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  Cloud,
  Download,
  Eye,
  Folder,
  FolderInput,
  FolderUp,
  HardDrive,
  Info,
  LayoutGrid,
  List,
  Pencil,
  Play,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { SyncFile, SyncFolder } from '../shared/types';
import type { ViewMode } from './TopToolbar';

export interface ContextMenuState {
  x: number;
  y: number;
  file: SyncFile | null; // null = right-clicked empty space
}

interface FileContextMenuProps {
  menu: ContextMenuState | null;
  syncFolders: SyncFolder[];
  viewMode: ViewMode;
  onClose: () => void;
  onPreview: (file: SyncFile) => void;
  onDownload: (file: SyncFile) => void;
  onRename: (file: SyncFile) => void;
  onMoveToFolder: (file: SyncFile, folderId: string) => void;
  onToggleStorageMode: (file: SyncFile) => void;
  onOpenDetails: (file: SyncFile) => void;
  onDelete: (file: SyncFile) => void;
  onUploadFile: () => void;
  onUploadFolder: () => void;
  onChangeViewMode: (mode: ViewMode) => void;
  onRefresh: () => void;
}

export function FileContextMenu({
  menu,
  syncFolders,
  viewMode,
  onClose,
  onPreview,
  onDownload,
  onRename,
  onMoveToFolder,
  onToggleStorageMode,
  onOpenDetails,
  onDelete,
  onUploadFile,
  onUploadFolder,
  onChangeViewMode,
  onRefresh,
}: FileContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const [showMoveSubmenu, setShowMoveSubmenu] = useState(false);

  useEffect(() => {
    setShowMoveSubmenu(false);
  }, [menu]);

  useLayoutEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    const width = el?.offsetWidth || 212;
    const height = el?.offsetHeight || 280;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(8, Math.min(menu.x, vw - width - 10));
    const top = Math.max(8, Math.min(menu.y, vh - height - 10));
    setPos({ left, top });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleScroll = () => onClose();

    window.addEventListener('mousedown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleScroll);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleScroll);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const itemClass =
    'w-full px-3 py-[7px] text-left text-[12.5px] text-[#1D1D1F] hover:bg-[#007AFF] hover:text-white rounded-[6px] flex items-center justify-between gap-3 transition-colors duration-75 cursor-pointer group/item';

  // Empty canvas right-click menu
  if (!menu.file) {
    return (
      <div
        ref={menuRef}
        role="menu"
        style={{ left: pos.left, top: pos.top }}
        onContextMenu={(e) => e.preventDefault()}
        className="fixed z-50 w-[200px] p-1.5 rounded-[11px] bg-white/95 backdrop-blur-xl border border-black/[0.1] shadow-[0_12px_32px_rgba(0,0,0,0.14),0_2px_6px_rgba(0,0,0,0.06)] select-none"
      >
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onUploadFile();
          }}
          className={itemClass}
        >
          <span className="flex items-center gap-2.5">
            <Upload className="w-3.5 h-3.5 text-[#007AFF] group-hover/item:text-white" />
            <span>上传文件</span>
          </span>
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onUploadFolder();
          }}
          className={itemClass}
        >
          <span className="flex items-center gap-2.5">
            <FolderUp className="w-3.5 h-3.5 text-[#6E6E73] group-hover/item:text-white" />
            <span>上传文件夹</span>
          </span>
        </button>

        <div className="my-1 border-t border-black/[0.07]" />

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onChangeViewMode(viewMode === 'grid' ? 'list' : 'grid');
          }}
          className={itemClass}
        >
          <span className="flex items-center gap-2.5">
            {viewMode === 'grid' ? (
              <List className="w-3.5 h-3.5 text-[#6E6E73] group-hover/item:text-white" />
            ) : (
              <LayoutGrid className="w-3.5 h-3.5 text-[#6E6E73] group-hover/item:text-white" />
            )}
            <span>{viewMode === 'grid' ? '切换为列表视图' : '切换为缩略图视图'}</span>
          </span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onRefresh();
          }}
          className={itemClass}
        >
          <span className="flex items-center gap-2.5">
            <RefreshCw className="w-3.5 h-3.5 text-[#6E6E73] group-hover/item:text-white" />
            <span>刷新列表</span>
          </span>
        </button>
      </div>
    );
  }

  const file = menu.file;
  const isVideo = file.category === 'video';
  const isPlaceholder = file.storageMode === 'cloud_placeholder';
  const submenuOpenLeft = pos.left + 420 > window.innerWidth;

  return (
    <div
      ref={menuRef}
      role="menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 w-[216px] p-1.5 rounded-[11px] bg-white/95 backdrop-blur-xl border border-black/[0.1] shadow-[0_12px_32px_rgba(0,0,0,0.14),0_2px_6px_rgba(0,0,0,0.06)] select-none"
    >
      {/* Preview / Play */}
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onPreview(file);
        }}
        className={itemClass}
      >
        <span className="flex items-center gap-2.5 font-medium">
          {isVideo ? (
            <Play className="w-3.5 h-3.5 text-[#007AFF] group-hover/item:text-white" />
          ) : (
            <Eye className="w-3.5 h-3.5 text-[#007AFF] group-hover/item:text-white" />
          )}
          <span>{isVideo ? '播放视频' : '预览'}</span>
        </span>
        <span className="text-[11px] text-[#86868B] group-hover/item:text-white/80">双击</span>
      </button>

      {/* Download */}
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onDownload(file);
        }}
        className={itemClass}
      >
        <span className="flex items-center gap-2.5">
          <Download className="w-3.5 h-3.5 text-[#6E6E73] group-hover/item:text-white" />
          <span>下载到本地</span>
        </span>
      </button>

      <div className="my-1 border-t border-black/[0.07]" />

      {/* Rename */}
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onRename(file);
        }}
        className={itemClass}
      >
        <span className="flex items-center gap-2.5">
          <Pencil className="w-3.5 h-3.5 text-[#6E6E73] group-hover/item:text-white" />
          <span>重命名</span>
        </span>
      </button>

      {/* Move to folder submenu */}
      {syncFolders.length > 0 && (
        <div
          className="relative"
          onMouseEnter={() => setShowMoveSubmenu(true)}
          onMouseLeave={() => setShowMoveSubmenu(false)}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => setShowMoveSubmenu((v) => !v)}
            className={itemClass}
          >
            <span className="flex items-center gap-2.5">
              <FolderInput className="w-3.5 h-3.5 text-[#6E6E73] group-hover/item:text-white" />
              <span>移动到目录</span>
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-[#86868B] group-hover/item:text-white" />
          </button>

          {showMoveSubmenu && (
            <div
              className={`absolute top-0 ${
                submenuOpenLeft ? 'right-full mr-1.5' : 'left-full ml-1.5'
              } w-[204px] max-h-[240px] overflow-y-auto p-1.5 rounded-[11px] bg-white/95 backdrop-blur-xl border border-black/[0.1] shadow-[0_12px_32px_rgba(0,0,0,0.14)]`}
            >
              {syncFolders.map((folder) => {
                const isCurrent = file.folderId === folder.id;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    disabled={isCurrent}
                    onClick={() => {
                      onClose();
                      onMoveToFolder(file, folder.id);
                    }}
                    className={`w-full px-2.5 py-[6.5px] text-left text-[12px] rounded-[6px] flex items-center gap-2 transition-colors ${
                      isCurrent
                        ? 'text-[#86868B] cursor-default'
                        : 'text-[#1D1D1F] hover:bg-[#007AFF] hover:text-white cursor-pointer group/sub'
                    }`}
                  >
                    <Folder
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isCurrent ? 'text-[#AEAEB2]' : 'text-[#007AFF] group-hover/sub:text-white'
                      }`}
                    />
                    <span className="truncate flex-1">
                      {folder.deviceName} · {folder.name}
                    </span>
                    {isCurrent && <span className="text-[10.5px] shrink-0">当前</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Storage Space Toggle */}
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onToggleStorageMode(file);
        }}
        className={itemClass}
      >
        <span className="flex items-center gap-2.5">
          {isPlaceholder ? (
            <HardDrive className="w-3.5 h-3.5 text-[#6E6E73] group-hover/item:text-white" />
          ) : (
            <Cloud className="w-3.5 h-3.5 text-[#6E6E73] group-hover/item:text-white" />
          )}
          <span>{isPlaceholder ? '下载到本地保存' : '仅主服占位（省空间）'}</span>
        </span>
      </button>

      {/* Details & History */}
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onOpenDetails(file);
        }}
        className={itemClass}
      >
        <span className="flex items-center gap-2.5">
          <Info className="w-3.5 h-3.5 text-[#6E6E73] group-hover/item:text-white" />
          <span>属性与历史版本</span>
        </span>
      </button>

      <div className="my-1 border-t border-black/[0.07]" />

      {/* Delete */}
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onDelete(file);
        }}
        className="w-full px-3 py-[7px] text-left text-[12.5px] text-[#DC2626] hover:bg-[#DC2626] hover:text-white rounded-[6px] flex items-center gap-2.5 transition-colors duration-75 cursor-pointer group/del"
      >
        <Trash2 className="w-3.5 h-3.5 text-[#DC2626] group-hover/del:text-white" />
        <span>删除</span>
      </button>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Cloud,
  Download,
  Eye,
  FileText,
  Film,
  Folder,
  Image as ImageIcon,
  MoreHorizontal,
  Upload,
} from 'lucide-react';
import type { SyncFile, SyncFolder } from '../shared/types';
import {
  formatBytes,
  formatDuration,
  formatRelativeTime,
  getDocumentVisual,
} from '../lib/format';

type SortField = 'name' | 'sizeBytes' | 'updatedAt';

interface FileListViewProps {
  files: SyncFile[];
  selectedFileId: string | null;
  selectedFolder: SyncFolder | null;
  authToken: string;
  onSelectFile: (file: SyncFile) => void;
  onClearSelection: () => void;
  onPreviewFile: (file: SyncFile) => void;
  onDownloadFile: (file: SyncFile) => void;
  onContextMenuFile: (e: React.MouseEvent, file: SyncFile) => void;
  onContextMenuEmpty: (e: React.MouseEvent) => void;
  onUploadClick: () => void;
}

function ListThumbnail({
  src,
  alt,
  kind,
}: {
  src: string;
  alt: string;
  kind: 'image' | 'video';
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (kind === 'image') {
    return (
      <div className="w-9 h-9 rounded-[6px] bg-[#F2F2F5] overflow-hidden ring-1 ring-inset ring-black/[0.08] shrink-0 flex items-center justify-center">
        {src && !failed ? (
          <img
            src={src}
            alt={alt}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <ImageIcon className="w-4 h-4 text-[#86868B]" />
        )}
      </div>
    );
  }

  return (
    <div className="w-11 h-7 rounded-[5px] bg-[#1D1D1F] overflow-hidden ring-1 ring-inset ring-black/[0.1] shrink-0 flex items-center justify-center">
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <Film className="w-3.5 h-3.5 text-white/70" />
      )}
    </div>
  );
}

export function FileListView({
  files,
  selectedFileId,
  selectedFolder,
  authToken,
  onSelectFile,
  onClearSelection,
  onPreviewFile,
  onDownloadFile,
  onContextMenuFile,
  onContextMenuEmpty,
  onUploadClick,
}: FileListViewProps) {
  const [sortField, setSortField] = useState<SortField>('updatedAt');
  const [sortAsc, setSortAsc] = useState(false);

  const sortedFiles = useMemo(() => {
    const copy = [...files];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortField === 'name') cmp = a.name.localeCompare(b.name, 'zh-CN');
      else if (sortField === 'sizeBytes') cmp = a.sizeBytes - b.sizeBytes;
      else cmp = new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
      return sortAsc ? cmp : -cmp;
    });
    return copy;
  }, [files, sortField, sortAsc]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(field === 'name');
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return null;
    return sortAsc ? (
      <ArrowUp className="w-3 h-3 inline ml-1 text-[#007AFF]" />
    ) : (
      <ArrowDown className="w-3 h-3 inline ml-1 text-[#007AFF]" />
    );
  };

  return (
    <div
      className="w-full min-h-full flex flex-col"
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
            直接拖入图片、视频或文档，或点击下方按钮上传。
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
        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse text-left select-none">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-black/[0.08] text-[11.5px] font-medium text-[#86868B] bg-[#FBFBFD]/95 backdrop-blur-md">
                <th className="py-2.5 pl-6 pr-3">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSort('name');
                    }}
                    className="hover:text-[#1D1D1F] cursor-pointer whitespace-nowrap"
                  >
                    文件名{renderSortIcon('name')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSort('sizeBytes');
                    }}
                    className="hover:text-[#1D1D1F] cursor-pointer whitespace-nowrap"
                  >
                    大小{renderSortIcon('sizeBytes')}
                  </button>
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap">状态</th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSort('updatedAt');
                    }}
                    className="hover:text-[#1D1D1F] cursor-pointer whitespace-nowrap"
                  >
                    修改时间{renderSortIcon('updatedAt')}
                  </button>
                </th>
                <th className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap w-[112px]">操作</th>
              </tr>
            </thead>
            <tbody className="text-[13px]">
              {sortedFiles.map((file) => {
                const selected = selectedFileId === file.id;
                const isVideo = file.category === 'video';
                const isImage = file.category === 'image';
                const isPlaceholder = file.storageMode === 'cloud_placeholder';
                const doc = getDocumentVisual(file.name);
                const imgSrc =
                  file.thumbnailUrl ||
                  (file.hasPhysicalFile
                    ? `/api/files/${file.id}/download?inline=1&token=${encodeURIComponent(authToken)}`
                    : '');

                return (
                  <tr
                    key={file.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectFile(file);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onPreviewFile(file);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onSelectFile(file);
                      onContextMenuFile(e, file);
                    }}
                    className={`group h-[48px] border-b border-black/[0.04] transition-colors duration-100 cursor-pointer ${
                      selected
                        ? 'bg-[#007AFF]/[0.09]'
                        : 'hover:bg-[#F5F5F7]/85'
                    }`}
                  >
                    <td className="py-1.5 pl-6 pr-3 max-w-[420px]">
                      <div className="flex items-center gap-3 min-w-0">
                        {isImage ? (
                          <ListThumbnail src={imgSrc} alt={file.name} kind="image" />
                        ) : isVideo ? (
                          <ListThumbnail src={file.thumbnailUrl || ''} alt={file.name} kind="video" />
                        ) : (
                          <div
                            className="w-8 h-8 rounded-[6px] flex items-center justify-center shrink-0"
                            style={{ backgroundColor: doc.tintBg, color: doc.accentColor }}
                          >
                            <FileText className="w-4 h-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div
                            className={`font-medium truncate ${
                              selected ? 'text-[#007AFF]' : 'text-[#1D1D1F]'
                            }`}
                            title={file.name}
                          >
                            {file.name}
                          </div>
                          <div className="text-[11px] text-[#86868B] truncate flex items-center gap-1.5">
                            <span>{file.folder}</span>
                            {isVideo && file.durationSec !== null && (
                              <span className="font-mono">· {formatDuration(file.durationSec)}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-1.5 px-3 text-right whitespace-nowrap font-mono tabular-nums text-[12.5px] text-[#1D1D1F]">
                      {formatBytes(file.sizeBytes, 1)}
                    </td>

                    <td className="py-1.5 px-3 whitespace-nowrap text-[12px]">
                      {file.syncState === 'conflict' ? (
                        <span className="inline-flex items-center gap-1 text-[#D97706]">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>冲突</span>
                        </span>
                      ) : isPlaceholder ? (
                        <span className="inline-flex items-center gap-1 text-[#007AFF]">
                          <Cloud className="w-3.5 h-3.5" />
                          <span>仅主服</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#16A34A]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>已同步</span>
                        </span>
                      )}
                    </td>

                    <td className="py-1.5 px-3 text-right whitespace-nowrap text-[12px] text-[#86868B] tabular-nums">
                      {formatRelativeTime(file.updatedAt)}
                    </td>

                    <td className="py-1.5 pl-3 pr-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPreviewFile(file);
                          }}
                          className="p-1.5 rounded-md text-[#6E6E73] hover:text-[#007AFF] hover:bg-black/[0.05] transition-colors cursor-pointer"
                          title="预览"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDownloadFile(file);
                          }}
                          className="p-1.5 rounded-md text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/[0.05] transition-colors cursor-pointer"
                          title="下载"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectFile(file);
                            onContextMenuFile(e, file);
                          }}
                          className="p-1.5 rounded-md text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/[0.05] transition-colors cursor-pointer"
                          title="更多操作"
                        >
                          <MoreHorizontal className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

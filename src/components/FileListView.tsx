import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Cloud,
  Download,
  FileText,
  Film,
  Folder,
  HardDrive,
  Upload,
} from 'lucide-react';
import type { SyncFile, SyncFolder } from '../shared/types';
import {
  formatBytes,
  formatDuration,
  formatRelativeTime,
  getDocumentVisual,
} from '../lib/format';

type SortField = 'name' | 'sizeBytes' | 'updatedAt' | 'category';

interface FileListViewProps {
  files: SyncFile[];
  selectedFileId: string | null;
  selectedFolder: SyncFolder | null;
  onSelectFile: (file: SyncFile) => void;
  onToggleStorageMode: (file: SyncFile) => void;
  onDownloadFile: (file: SyncFile) => void;
  onUploadClick: () => void;
}

export function FileListView({
  files,
  selectedFileId,
  selectedFolder,
  onSelectFile,
  onToggleStorageMode,
  onDownloadFile,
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
      else if (sortField === 'category') cmp = a.category.localeCompare(b.category);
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
    <div className="w-full min-h-full flex flex-col">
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
          <span className="text-[12px] text-[#6E6E73] tabular-nums whitespace-nowrap">
            {files.length} 个项目 · {selectedFolder.syncMode === 'bidirectional' ? '局域网双向全量同步' : '冷视频按需占位'}
          </span>
        </div>
      )}

      {files.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-24 px-6 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#F5F5F7] border border-black/[0.07] flex items-center justify-center mb-4">
            <Upload className="w-5 h-5 text-[#86868B]" />
          </div>
          <p className="text-[14.5px] font-medium text-[#1D1D1F]">当前目录或筛选条件下暂无文件</p>
          <button
            type="button"
            onClick={onUploadClick}
            className="mt-4 px-4 py-2 rounded-[8px] bg-[#007AFF] hover:bg-[#0066D6] text-white text-[12.5px] font-medium shadow-[0_1px_2px_rgba(0,122,255,0.28)] transition-colors cursor-pointer"
          >
            上传文件到此目录
          </button>
        </div>
      ) : (
        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-black/[0.08] text-[11.5px] font-medium text-[#86868B] bg-[#FBFBFD]/95 backdrop-blur-md">
                <th className="py-2 pl-6 pr-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('name')}
                    className="hover:text-[#1D1D1F] cursor-pointer whitespace-nowrap"
                  >
                    名称{renderSortIcon('name')}
                  </button>
                </th>
                <th className="py-2 px-3 whitespace-nowrap">同步与占位状态</th>
                <th className="py-2 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('sizeBytes')}
                    className="hover:text-[#1D1D1F] cursor-pointer whitespace-nowrap"
                  >
                    大小 / 分块{renderSortIcon('sizeBytes')}
                  </button>
                </th>
                <th className="py-2 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('category')}
                    className="hover:text-[#1D1D1F] cursor-pointer whitespace-nowrap"
                  >
                    时长 / 类型{renderSortIcon('category')}
                  </button>
                </th>
                <th className="py-2 px-3 whitespace-nowrap">来源电脑</th>
                <th className="py-2 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('updatedAt')}
                    className="hover:text-[#1D1D1F] cursor-pointer whitespace-nowrap"
                  >
                    修改时间{renderSortIcon('updatedAt')}
                  </button>
                </th>
                <th className="py-2 pl-3 pr-6 text-right whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="text-[13px]">
              {sortedFiles.map((file) => {
                const selected = selectedFileId === file.id;
                const isVideo = file.category === 'video';
                const isPlaceholder = file.storageMode === 'cloud_placeholder';
                const doc = getDocumentVisual(file.name);

                return (
                  <tr
                    key={file.id}
                    onClick={() => onSelectFile(file)}
                    className={`group h-[44px] border-b border-black/[0.04] transition-colors duration-100 cursor-pointer ${
                      selected
                        ? 'bg-[#007AFF]/[0.1]'
                        : 'even:bg-[#FAFAFC]/75 hover:bg-[#F2F2F7]/80'
                    }`}
                  >
                    <td className="py-1.5 pl-6 pr-3 max-w-[340px]">
                      <div className="flex items-center gap-3 min-w-0">
                        {isVideo ? (
                          <div className="w-11 h-[26px] rounded-[4px] bg-[#1D1D1F] overflow-hidden ring-1 ring-inset ring-black/[0.1] shrink-0 flex items-center justify-center">
                            {file.thumbnailUrl ? (
                              <img
                                src={file.thumbnailUrl}
                                alt={file.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Film className="w-3.5 h-3.5 text-white/70" />
                            )}
                          </div>
                        ) : (
                          <div
                            className="w-7 h-7 rounded-[6px] flex items-center justify-center shrink-0"
                            style={{ backgroundColor: doc.tintBg, color: doc.accentColor }}
                          >
                            <FileText className="w-3.5 h-3.5" />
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
                          <div className="text-[11px] text-[#86868B] truncate">{file.folder}</div>
                        </div>
                      </div>
                    </td>

                    <td className="py-1.5 px-3 whitespace-nowrap text-[12px]">
                      {file.syncState === 'conflict' ? (
                        <span className="inline-flex items-center gap-1.5 text-[#D97706]">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>{file.isConflict ? '冲突副本' : '存在冲突'}</span>
                        </span>
                      ) : isPlaceholder ? (
                        <span className="inline-flex items-center gap-1.5 text-[#007AFF]">
                          <Cloud className="w-3.5 h-3.5" />
                          <span>仅主服占位</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[#16A34A]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>本地已同步</span>
                        </span>
                      )}
                    </td>

                    <td className="py-1.5 px-3 text-right whitespace-nowrap font-mono tabular-nums text-[12px]">
                      <div className="text-[#1D1D1F]">{formatBytes(file.sizeBytes, 1)}</div>
                      <div className="text-[10.5px] text-[#86868B]">{file.blockCount} 块</div>
                    </td>

                    <td className="py-1.5 px-3 whitespace-nowrap text-[12px] text-[#6E6E73]">
                      {isVideo ? (
                        <span className="font-mono tabular-nums text-[#1D1D1F]">
                          {formatDuration(file.durationSec)}
                        </span>
                      ) : (
                        <span>{doc.label}</span>
                      )}
                    </td>

                    <td className="py-1.5 px-3 whitespace-nowrap text-[12px] text-[#6E6E73]">
                      {file.originDeviceName}
                    </td>

                    <td className="py-1.5 px-3 text-right whitespace-nowrap text-[12px] text-[#86868B] tabular-nums">
                      {formatRelativeTime(file.updatedAt)}
                    </td>

                    <td className="py-1.5 pl-3 pr-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {isVideo && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleStorageMode(file);
                            }}
                            className="px-2 py-1 rounded-md text-[11.5px] text-[#007AFF] hover:bg-[#007AFF]/10 transition-colors cursor-pointer"
                            title={isPlaceholder ? '下载到本地镜像' : '释放本机空间，保留主服占位'}
                          >
                            {isPlaceholder ? (
                              <span className="inline-flex items-center gap-1">
                                <HardDrive className="w-3 h-3" />
                                拉取本地
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1">
                                <Cloud className="w-3 h-3" />
                                释放空间
                              </span>
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDownloadFile(file);
                          }}
                          className="p-1.5 rounded-md text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/[0.06] transition-colors cursor-pointer"
                          title="下载文件"
                        >
                          <Download className="w-3.5 h-3.5" />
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

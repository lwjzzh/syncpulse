import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Info,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import type { SyncFile } from '../shared/types';
import { formatBytes, formatDuration, formatRelativeTime, getDocumentVisual } from '../lib/format';

interface FilePreviewModalProps {
  file: SyncFile | null;
  files: SyncFile[];
  authToken: string;
  onClose: () => void;
  onNavigate: (file: SyncFile) => void;
  onDownload: (file: SyncFile) => void;
  onOpenDetails: (file: SyncFile) => void;
}

export function FilePreviewModal({
  file,
  files,
  authToken,
  onClose,
  onNavigate,
  onDownload,
  onOpenDetails,
}: FilePreviewModalProps) {
  const [actualSize, setActualSize] = useState(false);
  const [imgError, setImgError] = useState(false);

  const currentIndex = file ? files.findIndex((f) => f.id === file.id) : -1;
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < files.length - 1;

  useEffect(() => {
    setActualSize(false);
    setImgError(false);
  }, [file?.id]);

  useEffect(() => {
    if (!file) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && hasPrev) {
        onNavigate(files[currentIndex - 1]);
      } else if (e.key === 'ArrowRight' && hasNext) {
        onNavigate(files[currentIndex + 1]);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [file, files, currentIndex, hasPrev, hasNext, onClose, onNavigate]);

  if (!file) return null;

  const isImage = file.category === 'image';
  const isVideo = file.category === 'video';
  const isPdf = file.mimeType === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const inlineUrl = `/api/files/${file.id}/download?inline=1&token=${encodeURIComponent(authToken)}`;
  const imageSrc = file.hasPhysicalFile ? inlineUrl : file.thumbnailUrl || '';
  const doc = getDocumentVisual(file.name);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex flex-col select-none"
      onClick={onClose}
    >
      {/* Top Bar */}
      <header
        className="h-[54px] px-5 flex items-center justify-between gap-4 bg-black/35 border-b border-white/10 text-white shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
            {isImage ? (
              <ImageIcon className="w-4 h-4 text-[#60A5FA]" />
            ) : isVideo ? (
              <Film className="w-4 h-4 text-[#60A5FA]" />
            ) : (
              <FileText className="w-4 h-4 text-white/80" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-[13.5px] font-medium truncate">{file.name}</h2>
            <div className="text-[11px] text-white/60 flex items-center gap-2 tabular-nums">
              <span className="font-mono">{formatBytes(file.sizeBytes, 1)}</span>
              {isVideo && file.durationSec !== null && (
                <>
                  <span>·</span>
                  <span className="font-mono">{formatDuration(file.durationSec)}</span>
                </>
              )}
              <span>·</span>
              <span>{file.originDeviceName}</span>
              <span>·</span>
              <span>{formatRelativeTime(file.updatedAt)}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isImage && (
            <button
              type="button"
              onClick={() => setActualSize((v) => !v)}
              className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[12px] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {actualSize ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span>{actualSize ? '适应窗口' : '查看原图'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenDetails(file);
            }}
            className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[12px] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Info className="w-3.5 h-3.5" />
            <span>属性</span>
          </button>
          <button
            type="button"
            onClick={() => onDownload(file)}
            className="h-8 px-3.5 rounded-lg bg-[#007AFF] hover:bg-[#0066D6] text-white text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>下载</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
            aria-label="关闭预览"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content Stage */}
      <div className="flex-1 min-h-0 relative flex items-center justify-center p-6 overflow-auto">
        {hasPrev && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onNavigate(files[currentIndex - 1]);
            }}
            className="fixed left-5 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-black/50 hover:bg-black/75 border border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer"
            aria-label="上一个文件"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {hasNext && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onNavigate(files[currentIndex + 1]);
            }}
            className="fixed right-5 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-black/50 hover:bg-black/75 border border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer"
            aria-label="下一个文件"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}

        <div
          onClick={(e) => e.stopPropagation()}
          className="max-w-full max-h-full flex items-center justify-center"
        >
          {isImage && imageSrc && !imgError ? (
            <img
              src={imageSrc}
              alt={file.name}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className={`rounded-lg shadow-2xl transition-all ${
                actualSize
                  ? 'max-w-none max-h-none cursor-zoom-out'
                  : 'max-w-[88vw] max-h-[80vh] object-contain cursor-zoom-in'
              }`}
              onClick={() => setActualSize((v) => !v)}
            />
          ) : isVideo && file.hasPhysicalFile ? (
            <video
              src={inlineUrl}
              poster={file.thumbnailUrl || undefined}
              controls
              autoPlay
              className="max-w-[86vw] max-h-[78vh] rounded-xl bg-black shadow-2xl"
            />
          ) : isPdf && file.hasPhysicalFile ? (
            <iframe
              src={inlineUrl}
              title={file.name}
              className="w-[82vw] h-[78vh] rounded-xl bg-white shadow-2xl border-0"
            />
          ) : (
            <div className="w-[380px] max-w-[90vw] rounded-2xl bg-white p-8 text-center shadow-2xl">
              <div
                className="w-16 h-20 mx-auto rounded-xl border border-black/[0.08] flex flex-col items-center justify-center gap-1.5 mb-4"
                style={{ backgroundColor: doc.tintBg, color: doc.accentColor }}
              >
                <FileText className="w-6 h-6" />
                <span className="text-[11px] font-mono font-bold">{doc.ext}</span>
              </div>
              <h3 className="text-[15px] font-semibold text-[#1D1D1F] break-all">{file.name}</h3>
              <p className="text-[12.5px] text-[#6E6E73] mt-1.5">
                {doc.label} · {formatBytes(file.sizeBytes, 1)}
              </p>
              <p className="text-[12px] text-[#86868B] mt-3">
                该格式暂不支持网页直接预览，可下载到本地使用对应软件打开。
              </p>
              <button
                type="button"
                onClick={() => onDownload(file)}
                className="mt-5 h-9 px-5 rounded-[8px] bg-[#007AFF] hover:bg-[#0066D6] text-white text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>下载原文件</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

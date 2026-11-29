export function formatBytes(bytes: number, decimals = 2): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const dm = Math.max(0, decimals);
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  const val = bytes / Math.pow(k, i);
  return `${val.toFixed(i === 0 ? 0 : val >= 100 ? 1 : dm)} ${sizes[i]}`;
}

export function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '0 MB/s';
  if (bps < 1024 * 1024) {
    return `${(bps / 1024).toFixed(0)} KB/s`;
  }
  return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '--:--';
  }
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) {
    return `${h}:${pad(m)}:${pad(s)}`;
  }
  return `${pad(m)}:${pad(s)}`;
}

export function formatRelativeTime(isoString: string): string {
  const diffMs = Date.now() - new Date(isoString).getTime();
  if (Number.isNaN(diffMs)) return '-';
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs} 小时前`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days} 天前`;
  const d = new Date(isoString);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatShortHash(hash: string): string {
  if (!hash) return '—';
  return `${hash.slice(0, 8)}…${hash.slice(-6)}`;
}

export interface DocumentVisualSpec {
  ext: string;
  label: string;
  accentColor: string;
  tintBg: string;
}

export function getDocumentVisual(fileName: string): DocumentVisualSpec {
  const ext = (fileName.split('.').pop() || 'FILE').toUpperCase();
  switch (ext) {
    case 'DOC':
    case 'DOCX':
    case 'PAGES':
      return { ext, label: 'Word 文档', accentColor: '#2563EB', tintBg: '#EFF6FF' };
    case 'XLS':
    case 'XLSX':
    case 'CSV':
    case 'NUMBERS':
      return { ext, label: 'Excel 表格', accentColor: '#16A34A', tintBg: '#F0FDF4' };
    case 'PPT':
    case 'PPTX':
    case 'KEY':
      return { ext, label: 'PPT 演示文稿', accentColor: '#EA580C', tintBg: '#FFF7ED' };
    case 'PDF':
      return { ext, label: 'PDF 文档', accentColor: '#DC2626', tintBg: '#FEF2F2' };
    case 'JPG':
    case 'JPEG':
    case 'PNG':
    case 'WEBP':
    case 'GIF':
    case 'BMP':
    case 'AVIF':
    case 'HEIC':
      return { ext, label: '图片', accentColor: '#0284C7', tintBg: '#F0F9FF' };
    case 'MD':
    case 'TXT':
      return { ext, label: '纯文本', accentColor: '#475569', tintBg: '#F8FAFC' };
    default:
      return { ext: ext.slice(0, 4), label: '文件', accentColor: '#64748B', tintBg: '#F8FAFC' };
  }
}

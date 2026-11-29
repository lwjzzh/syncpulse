import { Cloud, Film, HardDrive, Image as ImageIcon, FileText, Sparkles } from 'lucide-react';
import type { StorageSummary, SyncFile, SyncSettings } from '../shared/types';
import { formatBytes, formatRelativeTime } from '../lib/format';

interface StorageOptimizerProps {
  files: SyncFile[];
  storage: StorageSummary;
  settings: SyncSettings;
  onToggleStorageMode: (file: SyncFile) => void;
  onReclaimColdVideos: (days: number) => void;
  onSaveSettings: (patch: Partial<SyncSettings>) => void;
}

const COLD_DAY_OPTIONS = [15, 30, 60, 90] as const;

const DEFAULT_IGNORE_RULES = [
  '~$*.docx',
  '~$*.xlsx',
  '~$*.pptx',
  '*.tmp',
  '*.part',
  'Thumbs.db',
  'desktop.ini',
  '.DS_Store',
  'Adobe Premiere Pro Auto-Save/**',
].join('\n');

export function StorageOptimizer({
  files,
  storage,
  settings,
  onToggleStorageMode,
  onReclaimColdVideos,
  onSaveSettings,
}: StorageOptimizerProps) {
  const coldDays = settings.coldVideoDaysThreshold || 30;
  const autoIgnoreEnabled = Boolean(settings.globalIgnorePatterns?.trim());

  const largeFiles = [...files].sort((a, b) => b.sizeBytes - a.sizeBytes);
  const coldCandidates = files.filter((f) => {
    if (f.category !== 'video' || f.storageMode !== 'local_mirror') return false;
    const ageDays = (Date.now() - new Date(f.lastAccessedAt).getTime()) / (86400 * 1000);
    return ageDays >= coldDays;
  });
  const reclaimableBytes = coldCandidates.reduce((sum, f) => sum + f.sizeBytes, 0);

  const totalMediaBytes = Math.max(1, storage.masterTotalBytes);
  const segments = [
    { label: '视频', bytes: storage.videoBytes, color: '#007AFF' },
    { label: '图片', bytes: storage.imageBytes, color: '#0EA5E9' },
    { label: '文档', bytes: storage.documentBytes, color: '#16A34A' },
    { label: '其他', bytes: storage.otherBytes + storage.conflictAndVersionBytes, color: '#94A3B8' },
  ];

  return (
    <div className="p-6 max-w-[1060px] mx-auto space-y-5">
      {/* Top 3-Column Space Overview */}
      <section className="macos-surface rounded-xl grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-black/[0.07]">
        <div className="p-5">
          <div className="text-[11.5px] font-medium text-[#86868B]">主服务器总占用</div>
          <div className="mt-1.5 text-[24px] font-semibold font-mono tabular-nums tracking-[-0.02em] text-[#1D1D1F]">
            {formatBytes(storage.masterTotalBytes, 2)}
          </div>
          <div className="mt-1 text-[12px] text-[#86868B]">
            共 {storage.totalFiles} 个文件，完整保存原件
          </div>
        </div>

        <div className="p-5">
          <div className="text-[11.5px] font-medium text-[#86868B]">本机实际占用</div>
          <div className="mt-1.5 text-[24px] font-semibold font-mono tabular-nums tracking-[-0.02em] text-[#007AFF]">
            {formatBytes(storage.localUsedBytes, 2)}
          </div>
          <div className="mt-1 text-[12px] text-[#86868B]">
            占位模式已省{' '}
            <span className="font-mono text-[#16A34A] font-medium">
              {formatBytes(storage.reclaimedByPlaceholderBytes, 1)}
            </span>
          </div>
        </div>

        <div className="p-5 flex flex-col justify-between gap-3">
          <div>
            <div className="text-[11.5px] font-medium text-[#86868B]">冷视频一键省空间</div>
            <div className="mt-1 text-[13px] font-medium text-[#1D1D1F]">
              {coldCandidates.length > 0
                ? `${coldCandidates.length} 个超过 ${coldDays} 天未看视频，可省 ${formatBytes(reclaimableBytes, 1)}`
                : `暂无超过 ${coldDays} 天未看的本地视频`}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onReclaimColdVideos(coldDays)}
            disabled={coldCandidates.length === 0}
            className={`h-[32px] px-3.5 rounded-[7px] text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 transition-all ${
              coldCandidates.length > 0
                ? 'bg-gradient-to-b from-[#1A88FF] to-[#007AFF] hover:from-[#0E7DF7] hover:to-[#006BE0] text-white shadow-[0_1px_2px_rgba(0,122,255,0.28)] cursor-pointer'
                : 'bg-[#F3F3F6] text-[#86868B] cursor-not-allowed'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>一键释放冷视频空间</span>
          </button>
        </div>
      </section>

      {/* Clean Visual Storage Distribution Bar + Essential Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Category Distribution */}
        <section className="macos-surface rounded-xl p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-[14px] font-semibold text-[#1D1D1F]">分类占用分布</h2>
            <p className="text-[12px] text-[#86868B] mt-0.5">
              按文件类型统计主服务器上的空间占比
            </p>

            {/* Stacked Progress Bar */}
            <div className="mt-5 h-3 w-full rounded-full bg-[#EFEFF2] overflow-hidden flex">
              {storage.masterTotalBytes > 0 &&
                segments.map(
                  (seg) =>
                    seg.bytes > 0 && (
                      <div
                        key={seg.label}
                        style={{
                          width: `${Math.max(2, (seg.bytes / totalMediaBytes) * 100)}%`,
                          backgroundColor: seg.color,
                        }}
                        title={`${seg.label}: ${formatBytes(seg.bytes, 1)}`}
                      />
                    )
                )}
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {segments.map((seg) => (
              <div key={seg.label} className="text-[12px]">
                <div className="flex items-center gap-1.5 text-[#6E6E73]">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: seg.color }}
                  />
                  <span>{seg.label}</span>
                </div>
                <div className="mt-1 font-mono font-medium text-[#1D1D1F] tabular-nums">
                  {formatBytes(seg.bytes, 1)}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Simple Essential Controls (No Raw Config Files) */}
        <section className="macos-surface rounded-xl p-5 space-y-5">
          <div>
            <h2 className="text-[14px] font-semibold text-[#1D1D1F]">空间清理策略</h2>
            <p className="text-[12px] text-[#86868B] mt-0.5">
              设置简单规则，自动帮电脑腾出硬盘空间
            </p>
          </div>

          {/* Cold Video Threshold Segmented Selector */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[13px] font-medium text-[#1D1D1F]">冷视频判定天数</div>
              <div className="text-[11.5px] text-[#86868B]">超过设定天数未打开的视频可一键释放本机空间</div>
            </div>
            <div className="macos-segmented inline-flex items-center p-[2px] rounded-[7px]">
              {COLD_DAY_OPTIONS.map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => onSaveSettings({ coldVideoDaysThreshold: days })}
                  className={`px-2.5 py-1 text-[12px] font-medium rounded-[5px] transition-all cursor-pointer tabular-nums ${
                    coldDays === days
                      ? 'macos-segmented-active text-[#1D1D1F]'
                      : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                  }`}
                >
                  {days}天
                </button>
              ))}
            </div>
          </div>

          {/* Auto-filter Temp Files Toggle */}
          <div className="pt-4 border-t border-black/[0.06] flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#1D1D1F]">自动过滤办公与剪辑临时文件</div>
              <div className="text-[11.5px] text-[#86868B]">
                自动跳过 Office 锁文件 (~$*)、系统缩略图和剪辑缓存，避免无效同步
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoIgnoreEnabled}
              onClick={() =>
                onSaveSettings({
                  globalIgnorePatterns: autoIgnoreEnabled ? '' : DEFAULT_IGNORE_RULES,
                })
              }
              className={`w-10 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                autoIgnoreEnabled ? 'bg-[#007AFF]' : 'bg-[#D2D2D7]'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                  autoIgnoreEnabled ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </section>
      </div>

      {/* File Space Management List */}
      <section className="macos-surface rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-black/[0.07] bg-[#FBFBFD]">
          <h2 className="text-[14px] font-semibold text-[#1D1D1F]">按体积管理本机空间</h2>
          <p className="text-[12px] text-[#86868B] mt-0.5">
            点击「释放空间」后，文件原件保留在主服务器，本机仅留缩略图，随时可重新下载
          </p>
        </div>

        {largeFiles.length === 0 ? (
          <div className="py-14 text-center text-[13px] text-[#86868B]">
            暂无同步文件，上传文件后可在此按体积释放本机空间
          </div>
        ) : (
          <div className="divide-y divide-black/[0.05]">
            {largeFiles.map((file) => {
              const isPlaceholder = file.storageMode === 'cloud_placeholder';
              return (
                <div
                  key={file.id}
                  className="px-5 py-3 flex items-center justify-between gap-4 hover:bg-[#FAFAFC] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-8 h-8 rounded-[7px] bg-[#F2F2F5] flex items-center justify-center text-[#6E6E73] shrink-0">
                      {file.category === 'video' ? (
                        <Film className="w-4 h-4 text-[#007AFF]" />
                      ) : file.category === 'image' ? (
                        <ImageIcon className="w-4 h-4 text-[#0EA5E9]" />
                      ) : (
                        <FileText className="w-4 h-4 text-[#64748B]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[#1D1D1F] truncate">{file.name}</div>
                      <div className="text-[11.5px] text-[#86868B] flex items-center gap-2 tabular-nums">
                        <span className="font-mono text-[#1D1D1F]">{formatBytes(file.sizeBytes, 1)}</span>
                        <span>·</span>
                        <span>{formatRelativeTime(file.lastAccessedAt)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-[12px] inline-flex items-center gap-1 text-[#6E6E73]">
                      {isPlaceholder ? (
                        <>
                          <Cloud className="w-3.5 h-3.5 text-[#007AFF]" />
                          <span className="text-[#007AFF]">仅主服占位</span>
                        </>
                      ) : (
                        <>
                          <HardDrive className="w-3.5 h-3.5 text-[#16A34A]" />
                          <span>本地已保存</span>
                        </>
                      )}
                    </span>

                    <button
                      type="button"
                      onClick={() => onToggleStorageMode(file)}
                      className={`h-7 px-3 rounded-[6px] text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        isPlaceholder
                          ? 'border border-black/[0.11] bg-white hover:bg-[#F5F5F7] text-[#1D1D1F]'
                          : 'text-[#007AFF] hover:bg-[#007AFF]/10'
                      }`}
                    >
                      {isPlaceholder ? '下载到本地' : '释放空间'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

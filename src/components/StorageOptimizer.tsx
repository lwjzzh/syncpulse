import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Cloud, HardDrive, Save, Sparkles } from 'lucide-react';
import type { StorageSummary, SyncFile, SyncSettings } from '../shared/types';
import { formatBytes, formatDuration, formatRelativeTime } from '../lib/format';

interface StorageOptimizerProps {
  files: SyncFile[];
  storage: StorageSummary;
  settings: SyncSettings;
  onToggleStorageMode: (file: SyncFile) => void;
  onReclaimColdVideos: (days: number) => void;
  onSaveSettings: (patch: Partial<SyncSettings>) => void;
}

export function StorageOptimizer({
  files,
  storage,
  settings,
  onToggleStorageMode,
  onReclaimColdVideos,
  onSaveSettings,
}: StorageOptimizerProps) {
  const [coldDays, setColdDays] = useState(settings.coldVideoDaysThreshold);
  const [ignoreText, setIgnoreText] = useState(settings.globalIgnorePatterns);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setColdDays(settings.coldVideoDaysThreshold);
    setIgnoreText(settings.globalIgnorePatterns);
  }, [settings.coldVideoDaysThreshold, settings.globalIgnorePatterns]);

  const videoFiles = [...files]
    .filter((f) => f.category === 'video')
    .sort((a, b) => b.sizeBytes - a.sizeBytes);

  const coldCandidates = videoFiles.filter((f) => {
    const ageDays = (Date.now() - new Date(f.lastAccessedAt).getTime()) / (86400 * 1000);
    return f.storageMode === 'local_mirror' && ageDays >= coldDays;
  });

  const reclaimableBytes = coldCandidates.reduce((sum, f) => sum + f.sizeBytes, 0);

  const breakdownData = [
    { name: '视频素材', valueGB: Number((storage.videoBytes / 1024 ** 3).toFixed(2)), color: '#007AFF' },
    { name: '办公文档', valueGB: Number((storage.documentBytes / 1024 ** 3).toFixed(2)), color: '#16A34A' },
    { name: '历史与冲突', valueGB: Number((storage.conflictAndVersionBytes / 1024 ** 3).toFixed(2)), color: '#D97706' },
    { name: '占位已释放', valueGB: Number((storage.reclaimedByPlaceholderBytes / 1024 ** 3).toFixed(2)), color: '#64748B' },
  ];

  const handleSaveRules = () => {
    onSaveSettings({
      coldVideoDaysThreshold: coldDays,
      globalIgnorePatterns: ignoreText,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2200);
  };

  return (
    <div className="p-6 max-w-[1260px] mx-auto space-y-5">
      {/* Storage Optimization Summary Strip */}
      <section className="macos-surface rounded-xl grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-black/[0.07]">
        <div className="p-5">
          <div className="text-[11.5px] font-medium text-[#86868B]">局域网主服务器总归档容量</div>
          <div className="mt-1.5 text-[24px] font-semibold font-mono tabular-nums tracking-[-0.02em] text-[#1D1D1F]">
            {formatBytes(storage.masterTotalBytes, 2)}
          </div>
          <div className="mt-1 text-[12px] text-[#6E6E73]">
            完整保留所有视频原片与历史版本
          </div>
        </div>

        <div className="p-5">
          <div className="text-[11.5px] font-medium text-[#86868B]">本机 Windows SSD 实际占用</div>
          <div className="mt-1.5 text-[24px] font-semibold font-mono tabular-nums tracking-[-0.02em] text-[#007AFF]">
            {formatBytes(storage.localUsedBytes, 2)}
          </div>
          <div className="mt-1 text-[12px] text-[#6E6E73]">
            相比全量同步已压缩{' '}
            <span className="font-mono tabular-nums text-[#16A34A] font-medium">
              {storage.masterTotalBytes > 0
                ? Math.round((storage.reclaimedByPlaceholderBytes / storage.masterTotalBytes) * 100)
                : 0}
              %
            </span>{' '}
            本地磁盘空间
          </div>
        </div>

        <div className="p-5 flex flex-col justify-between">
          <div>
            <div className="text-[11.5px] font-medium text-[#86868B]">冷视频智能占位优化</div>
            <div className="mt-1.5 text-[13.5px] font-medium text-[#1D1D1F] tabular-nums">
              {coldCandidates.length > 0
                ? `发现 ${coldCandidates.length} 个超 ${coldDays} 天未访问视频（可再释放 ${formatBytes(reclaimableBytes, 2)}）`
                : `所有超 ${coldDays} 天未访问视频均已优化为占位`}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onReclaimColdVideos(coldDays)}
            disabled={coldCandidates.length === 0}
            className={`mt-3 h-[34px] px-3.5 rounded-[7px] text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 transition-all ${
              coldCandidates.length > 0
                ? 'bg-gradient-to-b from-[#1A88FF] to-[#007AFF] hover:from-[#0E7DF7] hover:to-[#006BE0] text-white shadow-[0_1px_2px_rgba(0,122,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.25)] cursor-pointer'
                : 'bg-[#F3F3F6] text-[#86868B] cursor-not-allowed'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>一键转为仅主服占位</span>
          </button>
        </div>
      </section>

      {/* Two-Column Split: Storage Breakdown Chart + Cold Policy & .stignore */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <section className="lg:col-span-3 macos-surface rounded-xl p-5">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">
            空间占用分类分布（GB）
          </h2>
          <p className="text-[12px] text-[#86868B] mt-0.5 mb-4">
            对比大视频素材、办公文档、冲突快照与已通过按需占位释放的容量
          </p>
          <div className="h-[208px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={breakdownData} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 4 }}>
                <XAxis type="number" tick={{ fontSize: 11, fill: '#86868B' }} unit=" GB" axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 12, fill: '#1D1D1F' }} width={82} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: '#F5F5F7' }}
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid rgba(0,0,0,0.09)',
                    borderRadius: '10px',
                    fontSize: '12px',
                    boxShadow: '0 6px 20px rgba(0,0,0,0.08)',
                  }}
                  formatter={(val: unknown) => [`${val} GB`, '占用量']}
                />
                <Bar dataKey="valueGB" radius={[0, 6, 6, 0]} barSize={22}>
                  {breakdownData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-2 macos-surface rounded-xl p-5 flex flex-col justify-between">
          <div className="space-y-4">
            <div>
              <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">
                冷数据策略与 .stignore 规则
              </h2>
              <p className="text-[12px] text-[#86868B] mt-0.5">
                参考 Syncthing 忽略清单，过滤 Office 临时锁文件与剪辑缓存
              </p>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label htmlFor="cold-days-input" className="text-[12.5px] text-[#1D1D1F]">
                冷视频判定阈值（天未访问）
              </label>
              <input
                id="cold-days-input"
                type="number"
                min={1}
                max={365}
                value={coldDays}
                onChange={(e) => setColdDays(Math.max(1, Number(e.target.value) || 30))}
                className="w-20 h-8 px-2.5 text-right font-mono tabular-nums text-[12.5px] bg-white border border-black/[0.12] rounded-[7px] focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/15"
              />
            </div>

            <div>
              <label htmlFor="stignore-editor" className="block text-[12px] text-[#6E6E73] mb-1.5">
                全局同步忽略规则（.stignore）
              </label>
              <textarea
                id="stignore-editor"
                rows={5}
                value={ignoreText}
                onChange={(e) => setIgnoreText(e.target.value)}
                className="w-full p-2.5 font-mono text-[11.5px] leading-relaxed bg-[#FAFAFC] border border-black/[0.1] rounded-[8px] text-[#1D1D1F] focus:outline-none focus:border-[#007AFF] focus:bg-white focus:ring-2 focus:ring-[#007AFF]/15"
              />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between">
            <span className="text-[12px] text-[#16A34A]">
              {savedNotice ? '策略已保存并同步至局域网主服务器' : ''}
            </span>
            <button
              type="button"
              onClick={handleSaveRules}
              className="h-[30px] px-3.5 rounded-[7px] bg-[#1D1D1F] hover:bg-[#3A3A3C] text-white text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>保存规则</span>
            </button>
          </div>
        </section>
      </div>

      {/* Large Video Space Management Table */}
      <section className="macos-surface rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-black/[0.07] bg-[#FBFBFD]">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">
            大体积视频按需占位管理
          </h2>
          <p className="text-[12px] text-[#86868B] mt-0.5">
            转为「仅主服占位」后，本机只保留视频缩略图与索引（几 KB），需要剪辑或播放时局域网随时极速拉取
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAFAFC] border-b border-black/[0.07] text-[11px] font-semibold text-[#86868B]">
                <th className="py-2.5 pl-5 pr-3">视频文件</th>
                <th className="py-2.5 px-3">时长</th>
                <th className="py-2.5 px-3 text-right">体积</th>
                <th className="py-2.5 px-3">最近访问</th>
                <th className="py-2.5 px-3">当前状态</th>
                <th className="py-2.5 pl-3 pr-5 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.04] text-[13px]">
              {videoFiles.map((vid) => {
                const isPlaceholder = vid.storageMode === 'cloud_placeholder';
                return (
                  <tr key={vid.id} className="h-[46px] even:bg-[#FAFAFC]/70 hover:bg-[#F3F4F6]/80 transition-colors">
                    <td className="py-2 pl-5 pr-3">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-7 rounded-[5px] bg-[#161618] overflow-hidden ring-1 ring-black/[0.08] shrink-0">
                          {vid.thumbnailUrl && (
                            <img
                              src={vid.thumbnailUrl}
                              alt={vid.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          )}
                        </div>
                        <span className="font-medium text-[#1D1D1F] truncate max-w-[300px]">
                          {vid.name}
                        </span>
                      </div>
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-[12px] text-[#6E6E73]">
                      {formatDuration(vid.durationSec)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-[12.5px] text-[#1D1D1F]">
                      {formatBytes(vid.sizeBytes, 2)}
                    </td>
                    <td className="py-2 px-3 text-[12px] text-[#6E6E73] tabular-nums">
                      {formatRelativeTime(vid.lastAccessedAt)}
                    </td>
                    <td className="py-2 px-3 text-[12px]">
                      {isPlaceholder ? (
                        <span className="inline-flex items-center gap-1.5 text-[#007AFF]">
                          <Cloud className="w-3.5 h-3.5" />
                          <span>仅主服占位</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[#1D1D1F]">
                          <HardDrive className="w-3.5 h-3.5 text-[#16A34A]" />
                          <span>本地全量镜像</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2 pl-3 pr-5 text-right">
                      <button
                        type="button"
                        onClick={() => onToggleStorageMode(vid)}
                        className={`h-7 px-2.5 rounded-[6px] text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          isPlaceholder
                            ? 'border border-black/[0.11] bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] shadow-[0_0.5px_1px_rgba(0,0,0,0.04)]'
                            : 'text-[#007AFF] hover:bg-[#007AFF]/10'
                        }`}
                      >
                        {isPlaceholder ? '拉取到本地' : '释放本机空间'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

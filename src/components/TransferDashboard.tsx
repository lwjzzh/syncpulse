import {
  CheckCircle2,
  Gauge,
  Pause,
  Play,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import type { LinkMode, StorageSummary, TransferSession } from '../shared/types';
import { formatBytes, formatRelativeTime, formatSpeed } from '../lib/format';

interface TransferDashboardProps {
  transfers: TransferSession[];
  storage: StorageSummary;
  linkMode: LinkMode;
  onChangeLinkMode: (mode: LinkMode) => void;
  onPause: (sessionId: string) => void;
  onResume: (sessionId: string) => void;
  onCancel: (sessionId: string) => void;
  onTriggerFileUpload: () => void;
}

export function TransferDashboard({
  transfers,
  storage,
  linkMode,
  onChangeLinkMode,
  onPause,
  onResume,
  onCancel,
  onTriggerFileUpload,
}: TransferDashboardProps) {
  const activeTransfers = transfers.filter((t) => t.status === 'active' || t.status === 'paused');
  const completedCount = transfers.filter((t) => t.status === 'completed').length;
  const activeSpeedBps = transfers
    .filter((t) => t.status === 'active')
    .reduce((acc, t) => acc + t.speedBps, 0);

  return (
    <div className="p-6 max-w-[1060px] mx-auto space-y-5">
      {/* Compact Summary + Speed Mode Switch */}
      <section className="macos-surface rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-black/[0.07]">
        <div className="p-4">
          <div className="text-[11.5px] font-medium text-[#86868B]">当前传输速度</div>
          <div className="mt-1.5 text-[22px] font-semibold font-mono tabular-nums tracking-[-0.02em] text-[#1D1D1F]">
            {formatSpeed(activeSpeedBps)}
          </div>
          <div className="mt-0.5 text-[11.5px] text-[#86868B]">
            {activeTransfers.length > 0 ? '局域网高速传输中' : '当前空闲'}
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11.5px] font-medium text-[#86868B]">进行中任务</div>
          <div className="mt-1.5 text-[22px] font-semibold font-mono tabular-nums tracking-[-0.02em] text-[#1D1D1F]">
            {activeTransfers.length}
          </div>
          <div className="mt-0.5 text-[11.5px] text-[#86868B]">
            已完成 {completedCount} 个文件
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11.5px] font-medium text-[#86868B]">增量节省流量</div>
          <div className="mt-1.5 text-[22px] font-semibold font-mono tabular-nums tracking-[-0.02em] text-[#16A34A]">
            {formatBytes(storage.totalDeltaSavedBytes, 1)}
          </div>
          <div className="mt-0.5 text-[11.5px] text-[#86868B]">相同内容自动跳过</div>
        </div>

        <div className="p-4 flex flex-col justify-between">
          <div className="text-[11.5px] font-medium text-[#86868B] mb-2">传输限速设置</div>
          <div className="macos-segmented flex items-center p-[2px] rounded-[7px]">
            <button
              type="button"
              onClick={() => onChangeLinkMode('lan')}
              className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-[12px] font-medium rounded-[5px] transition-all cursor-pointer whitespace-nowrap ${
                linkMode === 'lan'
                  ? 'macos-segmented-active text-[#1D1D1F]'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <Wifi className="w-3.5 h-3.5" />
              <span>全速传输</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeLinkMode('remote')}
              className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-[12px] font-medium rounded-[5px] transition-all cursor-pointer whitespace-nowrap ${
                linkMode === 'remote'
                  ? 'macos-segmented-active text-[#1D1D1F]'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <Gauge className="w-3.5 h-3.5" />
              <span>后台限速</span>
            </button>
          </div>
        </div>
      </section>

      {/* Clean Transfer Queue */}
      <section className="macos-surface rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-black/[0.07] bg-[#FBFBFD] flex items-center justify-between gap-3">
          <div>
            <h2 className="text-[14px] font-semibold text-[#1D1D1F]">传输任务</h2>
            <p className="text-[12px] text-[#86868B] mt-0.5">
              支持随时暂停与断点续传，上传完成后自动同步到局域网内其他电脑
            </p>
          </div>
          <button
            type="button"
            onClick={onTriggerFileUpload}
            className="h-[30px] px-3.5 rounded-[7px] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] hover:from-[#0E7DF7] hover:to-[#006BE0] text-white text-[12px] font-medium inline-flex items-center gap-1.5 shadow-[0_1px_2px_rgba(0,122,255,0.28)] transition-all cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>上传文件</span>
          </button>
        </div>

        {transfers.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-[14px] font-medium text-[#1D1D1F]">暂无传输任务</p>
            <p className="text-[12.5px] text-[#86868B] mt-1">
              上传图片、视频或文档后，可在此查看进度或暂停续传
            </p>
          </div>
        ) : (
          <div className="divide-y divide-black/[0.05]">
            {transfers.map((tx) => {
              const completedBlocks = tx.receivedIndices.length + tx.reusedIndices.length;
              const pct =
                tx.status === 'completed'
                  ? 100
                  : Math.min(100, Math.round((completedBlocks / Math.max(1, tx.totalBlocks)) * 100));

              return (
                <div key={tx.id} className="px-5 py-3.5 hover:bg-[#FAFAFC] transition-colors">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-medium text-[#1D1D1F] truncate">
                        {tx.fileName}
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-[#86868B] flex items-center gap-2 tabular-nums">
                        <span className="font-mono">{formatBytes(tx.sizeBytes, 1)}</span>
                        <span>·</span>
                        <span>{tx.deviceName}</span>
                        <span>·</span>
                        <span>{formatRelativeTime(tx.updatedAt)}</span>
                        {tx.bytesSavedDelta > 0 && (
                          <>
                            <span>·</span>
                            <span className="text-[#16A34A]">
                              增量跳过 {formatBytes(tx.bytesSavedDelta, 1)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right tabular-nums">
                        <div className="text-[13px] font-mono font-semibold text-[#1D1D1F]">
                          {pct}%
                        </div>
                        <div className="text-[11px] text-[#86868B]">
                          {tx.status === 'active'
                            ? formatSpeed(tx.speedBps)
                            : tx.status === 'paused'
                              ? '已暂停'
                              : tx.status === 'completed'
                                ? '已完成'
                                : '已取消'}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {tx.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => onPause(tx.id)}
                            className="h-7 px-2.5 rounded-[7px] border border-black/[0.11] bg-white hover:bg-[#F5F5F7] text-[12px] font-medium text-[#1D1D1F] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pause className="w-3.5 h-3.5" />
                            <span>暂停</span>
                          </button>
                        )}
                        {tx.status === 'paused' && (
                          <button
                            type="button"
                            onClick={() => onResume(tx.id)}
                            className="h-7 px-2.5 rounded-[7px] bg-[#007AFF] hover:bg-[#0066D6] text-[12px] font-medium text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>继续</span>
                          </button>
                        )}
                        {(tx.status === 'active' || tx.status === 'paused') && (
                          <button
                            type="button"
                            onClick={() => onCancel(tx.id)}
                            className="p-1.5 rounded-[7px] text-[#86868B] hover:text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                            title="取消"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                        {tx.status === 'completed' && (
                          <span className="inline-flex items-center gap-1 text-[12px] text-[#16A34A] px-2">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>完成</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Clean Progress Bar */}
                  <div className="mt-2.5 h-[5px] w-full rounded-full bg-[#EFEFF2] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-200 ${
                        tx.status === 'completed'
                          ? 'bg-[#16A34A]'
                          : tx.status === 'paused'
                            ? 'bg-[#F59E0B]'
                            : tx.status === 'cancelled'
                              ? 'bg-[#D1D1D6]'
                              : 'bg-[#007AFF]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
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

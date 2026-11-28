import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CheckCircle2,
  FlaskConical,
  Gauge,
  Pause,
  Play,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import type { LinkMode, StorageSummary, TransferSession } from '../shared/types';
import { formatBytes, formatRelativeTime, formatSpeed } from '../lib/format';

export interface ThroughputPoint {
  time: string;
  speedMBs: number;
}

interface TransferDashboardProps {
  transfers: TransferSession[];
  storage: StorageSummary;
  throughputHistory: ThroughputPoint[];
  linkMode: LinkMode;
  compressionEnabled: boolean;
  onChangeLinkMode: (mode: LinkMode) => void;
  onToggleCompression: (enabled: boolean) => void;
  onPause: (sessionId: string) => void;
  onResume: (sessionId: string) => void;
  onCancel: (sessionId: string) => void;
  onRunDeltaTest: (revision: 1 | 2) => void;
  onTriggerFileUpload: () => void;
}

function ChunkMapBar({ session }: { session: TransferSession }) {
  const maxVisualCells = 48;
  const total = Math.max(1, session.totalBlocks);
  const reusedSet = useMemo(() => new Set(session.reusedIndices), [session.reusedIndices]);
  const receivedSet = useMemo(() => new Set(session.receivedIndices), [session.receivedIndices]);

  const cells = useMemo(() => {
    const count = Math.min(total, maxVisualCells);
    const result: Array<'reused' | 'received' | 'pending'> = [];
    for (let c = 0; c < count; c++) {
      const startIdx = Math.floor((c * total) / count);
      const endIdx = Math.max(startIdx + 1, Math.floor(((c + 1) * total) / count));
      let reusedCount = 0;
      let receivedCount = 0;
      const span = endIdx - startIdx;
      for (let i = startIdx; i < endIdx; i++) {
        if (reusedSet.has(i)) reusedCount++;
        else if (receivedSet.has(i)) receivedCount++;
      }
      if (reusedCount >= span / 2 && reusedCount > 0) result.push('reused');
      else if (reusedCount + receivedCount >= span / 2 && receivedCount > 0) result.push('received');
      else result.push('pending');
    }
    return result;
  }, [total, reusedSet, receivedSet]);

  return (
    <div className="mt-2.5">
      <div className="flex gap-[2px] h-2 w-full rounded-[3px] overflow-hidden bg-[#F2F2F5]">
        {cells.map((state, idx) => (
          <div
            key={idx}
            className={`flex-1 h-full transition-colors duration-150 ${
              state === 'reused'
                ? 'bg-[#16A34A]'
                : state === 'received'
                  ? 'bg-[#007AFF]'
                  : 'bg-[#E5E5EA]'
            }`}
          />
        ))}
      </div>
      <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#86868B] tabular-nums">
        <div className="flex items-center gap-3">
          <span>
            已传 <strong className="font-mono text-[#1D1D1F]">{session.receivedIndices.length}</strong> 块
          </span>
          <span>
            增量复用 <strong className="font-mono text-[#16A34A]">{session.reusedIndices.length}</strong> 块
          </span>
          <span>
            总计 <strong className="font-mono text-[#1D1D1F]">{session.totalBlocks}</strong> 块 ({formatBytes(session.blockSize, 0)}/块)
          </span>
        </div>
        {session.bytesSavedDelta > 0 && (
          <span className="text-[#16A34A] font-medium">
            增量节省 {formatBytes(session.bytesSavedDelta, 1)}
          </span>
        )}
      </div>
    </div>
  );
}

export function TransferDashboard({
  transfers,
  storage,
  throughputHistory,
  linkMode,
  compressionEnabled,
  onChangeLinkMode,
  onToggleCompression,
  onPause,
  onResume,
  onCancel,
  onRunDeltaTest,
  onTriggerFileUpload,
}: TransferDashboardProps) {
  const activeCount = transfers.filter((t) => t.status === 'active' || t.status === 'paused').length;
  const activeSpeedBps = transfers
    .filter((t) => t.status === 'active')
    .reduce((acc, t) => acc + t.speedBps, 0);

  return (
    <div className="p-6 max-w-[1260px] mx-auto space-y-5">
      {/* Top 4-Column Metric Strip (Zero Nested Cards, Hairline Dividers) */}
      <section className="macos-surface rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-black/[0.07]">
        <div className="p-4">
          <div className="text-[11.5px] font-medium text-[#86868B]">当前局域网聚合吞吐</div>
          <div className="mt-1.5 text-[24px] font-semibold font-mono tabular-nums tracking-[-0.02em] text-[#1D1D1F]">
            {formatSpeed(activeSpeedBps)}
          </div>
          <div className="mt-1 text-[11.5px] text-[#6E6E73]">
            {linkMode === 'lan' ? '千兆 / 2.5G 局域网全速直连' : '局域网后台低占用限速'}
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11.5px] font-medium text-[#86868B]">增量分块累计节省流量</div>
          <div className="mt-1.5 text-[24px] font-semibold font-mono tabular-nums tracking-[-0.02em] text-[#16A34A]">
            {formatBytes(storage.totalDeltaSavedBytes, 2)}
          </div>
          <div className="mt-1 text-[11.5px] text-[#6E6E73]">
            SHA-256 块指纹命中自动跳过
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11.5px] font-medium text-[#86868B]">进行中 / 断点挂起任务</div>
          <div className="mt-1.5 text-[24px] font-semibold font-mono tabular-nums tracking-[-0.02em] text-[#1D1D1F]">
            {activeCount}
          </div>
          <div className="mt-1 text-[11.5px] text-[#6E6E73]">
            历史已完成 {transfers.filter((t) => t.status === 'completed').length} 次分块同步
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11.5px] font-medium text-[#86868B] mb-2">局域网传输速率模式</div>
          <div className="macos-segmented flex items-center p-[2px] rounded-[7px]">
            <button
              type="button"
              onClick={() => onChangeLinkMode('lan')}
              className={`flex-1 flex items-center justify-center gap-1 py-1 text-[11.5px] font-medium rounded-[5px] transition-all cursor-pointer whitespace-nowrap ${
                linkMode === 'lan'
                  ? 'macos-segmented-active text-[#1D1D1F]'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <Wifi className="w-3.5 h-3.5" />
              <span>局域网全速</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeLinkMode('remote')}
              className={`flex-1 flex items-center justify-center gap-1 py-1 text-[11.5px] font-medium rounded-[5px] transition-all cursor-pointer whitespace-nowrap ${
                linkMode === 'remote'
                  ? 'macos-segmented-active text-[#1D1D1F]'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <Gauge className="w-3.5 h-3.5" />
              <span>后台限速</span>
            </button>
          </div>
          <label className="mt-2 flex items-center gap-2 text-[11.5px] text-[#6E6E73] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={compressionEnabled}
              onChange={(e) => onToggleCompression(e.target.checked)}
              className="rounded border-black/[0.2] accent-[#007AFF]"
            />
            <span>办公文档启用轻量压缩传输</span>
          </label>
        </div>
      </section>

      {/* Real-time Throughput Chart */}
      <section className="macos-surface rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">
              局域网实时传输速率曲线
            </h2>
            <p className="text-[12px] text-[#86868B] mt-0.5">
              监控局域网内大视频直传与 SHA-256 增量分块同步的实时吞吐波动（单位：MB/s）
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onRunDeltaTest(1)}
              className="h-[30px] px-3 rounded-[7px] border border-black/[0.11] bg-white hover:bg-[#F5F5F7] text-[12px] font-medium text-[#1D1D1F] inline-flex items-center gap-1.5 shadow-[0_0.5px_1px_rgba(0,0,0,0.04)] transition-colors cursor-pointer whitespace-nowrap"
              title="生成 18 分块真实测试文件并上传，可中途点击暂停验证断点续传"
            >
              <FlaskConical className="w-3.5 h-3.5 text-[#007AFF]" />
              <span>测试断点上传 (v1)</span>
            </button>
            <button
              type="button"
              onClick={() => onRunDeltaTest(2)}
              className="h-[30px] px-3 rounded-[7px] border border-black/[0.11] bg-white hover:bg-[#F5F5F7] text-[12px] font-medium text-[#1D1D1F] inline-flex items-center gap-1.5 shadow-[0_0.5px_1px_rgba(0,0,0,0.04)] transition-colors cursor-pointer whitespace-nowrap"
              title="仅修改后 4 个数据块上传，主服通过 SHA-256 自动跳过 14 个相同块"
            >
              <FlaskConical className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>测试增量差分 (v2)</span>
            </button>
            <button
              type="button"
              onClick={onTriggerFileUpload}
              className="h-[30px] px-3 rounded-[7px] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] hover:from-[#0E7DF7] hover:to-[#006BE0] text-white text-[12px] font-medium inline-flex items-center gap-1.5 shadow-[0_1px_2px_rgba(0,122,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.25)] transition-all cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>上传本地文件</span>
            </button>
          </div>
        </div>

        <div className="h-[196px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={throughputHistory} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="speedGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#007AFF" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#007AFF" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#F0F0F3" vertical={false} />
              <XAxis
                dataKey="time"
                tick={{ fontSize: 11, fill: '#86868B' }}
                axisLine={{ stroke: '#E5E5EA' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#86868B' }}
                axisLine={false}
                tickLine={false}
                unit=" MB/s"
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid rgba(0,0,0,0.09)',
                  borderRadius: '10px',
                  fontSize: '12px',
                  boxShadow: '0 6px 20px rgba(0,0,0,0.08)',
                }}
                formatter={(val: unknown) => [`${Number(val).toFixed(1)} MB/s`, '局域网吞吐']}
              />
              <Area
                type="monotone"
                dataKey="speedMBs"
                stroke="#007AFF"
                strokeWidth={2}
                fill="url(#speedGradient)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Resumable Transfer Queue with BEP Chunk Map */}
      <section className="macos-surface rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-black/[0.07] bg-[#FBFBFD] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">
              分块断点传输队列（BEP 块级映射）
            </h2>
            <p className="text-[11.5px] text-[#86868B] mt-0.5">
              绿色代表主服已有相同 SHA-256 块直接跳过（增量同步），蓝色代表本次传输并校验完成的块
            </p>
          </div>
          <div className="flex items-center gap-4 text-[11.5px] text-[#6E6E73]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[2px] bg-[#16A34A]" />
              增量复用块
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[2px] bg-[#007AFF]" />
              已传输校验
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[2px] bg-[#E5E5EA]" />
              待传断点块
            </span>
          </div>
        </div>

        {transfers.length === 0 ? (
          <div className="py-16 text-center text-[13px] text-[#86868B]">
            暂无传输记录，点击上方按钮上传文件或运行断点测试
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
                <div key={tx.id} className="px-5 py-4 hover:bg-[#FAFAFC] transition-colors">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[13.5px] font-medium text-[#1D1D1F] truncate">
                          {tx.fileName}
                        </span>
                        <span className="text-[11.5px] text-[#86868B] whitespace-nowrap">
                          {tx.linkMode === 'lan' ? '局域网全速' : '后台限速'}
                          {tx.compressionEnabled ? ' · 轻量压缩' : ''}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-[#6E6E73] flex items-center gap-2 tabular-nums">
                        <span>{tx.deviceName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{formatBytes(tx.sizeBytes, 1)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatRelativeTime(tx.updatedAt)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right tabular-nums">
                        <div className="text-[13px] font-mono font-semibold text-[#1D1D1F]">
                          {pct}%
                        </div>
                        <div className="text-[11px] font-mono text-[#86868B]">
                          {tx.status === 'active'
                            ? formatSpeed(tx.speedBps)
                            : tx.status === 'paused'
                              ? '断点已暂停'
                              : tx.status === 'completed'
                                ? '校验完成'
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
                            className="h-7 px-2.5 rounded-[7px] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] hover:from-[#0E7DF7] hover:to-[#006BE0] text-[12px] font-medium text-white inline-flex items-center gap-1 shadow-[0_1px_2px_rgba(0,122,255,0.25)] cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>继续续传</span>
                          </button>
                        )}
                        {(tx.status === 'active' || tx.status === 'paused') && (
                          <button
                            type="button"
                            onClick={() => onCancel(tx.id)}
                            className="p-1.5 rounded-[7px] text-[#86868B] hover:text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                            title="取消任务"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                        {tx.status === 'completed' && (
                          <span className="inline-flex items-center gap-1 text-[12px] text-[#16A34A] px-2 py-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>已落盘</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <ChunkMapBar session={tx} />
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

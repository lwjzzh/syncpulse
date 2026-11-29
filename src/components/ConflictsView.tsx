import { AlertTriangle, CheckCircle2, Copy, GitMerge, ShieldCheck } from 'lucide-react';
import type { SyncFile } from '../shared/types';
import { formatBytes, formatRelativeTime, formatShortHash } from '../lib/format';

interface ConflictsViewProps {
  files: SyncFile[];
  onResolveConflict: (
    conflictFileId: string,
    strategy: 'keep_master' | 'use_conflict' | 'keep_both'
  ) => void;
  onSelectFile: (file: SyncFile) => void;
}

export function ConflictsView({
  files,
  onResolveConflict,
  onSelectFile,
}: ConflictsViewProps) {
  const conflictFiles = files.filter((f) => f.isConflict);
  const fileById = new Map(files.map((f) => [f.id, f]));

  return (
    <div className="p-6 max-w-[1160px] mx-auto space-y-5">
      <div className="flex items-start justify-between gap-4 pb-4 border-b border-black/[0.07]">
        <div>
          <h2 className="text-[15.5px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">
            多端冲突副本与版本保护
          </h2>
          <p className="text-[12.5px] text-[#6E6E73] mt-1">
            遵循 Syncthing 冲突保护协议：当多台局域网 Windows 电脑同时修改同一文件时，主服务器自动保留{' '}
            <code className="font-mono text-[11.5px] text-[#1D1D1F]">
              .sync-conflict-YYYYMMDD-HHMMSS-DEVICEID
            </code>{' '}
            副本，绝不静默覆盖任何个人数据。
          </p>
        </div>
      </div>

      {conflictFiles.length === 0 ? (
        <div className="macos-surface rounded-xl py-20 px-6 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#F0FDF4] text-[#16A34A] ring-1 ring-[#BBF7D0] flex items-center justify-center mx-auto mb-3.5">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <p className="text-[14.5px] font-semibold text-[#1D1D1F]">
            所有局域网电脑版本完全一致，无未处理冲突
          </p>
          <p className="text-[12.5px] text-[#86868B] mt-1.5 max-w-md mx-auto">
            当多台局域网电脑离线或同时修改同一文件时，系统会自动在此列出冲突副本供您比对与选择保留方案。
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {conflictFiles.map((conflict) => {
            const master = conflict.conflictOfId ? fileById.get(conflict.conflictOfId) : undefined;
            return (
              <div
                key={conflict.id}
                className="macos-surface rounded-xl overflow-hidden"
              >
                <div className="px-5 py-3 bg-[#FFFBEB] border-b border-[#FDE68A]/80 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[#92400E] min-w-0">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-[#D97706]" />
                    <span className="truncate">
                      检测到并发修改冲突：{master ? master.name : conflict.name}
                    </span>
                  </div>
                  <span className="text-[11.5px] text-[#B45309] tabular-nums whitespace-nowrap">
                    发生于 {formatRelativeTime(conflict.createdAt)}
                  </span>
                </div>

                {/* Side-by-side comparison */}
                <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-black/[0.07]">
                  {/* Primary Master Version */}
                  <div className="p-5">
                    <div className="text-[11.5px] font-semibold text-[#007AFF] mb-2">
                      主服务器当前版本
                    </div>
                    {master ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onSelectFile(master)}
                          className="text-[13.5px] font-medium text-[#1D1D1F] hover:text-[#007AFF] text-left break-all cursor-pointer"
                        >
                          {master.name}
                        </button>
                        <dl className="mt-3 divide-y divide-black/[0.05] text-[12px]">
                          <div className="py-1.5 flex justify-between">
                            <dt className="text-[#86868B]">来源电脑</dt>
                            <dd className="text-[#1D1D1F]">{master.originDeviceName}</dd>
                          </div>
                          <div className="py-1.5 flex justify-between">
                            <dt className="text-[#86868B]">文件体积</dt>
                            <dd className="font-mono tabular-nums text-[#1D1D1F]">
                              {formatBytes(master.sizeBytes)}
                            </dd>
                          </div>
                          <div className="py-1.5 flex justify-between">
                            <dt className="text-[#86868B]">SHA-256</dt>
                            <dd className="font-mono text-[#6E6E73]">
                              {formatShortHash(master.fileHash)}
                            </dd>
                          </div>
                          <div className="py-1.5 flex justify-between">
                            <dt className="text-[#86868B]">更新时间</dt>
                            <dd className="tabular-nums text-[#6E6E73]">
                              {formatRelativeTime(master.updatedAt)}
                            </dd>
                          </div>
                        </dl>
                      </>
                    ) : (
                      <p className="text-[12.5px] text-[#86868B]">主文件已被移除</p>
                    )}
                  </div>

                  {/* Conflict Copy */}
                  <div className="p-5 bg-[#FAFAFC]/70">
                    <div className="text-[11.5px] font-semibold text-[#D97706] mb-2">
                      冲突保留副本（.sync-conflict）
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectFile(conflict)}
                      className="text-[13.5px] font-medium text-[#1D1D1F] hover:text-[#007AFF] text-left break-all cursor-pointer"
                    >
                      {conflict.name}
                    </button>
                    <dl className="mt-3 divide-y divide-black/[0.05] text-[12px]">
                      <div className="py-1.5 flex justify-between">
                        <dt className="text-[#86868B]">产生电脑</dt>
                        <dd className="text-[#1D1D1F]">{conflict.originDeviceName}</dd>
                      </div>
                      <div className="py-1.5 flex justify-between">
                        <dt className="text-[#86868B]">文件体积</dt>
                        <dd className="font-mono tabular-nums text-[#1D1D1F]">
                          {formatBytes(conflict.sizeBytes)}
                        </dd>
                      </div>
                      <div className="py-1.5 flex justify-between">
                        <dt className="text-[#86868B]">SHA-256</dt>
                        <dd className="font-mono text-[#6E6E73]">
                          {formatShortHash(conflict.fileHash)}
                        </dd>
                      </div>
                      <div className="py-1.5 flex justify-between">
                        <dt className="text-[#86868B]">提交时间</dt>
                        <dd className="tabular-nums text-[#6E6E73]">
                          {formatRelativeTime(conflict.updatedAt)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>

                {/* Action Footer */}
                <div className="px-5 py-3 border-t border-black/[0.07] bg-[#FBFBFD] flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => onResolveConflict(conflict.id, 'keep_master')}
                    className="h-[30px] px-3 rounded-[7px] border border-black/[0.11] bg-white hover:bg-[#F5F5F7] text-[12px] font-medium text-[#1D1D1F] inline-flex items-center gap-1.5 shadow-[0_0.5px_1px_rgba(0,0,0,0.04)] cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A]" />
                    <span>保留主服版本（清理冲突）</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onResolveConflict(conflict.id, 'keep_both')}
                    className="h-[30px] px-3 rounded-[7px] border border-black/[0.11] bg-white hover:bg-[#F5F5F7] text-[12px] font-medium text-[#1D1D1F] inline-flex items-center gap-1.5 shadow-[0_0.5px_1px_rgba(0,0,0,0.04)] cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 text-[#6E6E73]" />
                    <span>双方保留（转为独立文件）</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onResolveConflict(conflict.id, 'use_conflict')}
                    className="h-[30px] px-3 rounded-[7px] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] hover:from-[#0E7DF7] hover:to-[#006BE0] text-[12px] font-medium text-white inline-flex items-center gap-1.5 shadow-[0_1px_2px_rgba(0,122,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.25)] cursor-pointer"
                  >
                    <GitMerge className="w-3.5 h-3.5" />
                    <span>采用冲突版本覆盖主服</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

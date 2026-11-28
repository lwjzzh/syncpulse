import {
  Activity,
  AlertTriangle,
  FileText,
  Film,
  Folder,
  FolderOpen,
  HardDrive,
  Monitor,
  Server,
} from 'lucide-react';
import type { DeviceNode, StorageSummary, SyncFolder } from '../shared/types';
import { formatBytes } from '../lib/format';

export type NavSection =
  | 'all'
  | 'videos'
  | 'documents'
  | 'conflicts'
  | 'transfers'
  | 'storage'
  | 'devices';

interface SidebarProps {
  activeSection: NavSection;
  selectedFolderId: string | null;
  onSelectSection: (section: NavSection) => void;
  onSelectFolder: (folderId: string) => void;
  counts: {
    all: number;
    videos: number;
    documents: number;
    conflicts: number;
    activeTransfers: number;
  };
  devices: DeviceNode[];
  syncFolders: SyncFolder[];
  storage: StorageSummary;
  wsConnected: boolean;
}

export function Sidebar({
  activeSection,
  selectedFolderId,
  onSelectSection,
  onSelectFolder,
  counts,
  devices,
  syncFolders,
  storage,
  wsConnected,
}: SidebarProps) {
  const localPercent = Math.min(
    100,
    Math.round((storage.localUsedBytes / Math.max(1, storage.localCapacityBytes)) * 100)
  );

  const clientDevices = devices.filter((d) => !d.isMaster);

  const navItemClass = (active: boolean) =>
    `w-full flex items-center justify-between px-2.5 py-[6.5px] rounded-[7px] text-[13px] transition-all duration-150 cursor-pointer select-none ${
      active
        ? 'macos-sidebar-active text-white font-medium'
        : 'text-[#1D1D1F] hover:bg-black/[0.045] active:bg-black/[0.07] font-normal'
    }`;

  const iconClass = (active: boolean) =>
    `w-[15px] h-[15px] shrink-0 transition-colors ${active ? 'text-white' : 'text-[#007AFF]'}`;

  const countClass = (active: boolean) =>
    `text-[11px] font-mono tabular-nums ${active ? 'text-white/85' : 'text-[#86868B]'}`;

  const extractLanIp = (raw: string) => {
    const match = raw.match(/\d{1,3}(?:\.\d{1,3}){3}/);
    return match ? match[0] : '局域网';
  };

  return (
    <aside className="w-[248px] shrink-0 h-full bg-[#F3F3F6]/95 backdrop-blur-xl border-r border-black/[0.08] flex flex-col justify-between select-none">
      <div className="flex flex-col min-h-0 flex-1 overflow-y-auto px-3 pt-4 pb-3">
        {/* Authentic macOS Finder Brand Header */}
        <div className="flex items-center justify-between px-2 pb-4 mb-0.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-[8px] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] shadow-[0_1px_3px_rgba(0,122,255,0.3),inset_0_0.5px_0_rgba(255,255,255,0.3)] flex items-center justify-center shrink-0">
              <Server className="w-3.5 h-3.5 text-white" />
            </div>
            <span className="text-[14.5px] font-semibold tracking-[-0.015em] text-[#1D1D1F] truncate">
              云脉同步
            </span>
          </div>
          <span
            className="text-[11px] text-[#86868B] whitespace-nowrap"
            title={wsConnected ? '局域网主服务器实时通道已连接' : '正在重新连接局域网主服务器'}
          >
            {wsConnected ? '局域网在线' : '重连中'}
          </span>
        </div>

        {/* Section 1: 同步空间 */}
        <div className="mb-5">
          <div className="px-2.5 mb-1.5 text-[11px] font-semibold text-[#86868B] tracking-[0.02em]">
            同步空间
          </div>
          <nav className="space-y-0.5">
            <button
              type="button"
              onClick={() => onSelectSection('all')}
              className={navItemClass(activeSection === 'all' && !selectedFolderId)}
            >
              <span className="flex items-center gap-2.5 truncate">
                <FolderOpen className={iconClass(activeSection === 'all' && !selectedFolderId)} />
                <span className="truncate">全部文件</span>
              </span>
              <span className={countClass(activeSection === 'all' && !selectedFolderId)}>{counts.all}</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectSection('videos')}
              className={navItemClass(activeSection === 'videos' && !selectedFolderId)}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Film className={iconClass(activeSection === 'videos' && !selectedFolderId)} />
                <span className="truncate">视频素材库</span>
              </span>
              <span className={countClass(activeSection === 'videos' && !selectedFolderId)}>{counts.videos}</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectSection('documents')}
              className={navItemClass(activeSection === 'documents' && !selectedFolderId)}
            >
              <span className="flex items-center gap-2.5 truncate">
                <FileText className={iconClass(activeSection === 'documents' && !selectedFolderId)} />
                <span className="truncate">办公文档</span>
              </span>
              <span className={countClass(activeSection === 'documents' && !selectedFolderId)}>{counts.documents}</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectSection('conflicts')}
              className={navItemClass(activeSection === 'conflicts')}
            >
              <span className="flex items-center gap-2.5 truncate">
                <AlertTriangle
                  className={`w-[15px] h-[15px] shrink-0 ${
                    activeSection === 'conflicts'
                      ? 'text-white'
                      : counts.conflicts > 0
                        ? 'text-[#D97706]'
                        : 'text-[#86868B]'
                  }`}
                />
                <span className="truncate">冲突与历史版本</span>
              </span>
              <span
                className={`text-[11px] font-mono tabular-nums ${
                  activeSection === 'conflicts'
                    ? 'text-white/90'
                    : counts.conflicts > 0
                      ? 'text-[#D97706] font-semibold'
                      : 'text-[#86868B]'
                }`}
              >
                {counts.conflicts}
              </span>
            </button>
          </nav>
        </div>

        {/* Section 2: 各电脑同步目录（局域网多端互通） */}
        <div className="mb-5 pt-4 border-t border-black/[0.06]">
          <div className="px-2.5 mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[#86868B] tracking-[0.02em]">
              局域网共享目录
            </span>
            <button
              type="button"
              onClick={() => onSelectSection('devices')}
              className="text-[11px] text-[#007AFF] hover:underline cursor-pointer"
            >
              管理
            </button>
          </div>
          <div className="space-y-3">
            {clientDevices.map((dev) => {
              const devFolders = syncFolders.filter((f) => f.deviceId === dev.id);
              return (
                <div key={dev.id}>
                  <div className="px-2.5 py-0.5 flex items-center justify-between text-[11.5px] text-[#6E6E73]">
                    <span className="flex items-center gap-1.5 font-medium text-[#3A3A3C] truncate">
                      <Monitor className="w-3.5 h-3.5 text-[#86868B] shrink-0" />
                      <span className="truncate">{dev.name}</span>
                    </span>
                    <span className="text-[10px] font-mono tabular-nums text-[#9A9AA0] shrink-0 ml-1">
                      {extractLanIp(dev.ipAddress)}
                    </span>
                  </div>

                  {devFolders.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => onSelectSection('devices')}
                      className="w-full text-left pl-7 pr-2.5 py-1 text-[11.5px] text-[#86868B] hover:text-[#007AFF] cursor-pointer"
                    >
                      + 添加同步目录
                    </button>
                  ) : (
                    <div className="mt-0.5 space-y-0.5">
                      {devFolders.map((folder) => {
                        const isActive = activeSection === 'all' && selectedFolderId === folder.id;
                        return (
                          <button
                            key={folder.id}
                            type="button"
                            onClick={() => onSelectFolder(folder.id)}
                            title={`${dev.name} · ${folder.localPath}`}
                            className={`w-full flex items-center justify-between pl-6 pr-2.5 py-[5.5px] rounded-[7px] text-[12.5px] transition-all duration-150 cursor-pointer ${
                              isActive
                                ? 'macos-sidebar-active text-white font-medium'
                                : 'text-[#1D1D1F] hover:bg-black/[0.045]'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <Folder
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isActive ? 'text-white' : 'text-[#007AFF]'
                                }`}
                              />
                              <span className="truncate">{folder.name}</span>
                            </span>
                            <span className={countClass(isActive)}>{folder.fileCount}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Section 3: 传输与管理 */}
        <div className="pt-4 border-t border-black/[0.06]">
          <div className="px-2.5 mb-1.5 text-[11px] font-semibold text-[#86868B] tracking-[0.02em]">
            传输与管理
          </div>
          <nav className="space-y-0.5">
            <button
              type="button"
              onClick={() => onSelectSection('transfers')}
              className={navItemClass(activeSection === 'transfers')}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Activity className={iconClass(activeSection === 'transfers')} />
                <span className="truncate">传输进度仪表板</span>
              </span>
              {counts.activeTransfers > 0 && (
                <span className={countClass(activeSection === 'transfers')}>
                  {counts.activeTransfers}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onSelectSection('storage')}
              className={navItemClass(activeSection === 'storage')}
            >
              <span className="flex items-center gap-2.5 truncate">
                <HardDrive className={iconClass(activeSection === 'storage')} />
                <span className="truncate">存储空间优化</span>
              </span>
              <span className={countClass(activeSection === 'storage')}>
                {storage.placeholderCount > 0 ? `省 ${formatBytes(storage.reclaimedByPlaceholderBytes, 1)}` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSelectSection('devices')}
              className={navItemClass(activeSection === 'devices')}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Monitor className={iconClass(activeSection === 'devices')} />
                <span className="truncate">我的电脑与目录</span>
              </span>
              <span className={countClass(activeSection === 'devices')}>
                {clientDevices.length}台
              </span>
            </button>
          </nav>
        </div>
      </div>

      {/* Bottom Compact Storage Gauge */}
      <div className="px-4 py-3.5 border-t border-black/[0.07] bg-[#EAEAEF]/55">
        <div className="flex items-center justify-between text-[11.5px] mb-1.5">
          <span className="text-[#6E6E73] font-medium">本机已占磁盘</span>
          <span className="font-mono tabular-nums font-medium text-[#1D1D1F]">
            {formatBytes(storage.localUsedBytes, 1)}
          </span>
        </div>
        <div className="h-[5px] w-full bg-black/[0.08] rounded-full overflow-hidden mb-1.5">
          <div
            className="h-full bg-gradient-to-r from-[#007AFF] to-[#3498FF] rounded-full transition-all duration-300"
            style={{ width: `${Math.max(4, localPercent)}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[11px] text-[#86868B] tabular-nums">
          <span>主服 {formatBytes(storage.masterTotalBytes, 1)}</span>
          <span className="text-[#16A34A] font-medium">
            占位省 {formatBytes(storage.reclaimedByPlaceholderBytes, 1)}
          </span>
        </div>
      </div>
    </aside>
  );
}

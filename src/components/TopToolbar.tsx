import { ChevronRight, FolderInput, LayoutGrid, List, Search, Upload, X } from 'lucide-react';
import type { DeviceNode, SyncFolder } from '../shared/types';
import type { NavSection } from './Sidebar';

export type ViewMode = 'grid' | 'list';

interface TopToolbarProps {
  activeSection: NavSection;
  selectedFolder: SyncFolder | null;
  onClearFolder: () => void;
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  devices: DeviceNode[];
  activeDeviceId: string;
  onChangeActiveDevice: (id: string) => void;
  onTriggerFileUpload: () => void;
  onTriggerFolderUpload: () => void;
}

const SECTION_LABELS: Record<NavSection, string> = {
  all: '全部文件',
  videos: '视频素材库',
  documents: '办公文档',
  conflicts: '冲突与历史版本',
  transfers: '传输进度仪表板',
  storage: '存储空间优化',
  devices: '我的电脑与同步目录',
};

export function TopToolbar({
  activeSection,
  selectedFolder,
  onClearFolder,
  viewMode,
  onChangeViewMode,
  searchQuery,
  onSearchChange,
  devices,
  activeDeviceId,
  onChangeActiveDevice,
  onTriggerFileUpload,
  onTriggerFolderUpload,
}: TopToolbarProps) {
  const isFileBrowser =
    activeSection === 'all' || activeSection === 'videos' || activeSection === 'documents';
  const clientDevices = devices.filter((d) => !d.isMaster);

  return (
    <header className="h-[52px] shrink-0 px-5 bg-[#FBFBFD]/92 backdrop-blur-xl border-b border-black/[0.08] flex items-center justify-between gap-4 select-none">
      {/* Left: Authentic macOS Finder Breadcrumb + Current PC */}
      <div className="flex items-center gap-3.5 min-w-0">
        <div className="flex items-center gap-1.5 text-[13.5px] min-w-0">
          <button
            type="button"
            onClick={onClearFolder}
            className="text-[#6E6E73] hover:text-[#1D1D1F] transition-colors whitespace-nowrap cursor-pointer"
          >
            局域网同步空间
          </button>
          <ChevronRight className="w-3.5 h-3.5 text-[#AEAEB2] shrink-0" aria-hidden="true" />
          {selectedFolder && isFileBrowser ? (
            <div className="flex items-center gap-1.5 min-w-0" title={`原始路径：${selectedFolder.localPath}`}>
              <span className="text-[#6E6E73] whitespace-nowrap">{selectedFolder.deviceName}</span>
              <ChevronRight className="w-3.5 h-3.5 text-[#AEAEB2] shrink-0" aria-hidden="true" />
              <h1 className="font-semibold text-[#1D1D1F] truncate tracking-[-0.01em]">
                {selectedFolder.name}
              </h1>
            </div>
          ) : (
            <h1 className="font-semibold text-[#1D1D1F] truncate tracking-[-0.01em]">
              {SECTION_LABELS[activeSection]}
            </h1>
          )}
        </div>

        {clientDevices.length > 0 && (
          <div className="hidden xl:flex items-center gap-1.5 pl-3.5 border-l border-black/[0.08]">
            <label htmlFor="active-device-select" className="text-[12px] text-[#86868B] whitespace-nowrap">
              当前本机
            </label>
            <select
              id="active-device-select"
              value={activeDeviceId}
              onChange={(e) => onChangeActiveDevice(e.target.value)}
              className="text-[12.5px] font-medium text-[#1D1D1F] bg-transparent hover:bg-black/[0.045] rounded-md px-2 py-1 transition-colors focus:outline-none focus:ring-2 focus:ring-[#007AFF]/25 cursor-pointer"
            >
              {clientDevices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Right: Search, macOS Segmented View Switcher, Primary Actions */}
      <div className="flex items-center gap-2.5 shrink-0">
        {isFileBrowser && (
          <>
            <div className="relative w-52">
              <Search className="w-3.5 h-3.5 text-[#86868B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="搜索文件、目录或电脑"
                className="w-full h-[30px] pl-8 pr-7 text-[12.5px] bg-black/[0.045] hover:bg-black/[0.06] focus:bg-white border border-transparent focus:border-[#007AFF]/50 rounded-[7px] text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none focus:ring-3 focus:ring-[#007AFF]/15 transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#86868B] hover:text-[#1D1D1F] cursor-pointer"
                  aria-label="清空搜索"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Authentic macOS Segmented Control: 大图标 | 详细列表 */}
            <div
              className="flex items-center p-[2px] macos-segmented rounded-[8px]"
              role="group"
              aria-label="视图切换"
            >
              <button
                type="button"
                onClick={() => onChangeViewMode('grid')}
                className={`flex items-center gap-1.5 px-2.5 py-[4px] text-[12px] font-medium rounded-[6px] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'grid'
                    ? 'macos-segmented-active text-[#1D1D1F]'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>大图标</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeViewMode('list')}
                className={`flex items-center gap-1.5 px-2.5 py-[4px] text-[12px] font-medium rounded-[6px] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'list'
                    ? 'macos-segmented-active text-[#1D1D1F]'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>详细列表</span>
              </button>
            </div>
          </>
        )}

        <button
          type="button"
          onClick={onTriggerFolderUpload}
          className="h-[30px] px-3 rounded-[7px] border border-black/[0.11] bg-white hover:bg-[#F5F5F7] active:bg-[#EBEBF0] text-[#1D1D1F] text-[12.5px] font-medium shadow-[0_1px_1.5px_rgba(0,0,0,0.03)] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FolderInput className="w-3.5 h-3.5 text-[#6E6E73]" />
          <span>目录同步</span>
        </button>

        <button
          type="button"
          onClick={onTriggerFileUpload}
          className="h-[30px] px-3.5 rounded-[7px] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] hover:from-[#0C7DFF] hover:to-[#0068DA] text-white text-[12.5px] font-medium shadow-[0_1px_2px_rgba(0,122,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.25)] flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>{selectedFolder && isFileBrowser ? '上传到此目录' : '上传文件'}</span>
        </button>
      </div>
    </header>
  );
}

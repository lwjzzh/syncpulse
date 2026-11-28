import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Folder,
  FolderOpen,
  FolderPlus,
  KeyRound,
  Laptop,
  Lock,
  Monitor,
  Pencil,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { DeviceNode, LinkMode, SyncFolder, SyncSettings } from '../shared/types';
import { formatBytes, formatRelativeTime } from '../lib/format';

interface AgentBundleData {
  agentScript: string;
  powershellLauncher: string;
  taskInstallerBat: string;
  stignoreFile: string;
}

interface PairingCodeInfo {
  code: string;
  expiresAt: string;
  deviceId: string;
}

interface DevicesAndAgentViewProps {
  devices: DeviceNode[];
  syncFolders: SyncFolder[];
  settings: SyncSettings;
  authToken: string;
  onAddDevice: (payload: {
    name: string;
    syncPath: string;
    os: string;
    networkMode: LinkMode;
  }) => Promise<{ device: DeviceNode; plainToken: string } | null>;
  onUpdateDevice: (
    deviceId: string,
    patch: { name?: string; syncPath?: string; networkMode?: LinkMode }
  ) => Promise<void>;
  onDeleteDevice: (deviceId: string) => Promise<void>;
  onRotateDeviceToken: (deviceId: string) => Promise<string | null>;
  onAddSyncFolder: (payload: {
    deviceId: string;
    name: string;
    localPath: string;
    syncMode: 'bidirectional' | 'smart_placeholder';
  }) => Promise<boolean>;
  onUpdateSyncFolder: (
    folderId: string,
    patch: { name?: string; localPath?: string; syncMode?: 'bidirectional' | 'smart_placeholder' }
  ) => Promise<void>;
  onDeleteSyncFolder: (folderId: string) => Promise<void>;
  onOpenSyncFolder: (folderId: string) => void;
  onRequestPairingCode: (deviceId: string) => Promise<PairingCodeInfo | null>;
  onRedeemPairingCode: (code: string) => Promise<{ ok: boolean; deviceName?: string; error?: string }>;
  onSaveSettings: (patch: Partial<SyncSettings>) => void;
  onSavePasscode: (passcode: string) => Promise<{ ok: boolean; error?: string }>;
}

type ScriptTab = 'agent' | 'ps1' | 'bat' | 'stignore';

const DEFAULT_IGNORE_RULES = [
  '~$*',
  '*.tmp',
  '*.part',
  '.DS_Store',
  'Thumbs.db',
  'desktop.ini',
  'Adobe Premiere Pro Auto-Save',
  'CacheClip',
].join('\n');

function suggestNextComputerName(clientDevices: DeviceNode[]): string {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const existingNames = new Set(clientDevices.map((d) => d.name.trim()));
  for (const ch of letters) {
    const candidate = `电脑${ch}`;
    if (!existingNames.has(candidate)) return candidate;
  }
  return `电脑${clientDevices.length + 1}`;
}

export function DevicesAndAgentView({
  devices,
  syncFolders,
  settings,
  authToken,
  onAddDevice,
  onUpdateDevice,
  onDeleteDevice,
  onRotateDeviceToken,
  onAddSyncFolder,
  onUpdateSyncFolder,
  onDeleteSyncFolder,
  onOpenSyncFolder,
  onRequestPairingCode,
  onRedeemPairingCode,
  onSaveSettings,
  onSavePasscode,
}: DevicesAndAgentViewProps) {
  const masterDevice = useMemo(() => devices.find((d) => d.isMaster) || null, [devices]);
  const clientDevices = useMemo(() => devices.filter((d) => !d.isMaster), [devices]);

  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(clientDevices[0]?.id || '');

  // Add new computer form (pure LAN)
  const [showAddComputer, setShowAddComputer] = useState(false);
  const [newPcName, setNewPcName] = useState('');
  const [newPcPath, setNewPcPath] = useState('D:\\SyncSpace');
  const [newPcTier, setNewPcTier] = useState<'1g' | '2.5g'>('1g');

  // Rename computer inline
  const [renamingDeviceId, setRenamingDeviceId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // Add folder inline per computer
  const [addingFolderForDevice, setAddingFolderForDevice] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderPath, setNewFolderPath] = useState('');
  const [newFolderMode, setNewFolderMode] = useState<'bidirectional' | 'smart_placeholder'>('bidirectional');

  // Edit folder path inline
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editFolderName, setEditFolderName] = useState('');
  const [editFolderPath, setEditFolderPath] = useState('');

  // Novice 3-step onboarding: pairing code + one-click installer
  const [pairingInfo, setPairingInfo] = useState<PairingCodeInfo | null>(null);
  const [pairingLoading, setPairingLoading] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [pairCodeInput, setPairCodeInput] = useState('');
  const [pairFeedback, setPairFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Collapsed Advanced Script Drawer (closed by default for beginners)
  const [showAdvancedScripts, setShowAdvancedScripts] = useState(false);
  const [activeTab, setActiveTab] = useState<ScriptTab>('agent');
  const [bundle, setBundle] = useState<AgentBundleData | null>(null);
  const [bundleError, setBundleError] = useState<string | null>(null);
  const [copiedScript, setCopiedScript] = useState(false);
  const [revealedToken, setRevealedToken] = useState<{ deviceId: string; token: string } | null>(null);

  // Master URL + Passcode settings
  const [masterLanUrl, setMasterLanUrl] = useState(settings.masterLanUrl);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcodeMessage, setPasscodeMessage] = useState('');

  useEffect(() => {
    setMasterLanUrl(settings.masterLanUrl);
  }, [settings.masterLanUrl]);

  useEffect(() => {
    if ((!selectedDeviceId || !clientDevices.some((d) => d.id === selectedDeviceId)) && clientDevices[0]) {
      setSelectedDeviceId(clientDevices[0].id);
    }
  }, [clientDevices, selectedDeviceId]);

  const selectedDevice = useMemo(
    () => clientDevices.find((d) => d.id === selectedDeviceId) || clientDevices[0] || null,
    [clientDevices, selectedDeviceId]
  );

  // Generate pairing code when user switches target computer in the onboarding panel
  const fetchPairingCode = useCallback(
    async (devId: string) => {
      if (!devId) return;
      setPairingLoading(true);
      try {
        const res = await onRequestPairingCode(devId);
        if (res) setPairingInfo(res);
      } finally {
        setPairingLoading(false);
      }
    },
    [onRequestPairingCode]
  );

  useEffect(() => {
    if (selectedDeviceId) {
      fetchPairingCode(selectedDeviceId);
    }
  }, [selectedDeviceId, fetchPairingCode]);

  // Only fetch raw scripts when the user explicitly opens "高级开发者选项"
  const loadAdvancedBundle = useCallback(async () => {
    if (!selectedDeviceId || !showAdvancedScripts) return;
    setBundleError(null);
    try {
      const res = await fetch(`/api/devices/${selectedDeviceId}/agent-bundle`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) {
        setBundleError('会话已刷新，请点击重新加载脚本');
        return;
      }
      const data = (await res.json()) as { bundle?: AgentBundleData };
      if (data.bundle) {
        setBundle(data.bundle);
      }
    } catch {
      setBundleError('无法连接主服务器，请重试');
    }
  }, [selectedDeviceId, showAdvancedScripts, authToken]);

  useEffect(() => {
    loadAdvancedBundle();
  }, [loadAdvancedBundle, revealedToken, settings.masterLanUrl]);

  const copyText = async (text: string, onDone: () => void) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
    }
    onDone();
  };

  const handleDownloadQuickInstaller = () => {
    if (!selectedDevice) return;
    const url = `/api/devices/${selectedDevice.id}/quick-installer?token=${encodeURIComponent(authToken)}`;
    const link = document.createElement('a');
    link.href = url;
    link.download = '';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleDownloadRawScript = (fileKey: ScriptTab) => {
    if (!selectedDevice) return;
    const url = `/api/devices/${selectedDevice.id}/agent-bundle?file=${fileKey}&token=${encodeURIComponent(authToken)}`;
    const link = document.createElement('a');
    link.href = url;
    link.download = '';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleCreateComputer = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = newPcName.trim() || suggestNextComputerName(clientDevices);
    const res = await onAddDevice({
      name: finalName,
      syncPath: newPcPath.trim() || 'D:\\SyncSpace',
      os: newPcTier === '2.5g' ? 'Windows 11 (2.5G 局域网)' : 'Windows 11 (千兆局域网)',
      networkMode: 'lan',
    });
    if (res) {
      setSelectedDeviceId(res.device.id);
      setRevealedToken({ deviceId: res.device.id, token: res.plainToken });
      setNewPcName('');
      setNewPcPath('D:\\SyncSpace');
      setShowAddComputer(false);
    }
  };

  const handleCreateFolder = async (e: React.FormEvent, deviceId: string) => {
    e.preventDefault();
    if (!newFolderName.trim() || !newFolderPath.trim()) return;
    const ok = await onAddSyncFolder({
      deviceId,
      name: newFolderName.trim(),
      localPath: newFolderPath.trim(),
      syncMode: newFolderMode,
    });
    if (ok) {
      setAddingFolderForDevice(null);
      setNewFolderName('');
      setNewFolderPath('');
      setNewFolderMode('bidirectional');
    }
  };

  const handleUpdatePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    const result = await onSavePasscode(passcodeInput);
    if (result.ok) {
      setPasscodeMessage(passcodeInput.trim() ? '个人访问口令已生效' : '已关闭控制台口令保护');
      setPasscodeInput('');
    } else {
      setPasscodeMessage(result.error || '更新失败');
    }
    window.setTimeout(() => setPasscodeMessage(''), 3000);
  };

  const autoIgnoreEnabled = Boolean(settings.globalIgnorePatterns && settings.globalIgnorePatterns.trim().length > 0);
  const lanPriorityEnabled = settings.defaultLinkMode === 'lan';

  const currentScriptText = bundle
    ? activeTab === 'agent'
      ? bundle.agentScript
      : activeTab === 'ps1'
        ? bundle.powershellLauncher
        : activeTab === 'bat'
          ? bundle.taskInstallerBat
          : bundle.stignoreFile
    : '';

  return (
    <div className="p-6 max-w-[1200px] mx-auto space-y-5">
      {/* Section 1: Cross-Device Shared Sync Folders (电脑A / 电脑B / 电脑C 互通目录) */}
      <section className="macos-surface rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-black/[0.07] bg-[#FBFBFD] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">
              局域网电脑与共享同步目录
            </h2>
            <p className="text-[12px] text-[#6E6E73] mt-0.5">
              在任意局域网电脑添加同步目录后，其他所有电脑打开本软件都会自动显示该目录及里面的文件，双向互通。
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setNewPcName(suggestNextComputerName(clientDevices));
              setShowAddComputer((v) => !v);
            }}
            className="h-[30px] px-3.5 rounded-[7px] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] hover:from-[#0E7DF7] hover:to-[#006BE0] text-white text-[12px] font-medium inline-flex items-center gap-1.5 shadow-[0_1px_2px_rgba(0,122,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.25)] transition-all cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>添加局域网电脑</span>
          </button>
        </div>

        {/* Inline Add New Computer Form (Pure LAN) */}
        {showAddComputer && (
          <form
            onSubmit={handleCreateComputer}
            className="px-5 py-4 bg-[#F5F5F7]/80 border-b border-black/[0.07] grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-[11.5px] text-[#6E6E73] mb-1">电脑名称</label>
              <input
                type="text"
                required
                value={newPcName}
                onChange={(e) => setNewPcName(e.target.value)}
                placeholder="例如：电脑D"
                className="w-full h-8.5 px-2.5 text-[12.5px] bg-white border border-black/[0.12] rounded-[7px] focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/15"
              />
            </div>
            <div>
              <label className="block text-[11.5px] text-[#6E6E73] mb-1">首个同步目录路径</label>
              <input
                type="text"
                required
                value={newPcPath}
                onChange={(e) => setNewPcPath(e.target.value)}
                placeholder="D:\SyncSpace"
                className="w-full h-8.5 px-2.5 font-mono text-[12px] bg-white border border-black/[0.12] rounded-[7px] focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/15"
              />
            </div>
            <div>
              <label className="block text-[11.5px] text-[#6E6E73] mb-1">局域网接入速率</label>
              <select
                value={newPcTier}
                onChange={(e) => setNewPcTier(e.target.value as '1g' | '2.5g')}
                className="w-full h-8.5 px-2.5 text-[12.5px] bg-white border border-black/[0.12] rounded-[7px] focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/15"
              >
                <option value="1g">千兆局域网 (1 Gbps)</option>
                <option value="2.5g">2.5G 高速局域网</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 h-8.5 rounded-[7px] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] hover:from-[#0E7DF7] hover:to-[#006BE0] text-white text-[12.5px] font-medium shadow-[0_1px_2px_rgba(0,122,255,0.25)] cursor-pointer"
              >
                添加电脑
              </button>
              <button
                type="button"
                onClick={() => setShowAddComputer(false)}
                className="h-8.5 px-3 rounded-[7px] border border-black/[0.11] bg-white hover:bg-[#F5F5F7] text-[12px] text-[#6E6E73] cursor-pointer"
              >
                取消
              </button>
            </div>
          </form>
        )}

        {/* Client Computers + Their Shared Folders */}
        <div className="divide-y divide-black/[0.06]">
          {clientDevices.map((dev) => {
            const Icon = dev.name.includes('B') ? Laptop : Monitor;
            const devFolders = syncFolders.filter((f) => f.deviceId === dev.id);
            const isAddingFolder = addingFolderForDevice === dev.id;
            const isRenaming = renamingDeviceId === dev.id;
            const isSelectedForSetup = selectedDevice?.id === dev.id;
            const lanIpLabel = dev.ipAddress.match(/\d+\.\d+\.\d+\.\d+/)?.[0] || '局域网直连';

            return (
              <div key={dev.id} className="p-5">
                {/* Computer Header Row */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-[9px] bg-[#F5F5F7] border border-black/[0.07] flex items-center justify-center text-[#1D1D1F] shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      {isRenaming ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={renameValue}
                            onChange={(e) => setRenameValue(e.target.value)}
                            className="h-7 px-2 text-[13px] font-medium border border-[#007AFF] rounded-[6px] w-40 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              if (renameValue.trim()) {
                                await onUpdateDevice(dev.id, { name: renameValue.trim() });
                              }
                              setRenamingDeviceId(null);
                            }}
                            className="px-2.5 py-1 rounded-[6px] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] text-white text-[11.5px] cursor-pointer"
                          >
                            保存
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingDeviceId(null)}
                            className="px-2 py-1 text-[11.5px] text-[#6E6E73] cursor-pointer"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-[14px] font-semibold text-[#1D1D1F]">{dev.name}</h3>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingDeviceId(dev.id);
                              setRenameValue(dev.name);
                            }}
                            className="p-1 rounded-[5px] text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.05] cursor-pointer"
                            title="重命名电脑"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <span className="text-[11.5px] font-medium text-[#16A34A]">在线</span>
                          <span className="text-[11.5px] text-[#86868B] font-mono tabular-nums">
                            · {lanIpLabel}
                          </span>
                          <span className="text-[11.5px] text-[#86868B]">
                            · 最近活跃 {formatRelativeTime(dev.lastSeenAt)}
                          </span>
                        </div>
                      )}
                      <div className="text-[12px] text-[#86868B] mt-0.5 tabular-nums">
                        已共享 {devFolders.length} 个目录给局域网内所有电脑查看与同步
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setAddingFolderForDevice(isAddingFolder ? null : dev.id);
                        setNewFolderName('');
                        setNewFolderPath(dev.syncPath ? `${dev.syncPath.replace(/[\\/]+$/, '')}\\新同步目录` : 'D:\\SyncSpace\\新目录');
                      }}
                      className="h-8 px-3 rounded-lg border border-[#D2D2D7] bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <FolderPlus className="w-3.5 h-3.5 text-[#007AFF]" />
                      <span>添加同步目录</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedDeviceId(dev.id)}
                      className={`h-8 px-3 rounded-lg text-[12px] font-medium cursor-pointer ${
                        isSelectedForSetup
                          ? 'bg-[#007AFF]/10 text-[#007AFF]'
                          : 'border border-[#D2D2D7] bg-white hover:bg-[#F5F5F7] text-[#1D1D1F]'
                      }`}
                    >
                      {isSelectedForSetup ? '当前配置对象' : '接入此电脑'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteDevice(dev.id)}
                      className="p-1.5 rounded-lg text-[#86868B] hover:text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                      title="移除该电脑"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Inline Add Sync Folder Form for this computer */}
                {isAddingFolder && (
                  <form
                    onSubmit={(e) => handleCreateFolder(e, dev.id)}
                    className="mt-3.5 p-3.5 rounded-lg bg-[#F5F5F7] border border-[#E5E5EA] grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
                  >
                    <div>
                      <label className="block text-[11.5px] text-[#6E6E73] mb-1">目录名称（其他电脑看到的名称）</label>
                      <input
                        type="text"
                        required
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        placeholder="如：工作文档、素材备份"
                        className="w-full h-8 px-2.5 text-[12.5px] bg-white border border-[#D2D2D7] rounded-lg focus:outline-none focus:border-[#007AFF]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11.5px] text-[#6E6E73] mb-1">{dev.name}上的本地文件夹路径</label>
                      <input
                        type="text"
                        required
                        value={newFolderPath}
                        onChange={(e) => setNewFolderPath(e.target.value)}
                        placeholder="D:\WorkDocs"
                        className="w-full h-8 px-2.5 font-mono text-[12px] bg-white border border-[#D2D2D7] rounded-lg focus:outline-none focus:border-[#007AFF]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11.5px] text-[#6E6E73] mb-1">同步方式</label>
                      <select
                        value={newFolderMode}
                        onChange={(e) =>
                          setNewFolderMode(e.target.value as 'bidirectional' | 'smart_placeholder')
                        }
                        className="w-full h-8 px-2.5 text-[12.5px] bg-white border border-[#D2D2D7] rounded-lg focus:outline-none focus:border-[#007AFF]"
                      >
                        <option value="bidirectional">双向全量同步（常用文件）</option>
                        <option value="smart_placeholder">按需省空间占位（大视频推荐）</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        className="flex-1 h-8 rounded-lg bg-[#007AFF] hover:bg-[#0066D6] text-white text-[12px] font-medium cursor-pointer"
                      >
                        确认添加
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingFolderForDevice(null)}
                        className="h-8 px-2.5 rounded-lg border border-[#D2D2D7] bg-white text-[12px] text-[#6E6E73] cursor-pointer"
                      >
                        取消
                      </button>
                    </div>
                  </form>
                )}

                {/* Shared Folders List under this computer */}
                <div className="mt-3.5 pl-0 sm:pl-12">
                  {devFolders.length === 0 ? (
                    <div className="py-3 px-3.5 rounded-lg border border-dashed border-[#D2D2D7] text-[12px] text-[#86868B] flex items-center justify-between">
                      <span>{dev.name} 暂未设置同步目录</span>
                      <button
                        type="button"
                        onClick={() => {
                          setAddingFolderForDevice(dev.id);
                          setNewFolderName('常用资料');
                          setNewFolderPath(dev.syncPath || 'D:\\SyncSpace');
                        }}
                        className="text-[#007AFF] hover:underline font-medium cursor-pointer"
                      >
                        立即添加一个
                      </button>
                    </div>
                  ) : (
                    <div className="border border-[#E5E5EA] rounded-lg divide-y divide-[#F0F0F3] bg-[#FBFBFD]">
                      {devFolders.map((folder) => {
                        const isEditingFolder = editingFolderId === folder.id;
                        return (
                          <div
                            key={folder.id}
                            className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 hover:bg-white transition-colors"
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <Folder className="w-4 h-4 text-[#007AFF] shrink-0" />
                              {isEditingFolder ? (
                                <div className="flex flex-wrap items-center gap-2 flex-1">
                                  <input
                                    type="text"
                                    value={editFolderName}
                                    onChange={(e) => setEditFolderName(e.target.value)}
                                    className="h-7 px-2 text-[12.5px] border border-[#007AFF] rounded-md w-36 bg-white focus:outline-none"
                                  />
                                  <input
                                    type="text"
                                    value={editFolderPath}
                                    onChange={(e) => setEditFolderPath(e.target.value)}
                                    className="h-7 px-2 font-mono text-[12px] border border-[#007AFF] rounded-md w-56 bg-white focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await onUpdateSyncFolder(folder.id, {
                                        name: editFolderName.trim() || folder.name,
                                        localPath: editFolderPath.trim() || folder.localPath,
                                      });
                                      setEditingFolderId(null);
                                    }}
                                    className="px-2.5 py-1 rounded-md bg-[#007AFF] text-white text-[11.5px] cursor-pointer"
                                  >
                                    保存
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingFolderId(null)}
                                    className="px-2 py-1 text-[11.5px] text-[#6E6E73] cursor-pointer"
                                  >
                                    取消
                                  </button>
                                </div>
                              ) : (
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="text-[13px] font-medium text-[#1D1D1F] truncate">
                                      {folder.name}
                                    </span>
                                    <span className="text-[11px] text-[#86868B] tabular-nums whitespace-nowrap">
                                      {folder.fileCount} 个文件 · {formatBytes(folder.totalBytes, 1)}
                                    </span>
                                  </div>
                                  <div className="text-[11.5px] font-mono text-[#6E6E73] truncate mt-0.5">
                                    {folder.localPath}
                                  </div>
                                </div>
                              )}
                            </div>

                            {!isEditingFolder && (
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => onOpenSyncFolder(folder.id)}
                                  className="h-7 px-2.5 rounded-md bg-[#007AFF] hover:bg-[#0066D6] text-white text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                >
                                  <FolderOpen className="w-3.5 h-3.5" />
                                  <span>打开查看文件</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateSyncFolder(folder.id, {
                                      syncMode:
                                        folder.syncMode === 'bidirectional'
                                          ? 'smart_placeholder'
                                          : 'bidirectional',
                                    })
                                  }
                                  className="h-7 px-2.5 rounded-md border border-[#D2D2D7] bg-white hover:bg-[#F5F5F7] text-[11.5px] text-[#1D1D1F] cursor-pointer whitespace-nowrap"
                                  title="点击切换同步方式"
                                >
                                  {folder.syncMode === 'bidirectional' ? '双向全量同步' : '省空间占位'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingFolderId(folder.id);
                                    setEditFolderName(folder.name);
                                    setEditFolderPath(folder.localPath);
                                  }}
                                  className="h-7 px-2 rounded-md border border-[#D2D2D7] bg-white hover:bg-[#F5F5F7] text-[11.5px] text-[#6E6E73] cursor-pointer"
                                >
                                  修改
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteSyncFolder(folder.id)}
                                  className="p-1 rounded-md text-[#86868B] hover:text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                                  title="取消同步此目录"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Compact Master Server Footer Strip */}
        {masterDevice && (
          <div className="px-5 py-3 bg-[#FBFBFD] border-t border-black/[0.07] flex flex-wrap items-center justify-between gap-3 text-[12px] text-[#6E6E73]">
            <div className="flex items-center gap-2 min-w-0">
              <Server className="w-3.5 h-3.5 text-[#1D1D1F] shrink-0" />
              <span className="font-medium text-[#1D1D1F]">{masterDevice.name}</span>
              <span className="text-[#16A34A]">运行正常</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono truncate">{masterDevice.syncPath}</span>
            </div>
            <span className="text-[11.5px] text-[#86868B]">
              局域网内自动汇总并保存所有电脑的共享目录与历史版本
            </span>
          </div>
        )}
      </section>

      {/* Section 2: Zero-Script Novice 3-Step Onboarding */}
      <section className="macos-surface rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-black/[0.07] bg-[#FBFBFD] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-[#007AFF] shrink-0" />
            <div>
              <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">
                局域网新电脑 3 步懒人接入（免写脚本，双击即用）
              </h2>
              <p className="text-[12px] text-[#6E6E73] mt-0.5">
                不需要懂命令或手改配置文件，选好要接入的局域网 Windows 电脑后，下载安装包双击即可自动后台同步。
              </p>
            </div>
          </div>

          {clientDevices.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="onboarding-device-select" className="text-[12px] text-[#6E6E73]">
                选择要接入的电脑
              </label>
              <select
                id="onboarding-device-select"
                value={selectedDevice?.id || ''}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                className="h-8 px-2.5 text-[12.5px] font-medium bg-white border border-black/[0.11] rounded-[7px] text-[#1D1D1F] focus:outline-none focus:border-[#007AFF] shadow-[0_0.5px_1px_rgba(0,0,0,0.04)] cursor-pointer"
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

        {/* 3 Clean Horizontal Steps */}
        <div className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-black/[0.07]">
          {/* Step 1: One-click installer */}
          <div className="p-5 flex flex-col justify-between gap-4">
            <div>
              <div className="text-[11.5px] font-semibold text-[#007AFF] mb-1">第 1 步 · 一键安装</div>
              <h3 className="text-[14px] font-semibold text-[#1D1D1F]">
                下载 {selectedDevice?.name || '本机'} 专属安装程序
              </h3>
              <p className="text-[12px] text-[#6E6E73] mt-1 leading-relaxed">
                已自动打包局域网主服务器地址、身份密钥和开机自启配置。下载到 Windows 电脑后，直接双击运行即可完成全部设置。
              </p>
            </div>
            <div>
              <button
                type="button"
                disabled={!selectedDevice}
                onClick={handleDownloadQuickInstaller}
                className="w-full h-9 px-4 rounded-[8px] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] hover:from-[#0E7DF7] hover:to-[#006BE0] text-white text-[12.5px] font-medium inline-flex items-center justify-center gap-2 shadow-[0_1px_2px_rgba(0,122,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.25)] transition-all cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>下载 Windows 一键安装程序 (.cmd)</span>
              </button>
              <p className="text-[11px] text-[#86868B] mt-2 text-center">
                适用 Windows 10 / 11 · 也可配合 Tauri 2 打包为独立桌面端
              </p>
            </div>
          </div>

          {/* Step 2: 6-digit LAN pairing code */}
          <div className="p-5 flex flex-col justify-between gap-4">
            <div>
              <div className="text-[11.5px] font-semibold text-[#007AFF] mb-1">第 2 步 · 快速配对</div>
              <h3 className="text-[14px] font-semibold text-[#1D1D1F]">6 位局域网快捷配对码</h3>
              <p className="text-[12px] text-[#6E6E73] mt-1 leading-relaxed">
                在另一台电脑打开桌面端时，也可直接输入下方 6 位数字配对码绑定为「{selectedDevice?.name || '本机'}」，免输复杂密钥。
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-[#F5F5F7] border border-[#E5E5EA]">
                <span className="font-mono text-[22px] font-semibold tracking-[0.22em] text-[#1D1D1F] tabular-nums">
                  {pairingLoading
                    ? '------'
                    : pairingInfo?.code
                      ? `${pairingInfo.code.slice(0, 3)} ${pairingInfo.code.slice(3)}`
                      : '------'}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!pairingInfo?.code}
                    onClick={() => {
                      if (!pairingInfo?.code) return;
                      copyText(pairingInfo.code, () => {
                        setCopiedCode(true);
                        window.setTimeout(() => setCopiedCode(false), 1800);
                      });
                    }}
                    className="h-7 px-2.5 rounded-md border border-[#D2D2D7] bg-white hover:bg-[#FBFBFD] text-[11.5px] font-medium text-[#1D1D1F] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCode ? '已复制' : '复制'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!selectedDevice || pairingLoading}
                    onClick={() => selectedDevice && fetchPairingCode(selectedDevice.id)}
                    className="h-7 px-2 rounded-md border border-[#D2D2D7] bg-white hover:bg-[#FBFBFD] text-[#6E6E73] hover:text-[#1D1D1F] cursor-pointer"
                    title="刷新配对码"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${pairingLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-[#86868B] mt-2">
                配对码 10 分钟内有效，单次使用后自动失效
              </p>

              {/* Direct Pairing Verification Input */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const clean = pairCodeInput.replace(/\s+/g, '');
                  if (!clean) return;
                  const res = await onRedeemPairingCode(clean);
                  if (res.ok) {
                    setPairFeedback({ ok: true, text: `已将本机绑定为「${res.deviceName}」` });
                    setPairCodeInput('');
                    if (selectedDevice) fetchPairingCode(selectedDevice.id);
                  } else {
                    setPairFeedback({ ok: false, text: res.error || '配对失败' });
                  }
                  window.setTimeout(() => setPairFeedback(null), 3500);
                }}
                className="mt-2.5 flex items-center gap-1.5"
              >
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={7}
                  value={pairCodeInput}
                  onChange={(e) => setPairCodeInput(e.target.value)}
                  placeholder="输入 6 位配对码绑定本机"
                  className="flex-1 h-7.5 px-2.5 font-mono text-[12px] bg-white border border-[#D2D2D7] rounded-md focus:outline-none focus:border-[#007AFF]"
                />
                <button
                  type="submit"
                  className="h-7.5 px-2.5 rounded-md bg-[#1D1D1F] hover:bg-[#3A3A3C] text-white text-[11.5px] font-medium cursor-pointer whitespace-nowrap"
                >
                  验证绑定
                </button>
              </form>
              {pairFeedback && (
                <p
                  className={`mt-1.5 text-[11.5px] ${
                    pairFeedback.ok ? 'text-[#16A34A]' : 'text-[#DC2626]'
                  }`}
                >
                  {pairFeedback.text}
                </p>
              )}
            </div>
          </div>

          {/* Step 3: Visual smart sync toggles */}
          <div className="p-5 flex flex-col justify-between gap-3">
            <div>
              <div className="text-[11.5px] font-semibold text-[#007AFF] mb-1">第 3 步 · 智能偏好</div>
              <h3 className="text-[14px] font-semibold text-[#1D1D1F]">一键开关，自动生效</h3>
              <p className="text-[12px] text-[#6E6E73] mt-1">
                勾选常用省心选项，所有已连接的电脑会自动同步这些规则。
              </p>
            </div>

            <div className="space-y-2.5 pt-1">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-[12.5px] text-[#1D1D1F]">自动跳过 Office/剪辑临时缓存</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoIgnoreEnabled}
                  onClick={() =>
                    onSaveSettings({
                      globalIgnorePatterns: autoIgnoreEnabled ? '' : DEFAULT_IGNORE_RULES,
                    })
                  }
                  className={`w-9 h-5 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                    autoIgnoreEnabled ? 'bg-[#007AFF]' : 'bg-[#D2D2D7]'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${
                      autoIgnoreEnabled ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-[12.5px] text-[#1D1D1F]">局域网全速直连（不限速）</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={lanPriorityEnabled}
                  onClick={() =>
                    onSaveSettings({
                      defaultLinkMode: lanPriorityEnabled ? 'remote' : 'lan',
                    })
                  }
                  className={`w-9 h-5 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                    lanPriorityEnabled ? 'bg-[#007AFF]' : 'bg-[#D2D2D7]'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${
                      lanPriorityEnabled ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-[12.5px] text-[#1D1D1F]">办公文档传输启用轻量压缩</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.remoteCompression}
                  onClick={() =>
                    onSaveSettings({
                      remoteCompression: !settings.remoteCompression,
                    })
                  }
                  className={`w-9 h-5 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                    settings.remoteCompression ? 'bg-[#007AFF]' : 'bg-[#D2D2D7]'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${
                      settings.remoteCompression ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </label>
            </div>
          </div>
        </div>

        {/* Collapsed Advanced Developer Disclosure (Closed by Default!) */}
        <div className="border-t border-black/[0.07] bg-[#FBFBFD]">
          <button
            type="button"
            onClick={() => setShowAdvancedScripts((v) => !v)}
            className="w-full px-5 py-3 flex items-center justify-between text-[12px] text-[#6E6E73] hover:text-[#1D1D1F] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1.5 font-medium">
              {showAdvancedScripts ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              <span>高级开发者选项（查看原始脚本与手动令牌，普通用户无需展开）</span>
            </span>
            <span className="text-[11px] text-[#86868B]">
              {showAdvancedScripts ? '点击收起' : '默认折叠'}
            </span>
          </button>

          {showAdvancedScripts && selectedDevice && (
            <div className="border-t border-[#E5E5EA] bg-white">
              {revealedToken && revealedToken.deviceId === selectedDevice.id && (
                <div className="px-5 py-2.5 bg-[#F0FDF4] border-b border-[#BBF7D0] flex flex-wrap items-center gap-2 text-[12px] text-[#166534]">
                  <KeyRound className="w-4 h-4 shrink-0" />
                  <span>新签发令牌（已写入下方脚本）：</span>
                  <code className="font-mono font-semibold bg-white px-2 py-0.5 rounded border border-[#BBF7D0]">
                    {revealedToken.token}
                  </code>
                </div>
              )}

              <div className="px-5 py-3 bg-[#FAFAFC] border-b border-black/[0.07] flex flex-wrap items-center justify-between gap-3">
                <div className="macos-segmented flex items-center p-[2px] rounded-[7px]">
                  {(
                    [
                      ['agent', 'syncpulse-agent.mjs'],
                      ['ps1', 'start-syncpulse.ps1'],
                      ['bat', 'install-windows-task.bat'],
                      ['stignore', '.stignore'],
                    ] as Array<[ScriptTab, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setActiveTab(key)}
                      className={`px-2.5 py-1 text-[11.5px] font-mono rounded-[5px] transition-all cursor-pointer whitespace-nowrap ${
                        activeTab === key
                          ? 'macos-segmented-active text-[#1D1D1F] font-medium'
                          : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const plain = await onRotateDeviceToken(selectedDevice.id);
                      if (plain) setRevealedToken({ deviceId: selectedDevice.id, token: plain });
                    }}
                    className="h-7.5 px-2.5 rounded-lg border border-[#D2D2D7] bg-white hover:bg-[#F5F5F7] text-[12px] text-[#1D1D1F] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#007AFF]" />
                    <span>重置令牌</span>
                  </button>
                  <button
                    type="button"
                    disabled={!currentScriptText}
                    onClick={() =>
                      copyText(currentScriptText, () => {
                        setCopiedScript(true);
                        window.setTimeout(() => setCopiedScript(false), 1800);
                      })
                    }
                    className="h-7.5 px-2.5 rounded-lg border border-[#D2D2D7] bg-white hover:bg-[#F5F5F7] text-[12px] text-[#1D1D1F] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedScript ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedScript ? '已复制' : '复制'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadRawScript(activeTab)}
                    className="h-7.5 px-2.5 rounded-lg bg-[#1D1D1F] hover:bg-[#3A3A3C] text-white text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>下载此文件</span>
                  </button>
                </div>
              </div>

              {bundleError ? (
                <div className="p-5 flex items-center justify-between text-[12.5px] text-[#6E6E73]">
                  <span>{bundleError}</span>
                  <button
                    type="button"
                    onClick={loadAdvancedBundle}
                    className="px-3 py-1 rounded-md border border-[#D2D2D7] text-[#1D1D1F] hover:bg-[#F5F5F7] cursor-pointer"
                  >
                    重新加载
                  </button>
                </div>
              ) : (
                <pre className="p-5 text-[11.5px] font-mono leading-relaxed text-[#1D1D1F] bg-[#FBFBFD] overflow-x-auto max-h-[300px]">
                  <code>{currentScriptText || '正在加载脚本内容...'}</code>
                </pre>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Section 3: Master Server LAN Address & Optional Passcode */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="macos-surface rounded-xl p-5">
          <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">
            主服务器局域网地址
          </h3>
          <p className="text-[12px] text-[#6E6E73] mt-0.5 mb-3">
            填写家里主服务器的局域网 IP 与端口，所有局域网电脑会自动连向此地址。
          </p>
          <div className="flex items-center gap-2">
            <input
              type="url"
              value={masterLanUrl}
              onChange={(e) => setMasterLanUrl(e.target.value)}
              placeholder="http://192.168.1.10:3000"
              className="flex-1 h-9 px-3 font-mono text-[12.5px] bg-white border border-black/[0.12] rounded-[7px] focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/15"
            />
            <button
              type="button"
              onClick={() => onSaveSettings({ masterLanUrl })}
              className="h-9 px-4 rounded-[7px] bg-[#1D1D1F] hover:bg-[#3A3A3C] text-white text-[12.5px] font-medium cursor-pointer whitespace-nowrap"
            >
              保存地址
            </button>
          </div>
        </section>

        <section className="macos-surface rounded-xl p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-[#1D1D1F] flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-[#007AFF]" />
              <span>局域网访问保护（可选）</span>
            </h3>
            <span className="text-[11.5px] text-[#6E6E73]">
              {settings.passcodeProtected ? '已开启口令保护' : '局域网免密直连'}
            </span>
          </div>
          <p className="text-[12px] text-[#6E6E73] mt-0.5 mb-3">
            纯局域网个人使用时默认免密直连；如需防止同网段其他设备误访问，可设置个人访问口令。
          </p>
          <form onSubmit={handleUpdatePasscode} className="flex items-center gap-2">
            <input
              type="password"
              value={passcodeInput}
              disabled={settings.passcodeFromEnv}
              onChange={(e) => setPasscodeInput(e.target.value)}
              placeholder={
                settings.passcodeFromEnv
                  ? '当前由服务端环境变量托管'
                  : settings.passcodeProtected
                    ? '输入新口令或留空关闭保护'
                    : '设置至少 4 位个人口令（可选）'
              }
              className="flex-1 h-9 px-3 text-[12.5px] bg-white border border-black/[0.12] rounded-[7px] focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/15 disabled:bg-[#F5F5F7]"
            />
            <button
              type="submit"
              disabled={settings.passcodeFromEnv}
              className="h-9 px-4 rounded-[7px] border border-black/[0.11] bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] text-[12.5px] font-medium shadow-[0_0.5px_1px_rgba(0,0,0,0.04)] cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {passcodeInput.trim() ? '保存口令' : settings.passcodeProtected ? '关闭保护' : '启用'}
            </button>
          </form>
          {passcodeMessage && (
            <p className="mt-2 text-[12px] text-[#16A34A]">{passcodeMessage}</p>
          )}
        </section>
      </div>
    </div>
  );
}

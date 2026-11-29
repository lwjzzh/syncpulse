import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Folder,
  FolderOpen,
  FolderPlus,
  Gauge,
  Laptop,
  Link2,
  Lock,
  Monitor,
  Pencil,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  Wifi,
} from 'lucide-react';
import type { DeviceNode, LinkMode, SyncFolder, SyncSettings } from '../shared/types';
import { formatBytes } from '../lib/format';

interface PairingCodeInfo {
  code: string;
  expiresAt: string;
  deviceId: string;
}

interface DevicesAndAgentViewProps {
  devices: DeviceNode[];
  syncFolders: SyncFolder[];
  settings: SyncSettings;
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
  onAddDevice,
  onUpdateDevice,
  onDeleteDevice,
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

  // Add computer
  const [showAddComputer, setShowAddComputer] = useState(false);
  const [newPcName, setNewPcName] = useState('');
  const [newPcPath, setNewPcPath] = useState('D:\\SyncSpace');

  // Rename computer
  const [renamingDeviceId, setRenamingDeviceId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // Add sync folder
  const [addingFolderForDevice, setAddingFolderForDevice] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderPath, setNewFolderPath] = useState('');
  const [newFolderMode, setNewFolderMode] = useState<'bidirectional' | 'smart_placeholder'>('bidirectional');

  // Edit sync folder
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editFolderName, setEditFolderName] = useState('');
  const [editFolderPath, setEditFolderPath] = useState('');

  // Pairing code
  const [pairingInfo, setPairingInfo] = useState<PairingCodeInfo | null>(null);
  const [pairingLoading, setPairingLoading] = useState(false);
  const [pairingFailed, setPairingFailed] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [pairCodeInput, setPairCodeInput] = useState('');
  const [pairFeedback, setPairFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Settings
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

  const fetchPairingCode = useCallback(
    async (devId: string) => {
      if (!devId) return;
      setPairingLoading(true);
      setPairingFailed(false);
      try {
        const res = await onRequestPairingCode(devId);
        if (res) {
          setPairingInfo(res);
        } else {
          setPairingFailed(true);
        }
      } catch {
        setPairingFailed(true);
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

  const handleCreateComputer = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = newPcName.trim() || suggestNextComputerName(clientDevices);
    const res = await onAddDevice({
      name: finalName,
      syncPath: newPcPath.trim() || 'D:\\SyncSpace',
      os: 'Windows 桌面端 (局域网)',
      networkMode: 'lan',
    });
    if (res) {
      setSelectedDeviceId(res.device.id);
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
      setPasscodeMessage(passcodeInput.trim() ? '访问密码已开启' : '已关闭访问密码');
      setPasscodeInput('');
    } else {
      setPasscodeMessage(result.error || '更新失败');
    }
    window.setTimeout(() => setPasscodeMessage(''), 3000);
  };

  const autoIgnoreEnabled = Boolean(settings.globalIgnorePatterns?.trim());

  return (
    <div className="px-6 py-7 max-w-[1000px] mx-auto space-y-6">
      {/* Section 1: My Computers & Sync Folders */}
      <section className="macos-surface rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-black/[0.07] bg-[#FBFBFD] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">
              我的电脑与同步目录
            </h2>
            <p className="text-[12px] text-[#86868B] mt-0.5">
              任意一台电脑添加同步目录后，局域网内其他已配对桌面端会自动显示并保持一致
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setNewPcName(suggestNextComputerName(clientDevices));
              setShowAddComputer((v) => !v);
            }}
            className="h-8 px-3.5 rounded-[7px] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] hover:from-[#0E7DF7] hover:to-[#006BE0] text-white text-[12px] font-medium inline-flex items-center gap-1.5 shadow-[0_1px_2px_rgba(0,122,255,0.28)] cursor-pointer whitespace-nowrap shrink-0 transition-all"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>添加电脑</span>
          </button>
        </div>

        {showAddComputer && (
          <form
            onSubmit={handleCreateComputer}
            className="px-6 py-4 bg-[#F5F5F7]/85 border-b border-black/[0.07] grid grid-cols-1 md:grid-cols-3 gap-3 items-end"
          >
            <div>
              <label className="block text-[11.5px] font-medium text-[#6E6E73] mb-1">电脑名称</label>
              <input
                type="text"
                required
                value={newPcName}
                onChange={(e) => setNewPcName(e.target.value)}
                placeholder="例如：电脑B"
                className="w-full h-9 px-3 text-[12.5px] bg-white border border-black/[0.12] rounded-[8px] focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/15"
              />
            </div>
            <div>
              <label className="block text-[11.5px] font-medium text-[#6E6E73] mb-1">默认同步路径</label>
              <input
                type="text"
                required
                value={newPcPath}
                onChange={(e) => setNewPcPath(e.target.value)}
                placeholder="D:\SyncSpace"
                className="w-full h-9 px-3 font-mono text-[12px] bg-white border border-black/[0.12] rounded-[8px] focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/15"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 h-9 rounded-[8px] bg-[#007AFF] hover:bg-[#0066D6] text-white text-[12.5px] font-medium cursor-pointer whitespace-nowrap transition-colors"
              >
                确认添加
              </button>
              <button
                type="button"
                onClick={() => setShowAddComputer(false)}
                className="h-9 px-3.5 rounded-[8px] border border-black/[0.11] bg-white hover:bg-[#F5F5F7] text-[12px] text-[#6E6E73] cursor-pointer whitespace-nowrap transition-colors"
              >
                取消
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-black/[0.06]">
          {clientDevices.map((dev) => {
            const Icon = dev.name.includes('B') ? Laptop : Monitor;
            const devFolders = syncFolders.filter((f) => f.deviceId === dev.id);
            const isAddingFolder = addingFolderForDevice === dev.id;
            const isRenaming = renamingDeviceId === dev.id;

            return (
              <div key={dev.id} className="px-6 py-5">
                {/* Computer Header Row */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-9 h-9 rounded-[9px] bg-[#F5F5F7] border border-black/[0.06] flex items-center justify-center text-[#1D1D1F] shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      {isRenaming ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            autoFocus
                            value={renameValue}
                            onChange={(e) => setRenameValue(e.target.value)}
                            className="h-7.5 px-2.5 text-[13px] font-medium border border-[#007AFF] rounded-[6px] w-40 focus:outline-none focus:ring-2 focus:ring-[#007AFF]/15"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              if (renameValue.trim()) {
                                await onUpdateDevice(dev.id, { name: renameValue.trim() });
                              }
                              setRenamingDeviceId(null);
                            }}
                            className="h-7.5 px-3 rounded-[6px] bg-[#007AFF] text-white text-[12px] font-medium cursor-pointer whitespace-nowrap"
                          >
                            保存
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingDeviceId(null)}
                            className="h-7.5 px-2 text-[12px] text-[#6E6E73] hover:text-[#1D1D1F] cursor-pointer whitespace-nowrap"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <h3 className="text-[14px] font-semibold text-[#1D1D1F] truncate">{dev.name}</h3>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingDeviceId(dev.id);
                              setRenameValue(dev.name);
                            }}
                            className="p-1 rounded-[5px] text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.05] cursor-pointer transition-colors"
                            title="重命名电脑"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                      <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-[#86868B] tabular-nums">
                        <span className="text-[#16A34A] font-medium">在线</span>
                        <span aria-hidden="true">·</span>
                        <span>{devFolders.length} 个同步目录</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setAddingFolderForDevice(isAddingFolder ? null : dev.id);
                        setNewFolderName('');
                        setNewFolderPath(
                          dev.syncPath ? `${dev.syncPath.replace(/[\\/]+$/, '')}\\新目录` : 'D:\\SyncSpace\\新目录'
                        );
                      }}
                      className="h-8 px-3 rounded-[7px] border border-black/[0.11] bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                    >
                      <FolderPlus className="w-3.5 h-3.5 text-[#007AFF]" />
                      <span>添加目录</span>
                    </button>
                    {clientDevices.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteDevice(dev.id)}
                        className="p-1.5 rounded-[7px] text-[#86868B] hover:text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer transition-colors"
                        title="移除电脑"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Add Folder Form */}
                {isAddingFolder && (
                  <form
                    onSubmit={(e) => handleCreateFolder(e, dev.id)}
                    className="mt-4 pt-4 border-t border-black/[0.06] grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
                  >
                    <div>
                      <label className="block text-[11.5px] font-medium text-[#6E6E73] mb-1">目录名称</label>
                      <input
                        type="text"
                        required
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        placeholder="如：照片备份、工作文件"
                        className="w-full h-8.5 px-2.5 text-[12.5px] bg-white border border-black/[0.12] rounded-[7px] focus:outline-none focus:border-[#007AFF]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11.5px] font-medium text-[#6E6E73] mb-1">本地路径</label>
                      <input
                        type="text"
                        required
                        value={newFolderPath}
                        onChange={(e) => setNewFolderPath(e.target.value)}
                        placeholder="D:\WorkDocs"
                        className="w-full h-8.5 px-2.5 font-mono text-[12px] bg-white border border-black/[0.12] rounded-[7px] focus:outline-none focus:border-[#007AFF]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11.5px] font-medium text-[#6E6E73] mb-1">同步方式</label>
                      <select
                        value={newFolderMode}
                        onChange={(e) =>
                          setNewFolderMode(e.target.value as 'bidirectional' | 'smart_placeholder')
                        }
                        className="w-full h-8.5 px-2.5 text-[12.5px] bg-white border border-black/[0.12] rounded-[7px] focus:outline-none focus:border-[#007AFF]"
                      >
                        <option value="bidirectional">双向同步（常用文件）</option>
                        <option value="smart_placeholder">省空间占位（大视频）</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        className="flex-1 h-8.5 rounded-[7px] bg-[#007AFF] hover:bg-[#0066D6] text-white text-[12px] font-medium cursor-pointer whitespace-nowrap"
                      >
                        添加
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingFolderForDevice(null)}
                        className="h-8.5 px-3 rounded-[7px] border border-black/[0.11] bg-white text-[12px] text-[#6E6E73] cursor-pointer whitespace-nowrap"
                      >
                        取消
                      </button>
                    </div>
                  </form>
                )}

                {/* Sync Folders List (Clean hairline rows, no nested heavy card) */}
                {devFolders.length > 0 && (
                  <div className="mt-4 sm:pl-12.5 divide-y divide-black/[0.06] border-t border-black/[0.06]">
                    {devFolders.map((folder) => {
                      const isEditingFolder = editingFolderId === folder.id;
                      return (
                        <div
                          key={folder.id}
                          className="py-3 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <Folder className="w-4 h-4 text-[#007AFF] shrink-0" />
                            {isEditingFolder ? (
                              <div className="flex flex-wrap items-center gap-2 flex-1">
                                <input
                                  type="text"
                                  value={editFolderName}
                                  onChange={(e) => setEditFolderName(e.target.value)}
                                  className="h-7.5 px-2.5 text-[12.5px] border border-[#007AFF] rounded-[6px] w-36 bg-white focus:outline-none"
                                />
                                <input
                                  type="text"
                                  value={editFolderPath}
                                  onChange={(e) => setEditFolderPath(e.target.value)}
                                  className="h-7.5 px-2.5 font-mono text-[12px] border border-[#007AFF] rounded-[6px] w-56 bg-white focus:outline-none"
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
                                  className="h-7.5 px-3 rounded-[6px] bg-[#007AFF] text-white text-[12px] font-medium cursor-pointer whitespace-nowrap"
                                >
                                  保存
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingFolderId(null)}
                                  className="h-7.5 px-2 text-[12px] text-[#6E6E73] cursor-pointer whitespace-nowrap"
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
                                  <span className="text-[11.5px] text-[#86868B] tabular-nums whitespace-nowrap">
                                    {folder.fileCount} 个文件 · {formatBytes(folder.totalBytes, 1)}
                                  </span>
                                </div>
                                <div className="text-[11.5px] font-mono text-[#86868B] truncate mt-0.5">
                                  {folder.localPath}
                                </div>
                              </div>
                            )}
                          </div>

                          {!isEditingFolder && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => onOpenSyncFolder(folder.id)}
                                className="h-7.5 px-2.5 rounded-[6px] bg-[#007AFF]/10 hover:bg-[#007AFF]/16 text-[#007AFF] text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                              >
                                <FolderOpen className="w-3.5 h-3.5" />
                                <span>查看</span>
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
                                className="h-7.5 px-2.5 rounded-[6px] border border-black/[0.1] bg-white hover:bg-[#F5F5F7] text-[12px] text-[#1D1D1F] cursor-pointer whitespace-nowrap transition-colors"
                              >
                                {folder.syncMode === 'bidirectional' ? '双向同步' : '省空间占位'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingFolderId(folder.id);
                                  setEditFolderName(folder.name);
                                  setEditFolderPath(folder.localPath);
                                }}
                                className="h-7.5 px-2.5 rounded-[6px] border border-black/[0.1] bg-white hover:bg-[#F5F5F7] text-[12px] text-[#6E6E73] cursor-pointer whitespace-nowrap transition-colors"
                              >
                                修改
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteSyncFolder(folder.id)}
                                className="p-1.5 rounded-[6px] text-[#86868B] hover:text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer transition-colors"
                                title="移除目录"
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
            );
          })}
        </div>

        {masterDevice && (
          <div className="px-6 py-3 bg-[#FBFBFD] border-t border-black/[0.06] flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#86868B]">
            <div className="flex items-center gap-2 min-w-0">
              <Server className="w-3.5 h-3.5 text-[#1D1D1F] shrink-0" />
              <span className="font-medium text-[#1D1D1F]">{masterDevice.name}</span>
              <span className="text-[#16A34A]">在线</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono truncate">{masterDevice.syncPath}</span>
            </div>
            <span className="text-[11.5px] text-[#86868B] whitespace-nowrap">局域网主存储节点</span>
          </div>
        )}
      </section>

      {/* Section 2: Clean Desktop LAN Pairing (6-Digit Code Only) */}
      <section className="macos-surface rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-black/[0.07] bg-[#FBFBFD] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-[7px] bg-[#007AFF]/10 text-[#007AFF] flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">
                局域网桌面端快速配对
              </h2>
              <p className="text-[12px] text-[#86868B] mt-0.5">
                在每台电脑打开桌面端程序，通过 6 位配对码即可直接互联同步
              </p>
            </div>
          </div>
          {clientDevices.length > 1 && (
            <select
              value={selectedDevice?.id || ''}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className="h-8 px-2.5 text-[12px] font-medium bg-white border border-black/[0.11] rounded-[7px] text-[#1D1D1F] focus:outline-none focus:border-[#007AFF] cursor-pointer"
            >
              {clientDevices.map((d) => (
                <option key={d.id} value={d.id}>
                  配对身份：{d.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-black/[0.06] items-stretch">
          {/* Left: Share Code for Another PC */}
          <div className="p-6 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[13.5px] font-semibold text-[#1D1D1F]">
                  让新电脑加入同步空间
                </h3>
                <span className="text-[11.5px] text-[#86868B]">10 分钟内有效</span>
              </div>
              <p className="text-[12px] text-[#6E6E73] mt-1 leading-relaxed">
                在另一台电脑打开桌面端后，输入下方 6 位数字即可自动绑定「{selectedDevice?.name || '本机'}」并同步目录。
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-[10px] bg-[#F5F5F7] border border-black/[0.06]">
              <span className="font-mono text-[22px] font-semibold tracking-[0.22em] text-[#1D1D1F] tabular-nums select-all">
                {pairingLoading
                  ? '··· ···'
                  : pairingInfo?.code
                    ? `${pairingInfo.code.slice(0, 3)} ${pairingInfo.code.slice(3)}`
                    : pairingFailed
                      ? '请点击刷新'
                      : '··· ···'}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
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
                  className="h-8 px-3 rounded-[7px] border border-black/[0.11] bg-white hover:bg-[#FBFBFD] text-[12px] font-medium text-[#1D1D1F] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
                >
                  {copiedCode ? (
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[#6E6E73]" />
                  )}
                  <span>{copiedCode ? '已复制' : '复制'}</span>
                </button>
                <button
                  type="button"
                  disabled={!selectedDevice || pairingLoading}
                  onClick={() => selectedDevice && fetchPairingCode(selectedDevice.id)}
                  className="h-8 w-8 rounded-[7px] border border-black/[0.11] bg-white hover:bg-[#FBFBFD] text-[#6E6E73] hover:text-[#1D1D1F] inline-flex items-center justify-center cursor-pointer disabled:opacity-50 transition-colors"
                  title="重新生成配对码"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${pairingLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
          </div>

          {/* Right: Enter Code from Another PC */}
          <div className="p-6 flex flex-col justify-between gap-4">
            <div>
              <h3 className="text-[13.5px] font-semibold text-[#1D1D1F]">
                将当前电脑连入其他设备
              </h3>
              <p className="text-[12px] text-[#6E6E73] mt-1 leading-relaxed">
                在主电脑或另一台已登录的桌面端查看配对码，在此输入即可加入同一局域网空间。
              </p>
            </div>

            <div className="space-y-2">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const clean = pairCodeInput.replace(/\s+/g, '');
                  if (!clean) return;
                  const res = await onRedeemPairingCode(clean);
                  if (res.ok) {
                    setPairFeedback({ ok: true, text: `已成功配对为「${res.deviceName}」` });
                    setPairCodeInput('');
                    if (selectedDevice) fetchPairingCode(selectedDevice.id);
                  } else {
                    setPairFeedback({ ok: false, text: res.error || '配对码无效或已过期' });
                  }
                  window.setTimeout(() => setPairFeedback(null), 3500);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={7}
                  value={pairCodeInput}
                  onChange={(e) => setPairCodeInput(e.target.value)}
                  placeholder="输入 6 位数字配对码"
                  className="flex-1 h-10 px-3.5 font-mono text-[13.5px] tracking-[0.12em] bg-white border border-black/[0.13] rounded-[8px] focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/15"
                />
                <button
                  type="submit"
                  className="h-10 px-4 rounded-[8px] bg-[#1D1D1F] hover:bg-[#3A3A3C] text-white text-[12.5px] font-medium cursor-pointer whitespace-nowrap transition-colors"
                >
                  立即配对
                </button>
              </form>
              {pairFeedback && (
                <p className={`text-[12px] ${pairFeedback.ok ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
                  {pairFeedback.text}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Essential Settings */}
      <section className="macos-surface rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-black/[0.07] bg-[#FBFBFD]">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">常用设置</h2>
          <p className="text-[12px] text-[#86868B] mt-0.5">只保留必要项，保存后立即同步生效</p>
        </div>

        <div className="divide-y divide-black/[0.06]">
          {/* 1. Master LAN URL */}
          <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[#1D1D1F]">主服务器局域网地址</div>
              <div className="text-[12px] text-[#86868B] mt-0.5">
                其他桌面端连接主服务器时使用的局域网 IP 和端口
              </div>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <input
                type="text"
                value={masterLanUrl}
                onChange={(e) => setMasterLanUrl(e.target.value)}
                placeholder="http://192.168.1.10:3000"
                className="flex-1 sm:w-72 h-9 px-3 font-mono text-[12px] bg-white border border-black/[0.12] rounded-[8px] focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/15"
              />
              <button
                type="button"
                onClick={() => onSaveSettings({ masterLanUrl: masterLanUrl.trim() })}
                className="h-9 px-4 rounded-[8px] bg-[#1D1D1F] hover:bg-[#3A3A3C] text-white text-[12px] font-medium cursor-pointer whitespace-nowrap transition-colors"
              >
                保存
              </button>
            </div>
          </div>

          {/* 2. Speed Mode */}
          <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#1D1D1F]">局域网传输速度</div>
              <div className="text-[12px] text-[#86868B] mt-0.5">
                平时推荐局域网全速，剪辑或看视频时可切换后台限速
              </div>
            </div>
            <div className="macos-segmented inline-flex items-center p-[3px] rounded-[8px]">
              <button
                type="button"
                onClick={() => onSaveSettings({ defaultLinkMode: 'lan' })}
                className={`px-3.5 py-1.5 text-[12px] font-medium rounded-[6px] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-all ${
                  settings.defaultLinkMode === 'lan'
                    ? 'macos-segmented-active text-[#1D1D1F]'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                <Wifi className="w-3.5 h-3.5" />
                <span>局域网全速</span>
              </button>
              <button
                type="button"
                onClick={() => onSaveSettings({ defaultLinkMode: 'remote' })}
                className={`px-3.5 py-1.5 text-[12px] font-medium rounded-[6px] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-all ${
                  settings.defaultLinkMode === 'remote'
                    ? 'macos-segmented-active text-[#1D1D1F]'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                <Gauge className="w-3.5 h-3.5" />
                <span>后台限速</span>
              </button>
            </div>
          </div>

          {/* 3. Auto ignore temp files */}
          <div className="px-6 py-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#1D1D1F]">自动过滤临时文件与缓存</div>
              <div className="text-[12px] text-[#86868B] mt-0.5">
                自动忽略 Office 临时文件 (~$*)、Thumbs.db 和剪辑软件自动保存缓存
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
              className={`w-10.5 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                autoIgnoreEnabled ? 'bg-[#007AFF]' : 'bg-[#D2D2D7]'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                  autoIgnoreEnabled ? 'translate-x-4.5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* 4. Optional Passcode */}
          <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#1D1D1F] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#007AFF]" />
                <span>访问密码保护（可选）</span>
                <span className="text-[12px] font-normal text-[#86868B]">
                  · {settings.passcodeProtected ? '已开启' : '未开启'}
                </span>
              </div>
              <div className="text-[12px] text-[#86868B] mt-0.5">
                如果局域网内有他人共用网络，可设置 4 位以上访问密码
              </div>
            </div>
            <form onSubmit={handleUpdatePasscode} className="flex items-center gap-2 w-full sm:w-auto">
              <input
                type="password"
                value={passcodeInput}
                disabled={settings.passcodeFromEnv}
                onChange={(e) => setPasscodeInput(e.target.value)}
                placeholder={
                  settings.passcodeFromEnv
                    ? '由环境变量托管'
                    : settings.passcodeProtected
                      ? '输入新密码（留空可关闭）'
                      : '输入新密码开启保护'
                }
                className="flex-1 sm:w-56 h-9 px-3 text-[12px] bg-white border border-black/[0.12] rounded-[8px] focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/15 disabled:bg-[#F5F5F7]"
              />
              <button
                type="submit"
                disabled={settings.passcodeFromEnv}
                className="h-9 px-4 rounded-[8px] border border-black/[0.11] bg-white hover:bg-[#F5F5F7] text-[12px] font-medium text-[#1D1D1F] cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
              >
                {passcodeInput.trim() ? '设置密码' : settings.passcodeProtected ? '关闭密码' : '保存'}
              </button>
            </form>
            {passcodeMessage && (
              <p className="w-full text-right text-[12px] text-[#007AFF]">{passcodeMessage}</p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

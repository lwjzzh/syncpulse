import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lock, Server, Upload } from 'lucide-react';
import type {
  BootstrapPayload,
  DeviceNode,
  LinkMode,
  StorageSummary,
  SyncFile,
  SyncFolder,
  SyncSettings,
  TransferSession,
  WsServerEvent,
} from './shared/types';
import {
  buildDeltaBenchmarkFile,
  cancelTransfer,
  pauseTransfer,
  resumeTransfer,
  startResumableBlockUpload,
} from './lib/syncEngine';
import { formatBytes } from './lib/format';
import { Sidebar, type NavSection } from './components/Sidebar';
import { TopToolbar, type ViewMode } from './components/TopToolbar';
import { FileGridView } from './components/FileGridView';
import { FileListView } from './components/FileListView';
import { FileInspectorDrawer } from './components/FileInspectorDrawer';
import { TransferDashboard, type ThroughputPoint } from './components/TransferDashboard';
import { StorageOptimizer } from './components/StorageOptimizer';
import { ConflictsView } from './components/ConflictsView';
import { DevicesAndAgentView } from './components/DevicesAndAgentView';

function buildInitialThroughput(): ThroughputPoint[] {
  const now = Date.now();
  const baseValues = [0, 18.4, 62.5, 98.2, 112.8, 108.4, 84.1, 42.6, 14.2, 0];
  return baseValues.map((val, idx) => {
    const d = new Date(now - (baseValues.length - 1 - idx) * 6000);
    const label = `${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    return { time: label, speedMBs: val };
  });
}

export default function App() {
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [requiresPasscode, setRequiresPasscode] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcodeError, setPasscodeError] = useState('');
  const [loading, setLoading] = useState(true);

  const [files, setFiles] = useState<SyncFile[]>([]);
  const [devices, setDevices] = useState<DeviceNode[]>([]);
  const [syncFolders, setSyncFolders] = useState<SyncFolder[]>([]);
  const [transfers, setTransfers] = useState<TransferSession[]>([]);
  const [storage, setStorage] = useState<StorageSummary>({
    masterTotalBytes: 0,
    masterCapacityBytes: 4 * 1024 ** 4,
    localUsedBytes: 0,
    localCapacityBytes: 512 * 1024 ** 3,
    reclaimedByPlaceholderBytes: 0,
    videoBytes: 0,
    documentBytes: 0,
    otherBytes: 0,
    conflictAndVersionBytes: 0,
    totalDeltaSavedBytes: 0,
    totalFiles: 0,
    placeholderCount: 0,
    conflictCount: 0,
  });
  const [settings, setSettings] = useState<SyncSettings>({
    masterDisplayPath: 'E:\\SyncPulse_MasterVault',
    masterLanUrl: 'http://192.168.1.10:3000',
    defaultLinkMode: 'lan',
    remoteCompression: true,
    coldVideoDaysThreshold: 30,
    globalIgnorePatterns: '',
    passcodeProtected: false,
    passcodeFromEnv: false,
  });

  const [activeSection, setActiveSection] = useState<NavSection>('all');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [activeDeviceId, setActiveDeviceId] = useState<string>('PC-A-9F3C');
  const [linkMode, setLinkMode] = useState<LinkMode>('lan');
  const [compressionEnabled, setCompressionEnabled] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [throughputHistory, setThroughputHistory] = useState<ThroughputPoint[]>(buildInitialThroughput);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 3400);
  }, []);

  const pushThroughputSample = useCallback((bytesPerSec: number) => {
    const mbps = Number((bytesPerSec / (1024 * 1024)).toFixed(1));
    const d = new Date();
    const label = `${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    setThroughputHistory((prev) => [...prev.slice(-17), { time: label, speedMBs: mbps }]);
  }, []);

  const loadBootstrap = useCallback(async (token: string) => {
    const res = await fetch('/api/bootstrap', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      // Attempt silent session re-acquisition after server restart
      const sessionRes = await fetch('/api/auth/session', { method: 'POST' });
      if (sessionRes.status === 401) {
        setRequiresPasscode(true);
        return;
      }
      const sessData = (await sessionRes.json().catch(() => ({}))) as { token?: string };
      if (sessData.token) {
        setAuthToken(sessData.token);
        const retryRes = await fetch('/api/bootstrap', {
          headers: { Authorization: `Bearer ${sessData.token}` },
        });
        if (retryRes.ok) {
          const data = (await retryRes.json()) as BootstrapPayload;
          setFiles(data.files);
          setDevices(data.devices);
          setSyncFolders(data.syncFolders || []);
          setTransfers(data.transfers);
          setStorage(data.storage);
          setSettings(data.settings);
          setLinkMode(data.settings.defaultLinkMode);
          setCompressionEnabled(data.settings.remoteCompression);
        }
      }
      return;
    }
    if (!res.ok) throw new Error('加载同步空间数据失败');
    const data = (await res.json()) as BootstrapPayload;
    setFiles(data.files);
    setDevices(data.devices);
    setSyncFolders(data.syncFolders || []);
    setTransfers(data.transfers);
    setStorage(data.storage);
    setSettings(data.settings);
    setLinkMode(data.settings.defaultLinkMode);
    setCompressionEnabled(data.settings.remoteCompression);
    const firstClient = data.devices.find((d) => !d.isMaster);
    if (firstClient) {
      setActiveDeviceId((prev) =>
        data.devices.some((d) => d.id === prev && !d.isMaster) ? prev : firstClient.id
      );
    }
  }, []);

  // Automatically recovers from 401 if the server restarted in the background
  const authedFetch = useCallback(
    async (input: string, init: RequestInit = {}): Promise<Response> => {
      const headers = new Headers(init.headers || {});
      if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
      let res = await fetch(input, { ...init, headers });
      if (res.status === 401) {
        const sessRes = await fetch('/api/auth/session', { method: 'POST' });
        if (sessRes.status === 401) {
          setRequiresPasscode(true);
          return res;
        }
        const sessData = (await sessRes.json().catch(() => ({}))) as { token?: string };
        if (sessData.token) {
          setAuthToken(sessData.token);
          headers.set('Authorization', `Bearer ${sessData.token}`);
          res = await fetch(input, { ...init, headers });
        }
      }
      return res;
    },
    [authToken]
  );

  // Initial session establishment
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetch('/api/auth/session', { method: 'POST' });
        if (res.status === 401) {
          if (mounted) {
            setRequiresPasscode(true);
            setLoading(false);
          }
          return;
        }
        const data = (await res.json()) as { token?: string };
        if (mounted && data.token) {
          setAuthToken(data.token);
          await loadBootstrap(data.token);
        }
      } catch {
        if (mounted) showToast('无法连接到主服务器，请稍候重试');
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [loadBootstrap, showToast]);

  // Real-time WebSocket connection with idempotent event handlers & reconnect state reconciliation
  useEffect(() => {
    if (!authToken) return;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let disposed = false;
    let hadDisconnect = false;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${window.location.host}/ws?token=${encodeURIComponent(authToken)}`);

      ws.onopen = () => {
        if (!disposed) {
          setWsConnected(true);
          if (hadDisconnect) {
            hadDisconnect = false;
            loadBootstrap(authToken).catch(() => {});
          }
        }
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as WsServerEvent;
          if (parsed.type === 'file:synced' || parsed.type === 'file:updated') {
            const incoming = parsed.payload as SyncFile;
            setFiles((prev) => {
              const exists = prev.some((f) => f.id === incoming.id);
              if (exists) {
                return prev.map((f) => (f.id === incoming.id ? incoming : f));
              }
              return [incoming, ...prev];
            });
          } else if (parsed.type === 'file:deleted') {
            const { id } = parsed.payload as { id: string };
            setFiles((prev) => prev.filter((f) => f.id !== id));
            setSelectedFileId((prev) => (prev === id ? null : prev));
          } else if (parsed.type === 'transfer:updated') {
            const incoming = parsed.payload as TransferSession;
            setTransfers((prev) => {
              const exists = prev.some((t) => t.id === incoming.id);
              if (exists) {
                return prev.map((t) => (t.id === incoming.id ? incoming : t));
              }
              return [incoming, ...prev];
            });
          } else if (parsed.type === 'device:updated') {
            const incoming = parsed.payload as DeviceNode;
            setDevices((prev) => {
              const exists = prev.some((d) => d.id === incoming.id);
              return exists ? prev.map((d) => (d.id === incoming.id ? incoming : d)) : [...prev, incoming];
            });
          } else if (parsed.type === 'folder:updated') {
            const incoming = parsed.payload as SyncFolder[];
            if (Array.isArray(incoming)) {
              setSyncFolders(incoming);
            }
          } else if (parsed.type === 'folder:deleted') {
            const { id } = parsed.payload as { id: string };
            setSyncFolders((prev) => prev.filter((f) => f.id !== id));
            setSelectedFolderId((prev) => (prev === id ? null : prev));
          } else if (parsed.type === 'storage:updated') {
            setStorage(parsed.payload as StorageSummary);
          } else if (parsed.type === 'settings:updated') {
            setSettings(parsed.payload as SyncSettings);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (!disposed) {
          hadDisconnect = true;
          setWsConnected(false);
          reconnectTimer = window.setTimeout(connect, 3000);
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [authToken, loadBootstrap]);

  const activeDevice = useMemo(
    () => devices.find((d) => d.id === activeDeviceId) || devices.find((d) => !d.isMaster),
    [devices, activeDeviceId]
  );

  const selectedFolder = useMemo(
    () => (selectedFolderId ? syncFolders.find((f) => f.id === selectedFolderId) || null : null),
    [syncFolders, selectedFolderId]
  );

  const handleUploadFiles = useCallback(
    async (fileList: File[]) => {
      if (!authToken || fileList.length === 0) return;
      const devId = activeDevice?.id || 'PC-A-9F3C';
      const devName = activeDevice?.name || '电脑A';
      const activeFolderTarget = selectedFolder || syncFolders.find((f) => f.deviceId === devId) || null;

      for (const file of fileList) {
        const webkitRel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
        const folderFromRel = selectedFolder
          ? selectedFolder.name
          : webkitRel.includes('/')
            ? webkitRel.slice(0, webkitRel.lastIndexOf('/'))
            : activeSection === 'videos'
              ? '视频素材'
              : activeSection === 'documents'
                ? '办公文档'
                : activeFolderTarget?.name || '';

        await startResumableBlockUpload({
          file,
          folder: folderFromRel,
          folderId: activeFolderTarget?.id || null,
          deviceId: devId,
          deviceName: devName,
          linkMode,
          compressionEnabled,
          authToken,
          onSessionUpdate: (session) => {
            setTransfers((prev) => {
              const exists = prev.some((t) => t.id === session.id);
              return exists ? prev.map((t) => (t.id === session.id ? session : t)) : [session, ...prev];
            });
          },
          onSpeedSample: (bps) => pushThroughputSample(bps),
          onCompleted: (syncedFile, completedSession) => {
            const reusedPct =
              completedSession.totalBlocks > 0
                ? Math.round((completedSession.reusedIndices.length / completedSession.totalBlocks) * 100)
                : 0;
            showToast(
              reusedPct > 0
                ? `${syncedFile.name} 增量同步完成（跳过 ${reusedPct}% 已有数据块）`
                : `${syncedFile.name} 已校验落盘并推送至所有在线电脑`
            );
          },
          onError: (msg) => showToast(msg),
        });
      }
    },
    [
      authToken,
      activeDevice,
      selectedFolder,
      syncFolders,
      activeSection,
      linkMode,
      compressionEnabled,
      pushThroughputSample,
      showToast,
    ]
  );

  const handleRunDeltaTest = async (revision: 1 | 2) => {
    const file = buildDeltaBenchmarkFile(revision);
    showToast(
      revision === 1
        ? '已启动 v1 基准测试包（18 分块），您可立即点击“暂停”测试断点续传'
        : '已启动 v2 增量测试包（仅修改后 4 块），主服将自动跳过前 14 块'
    );
    await handleUploadFiles([file]);
  };

  const handlePauseTransfer = async (sessionId: string) => {
    if (!authToken) return;
    const session = await pauseTransfer(sessionId, authToken);
    if (session) {
      setTransfers((prev) => prev.map((t) => (t.id === session.id ? session : t)));
      showToast(`已暂停「${session.fileName}」，断点已持久化至主服务器`);
    }
  };

  const handleResumeTransfer = async (sessionId: string) => {
    if (!authToken) return;
    showToast('正在从主服断点位图恢复缺失数据块传输...');
    await resumeTransfer(sessionId, authToken, {
      onSessionUpdate: (session) => {
        setTransfers((prev) => prev.map((t) => (t.id === session.id ? session : t)));
      },
      onSpeedSample: (bps) => pushThroughputSample(bps),
      onCompleted: (syncedFile) => {
        showToast(`${syncedFile.name} 断点续传完成并已落盘`);
      },
      onError: (msg) => showToast(msg),
    });
  };

  const handleCancelTransfer = async (sessionId: string) => {
    if (!authToken) return;
    const session = await cancelTransfer(sessionId, authToken);
    if (session) {
      setTransfers((prev) => prev.map((t) => (t.id === session.id ? session : t)));
    }
  };

  const handleToggleStorageMode = async (file: SyncFile) => {
    if (!authToken) return;
    const nextMode = file.storageMode === 'local_mirror' ? 'cloud_placeholder' : 'local_mirror';
    const res = await authedFetch(`/api/files/${file.id}/storage-mode`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ storageMode: nextMode }),
    });
    if (res.ok) {
      const data = (await res.json()) as { file: SyncFile; storage: StorageSummary };
      setFiles((prev) => prev.map((f) => (f.id === data.file.id ? data.file : f)));
      setStorage(data.storage);
      showToast(
        nextMode === 'cloud_placeholder'
          ? `已将「${file.name}」转为仅主服占位，释放 ${formatBytes(file.sizeBytes, 1)} 本机空间`
          : `已将「${file.name}」恢复为本地镜像`
      );
    }
  };

  const handleReclaimColdVideos = async (days: number) => {
    if (!authToken) return;
    const res = await authedFetch('/api/storage/reclaim-cold', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ daysThreshold: days }),
    });
    if (res.ok) {
      const data = (await res.json()) as { reclaimedCount: number; storage: StorageSummary; files: SyncFile[] };
      setFiles(data.files);
      setStorage(data.storage);
      showToast(`已将 ${data.reclaimedCount} 个冷视频转为仅主服占位，本机空间已优化`);
    }
  };

  const handleDownloadFile = (file: SyncFile) => {
    if (!authToken) return;
    const url = `/api/files/${file.id}/download?token=${encodeURIComponent(authToken)}`;
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleSimulateConflict = async (file: SyncFile) => {
    if (!authToken) return;
    const res = await authedFetch(`/api/files/${file.id}/simulate-conflict`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'PC-B-7F2A',
        deviceName: '电脑B',
      }),
    });
    if (res.ok) {
      showToast(`已生成 Syncthing 冲突副本，可前往「冲突与历史版本」处理`);
    }
  };

  const handleResolveConflict = async (
    conflictFileId: string,
    strategy: 'keep_master' | 'use_conflict' | 'keep_both'
  ) => {
    if (!authToken) return;
    const res = await authedFetch(`/api/files/${conflictFileId}/resolve-conflict`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ strategy }),
    });
    if (res.ok) {
      const data = (await res.json()) as { files: SyncFile[]; storage: StorageSummary };
      setFiles(data.files);
      setStorage(data.storage);
      showToast('冲突副本已处理并同步至所有终端');
    }
  };

  const handleRestoreVersion = async (file: SyncFile, versionId: string) => {
    if (!authToken) return;
    const res = await authedFetch(`/api/files/${file.id}/restore-version`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ versionId }),
    });
    if (res.ok) {
      const data = (await res.json()) as { file: SyncFile };
      setFiles((prev) => prev.map((f) => (f.id === data.file.id ? data.file : f)));
      showToast(`已将「${file.name}」回滚至所选历史版本`);
    }
  };

  const handleUpdateFile = async (
    fileId: string,
    patch: { name?: string; folderId?: string }
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!authToken) return { ok: false, error: '未建立会话' };
    const res = await authedFetch(`/api/files/${fileId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data.error || '更新文件失败' };
    }
    if (data.file) {
      setFiles((prev) => prev.map((f) => (f.id === data.file.id ? data.file : f)));
    }
    if (data.syncFolders) {
      setSyncFolders(data.syncFolders);
    }
    showToast(patch.folderId ? '文件已移动至目标同步目录并广播至所有电脑' : '文件已重命名并同步至所有电脑');
    return { ok: true };
  };

  const handleDeleteFile = async (file: SyncFile) => {
    if (!authToken) return;
    const res = await authedFetch(`/api/files/${file.id}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const data = (await res.json()) as { storage: StorageSummary };
      setFiles((prev) => prev.filter((f) => f.id !== file.id));
      setStorage(data.storage);
      setSelectedFileId(null);
      showToast(`已从同步空间移除「${file.name}」`);
    }
  };

  const handleAddDevice = async (payload: {
    name: string;
    syncPath: string;
    os: string;
    networkMode: LinkMode;
  }) => {
    if (!authToken) return null;
    const res = await authedFetch('/api/devices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      device: DeviceNode;
      plainToken: string;
      syncFolders?: SyncFolder[];
    };
    setDevices((prev) => [...prev, data.device]);
    if (data.syncFolders) setSyncFolders(data.syncFolders);
    showToast(`已添加「${data.device.name}」并创建共享同步目录，现在可直接下载一键安装程序`);
    return data;
  };

  const handleUpdateDevice = async (
    deviceId: string,
    patch: { name?: string; syncPath?: string; networkMode?: LinkMode }
  ) => {
    if (!authToken) return;
    const res = await authedFetch(`/api/devices/${deviceId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const data = (await res.json()) as { device: DeviceNode; syncFolders?: SyncFolder[] };
      setDevices((prev) => prev.map((d) => (d.id === data.device.id ? data.device : d)));
      if (data.syncFolders) setSyncFolders(data.syncFolders);
      showToast(`已更新「${data.device.name}」信息`);
    }
  };

  const handleDeleteDevice = async (deviceId: string) => {
    if (!authToken) return;
    const res = await authedFetch(`/api/devices/${deviceId}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const data = (await res.json()) as { devices: DeviceNode[]; syncFolders?: SyncFolder[] };
      setDevices(data.devices);
      if (data.syncFolders) setSyncFolders(data.syncFolders);
      showToast('已移除该电脑');
    }
  };

  const handleRotateDeviceToken = async (deviceId: string): Promise<string | null> => {
    if (!authToken) return null;
    const res = await authedFetch(`/api/devices/${deviceId}/rotate-token`, {
      method: 'POST',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { device: DeviceNode; plainToken: string };
    setDevices((prev) => prev.map((d) => (d.id === data.device.id ? data.device : d)));
    showToast('已重置设备同步令牌');
    return data.plainToken;
  };

  const handleAddSyncFolder = async (payload: {
    deviceId: string;
    name: string;
    localPath: string;
    syncMode: 'bidirectional' | 'smart_placeholder';
  }): Promise<boolean> => {
    if (!authToken) return false;
    const res = await authedFetch('/api/sync-folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { syncFolders: SyncFolder[] };
    setSyncFolders(data.syncFolders);
    showToast(`已添加共享同步目录「${payload.name}」，所有电脑现在都能看到它`);
    return true;
  };

  const handleUpdateSyncFolder = async (
    folderId: string,
    patch: { name?: string; localPath?: string; syncMode?: 'bidirectional' | 'smart_placeholder' }
  ) => {
    if (!authToken) return;
    const res = await authedFetch(`/api/sync-folders/${folderId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const data = (await res.json()) as { syncFolders: SyncFolder[] };
      setSyncFolders(data.syncFolders);
      showToast('同步目录设置已更新并同步至所有电脑');
    }
  };

  const handleDeleteSyncFolder = async (folderId: string) => {
    if (!authToken) return;
    const res = await authedFetch(`/api/sync-folders/${folderId}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const data = (await res.json()) as { syncFolders: SyncFolder[] };
      setSyncFolders(data.syncFolders);
      if (selectedFolderId === folderId) setSelectedFolderId(null);
      showToast('已取消同步该目录');
    }
  };

  const handleOpenSyncFolder = (folderId: string) => {
    setActiveSection('all');
    setSelectedFolderId(folderId);
    setSelectedFileId(null);
  };

  const handleRequestPairingCode = useCallback(
    async (deviceId: string) => {
      if (!authToken) return null;
      const res = await authedFetch(`/api/devices/${deviceId}/pairing-code`, {
        method: 'POST',
      });
      if (!res.ok) return null;
      return (await res.json()) as { code: string; expiresAt: string; deviceId: string };
    },
    [authToken, authedFetch]
  );

  const handleRedeemPairingCode = useCallback(
    async (code: string): Promise<{ ok: boolean; deviceName?: string; error?: string }> => {
      if (!authToken) return { ok: false, error: '未建立会话' };
      const res = await authedFetch('/api/devices/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.device) {
        return { ok: false, error: data.error || '配对码验证失败' };
      }
      setActiveDeviceId(data.device.id);
      if (data.syncFolders) setSyncFolders(data.syncFolders);
      showToast(`已通过 6 位配对码成功绑定本机为「${data.device.name}」`);
      return { ok: true, deviceName: data.device.name };
    },
    [authToken, authedFetch, showToast]
  );

  const handleSaveSettings = async (patch: Partial<SyncSettings>) => {
    if (!authToken) return;
    const res = await authedFetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const data = (await res.json()) as { settings: SyncSettings };
      setSettings(data.settings);
      if (patch.defaultLinkMode) setLinkMode(patch.defaultLinkMode);
      if (typeof patch.remoteCompression === 'boolean') setCompressionEnabled(patch.remoteCompression);
      showToast('同步偏好已保存并同步至所有电脑');
    }
  };

  const handleSavePasscode = async (passcode: string): Promise<{ ok: boolean; error?: string }> => {
    if (!authToken) return { ok: false, error: '未登录' };
    const res = await authedFetch('/api/auth/passcode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data.error || '更新口令失败' };
    }
    if (data.settings) setSettings(data.settings);
    return { ok: true };
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasscodeError('');
    const res = await fetch('/api/auth/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: passcodeInput }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.token) {
      setPasscodeError(data.error || '口令验证失败');
      return;
    }
    setAuthToken(data.token);
    setRequiresPasscode(false);
    setLoading(true);
    try {
      await loadBootstrap(data.token);
    } finally {
      setLoading(false);
    }
  };

  // Filtered files for Finder grid/list
  const visibleFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return files.filter((f) => {
      if (activeSection === 'all' && selectedFolderId && f.folderId !== selectedFolderId) return false;
      if (activeSection === 'videos' && f.category !== 'video') return false;
      if (activeSection === 'documents' && f.category !== 'document') return false;
      if (q) {
        return (
          f.name.toLowerCase().includes(q) ||
          f.folder.toLowerCase().includes(q) ||
          f.originDeviceName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [files, activeSection, selectedFolderId, searchQuery]);

  const selectedFile = useMemo(
    () => files.find((f) => f.id === selectedFileId) || null,
    [files, selectedFileId]
  );

  const counts = useMemo(
    () => ({
      all: files.length,
      videos: files.filter((f) => f.category === 'video').length,
      documents: files.filter((f) => f.category === 'document').length,
      conflicts: files.filter((f) => f.isConflict).length,
      activeTransfers: transfers.filter((t) => t.status === 'active' || t.status === 'paused').length,
    }),
    [files, transfers]
  );

  const isFileBrowser =
    activeSection === 'all' || activeSection === 'videos' || activeSection === 'documents';

  // Passcode Lock Screen (only when personal passcode is explicitly configured)
  if (requiresPasscode) {
    return (
      <div className="h-screen w-screen bg-[#F5F5F7] flex items-center justify-center p-6">
        <form
          onSubmit={handleUnlockSubmit}
          className="w-full max-w-sm macos-surface rounded-2xl p-7 shadow-[0_12px_36px_rgba(0,0,0,0.08)]"
        >
          <div className="w-11 h-11 rounded-xl bg-gradient-to-b from-[#1A88FF] to-[#007AFF] text-white flex items-center justify-center mb-4 shadow-[0_2px_6px_rgba(0,122,255,0.28)]">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="text-[17.5px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">
            云脉同步 · 局域网空间已锁定
          </h1>
          <p className="text-[12.5px] text-[#6E6E73] mt-1">
            请输入个人访问口令以连接局域网主服务器同步空间
          </p>
          <input
            type="password"
            autoFocus
            value={passcodeInput}
            onChange={(e) => setPasscodeInput(e.target.value)}
            placeholder="输入个人访问口令"
            className="mt-5 w-full h-10 px-3.5 text-[13.5px] bg-white border border-black/[0.14] rounded-[8px] focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/18"
          />
          {passcodeError && <p className="mt-2 text-[12px] text-[#DC2626]">{passcodeError}</p>}
          <button
            type="submit"
            className="mt-4 w-full h-10 rounded-[8px] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] hover:from-[#0E7DF7] hover:to-[#006BE0] text-white text-[13.5px] font-medium shadow-[0_1px_2px_rgba(0,122,255,0.28)] transition-all cursor-pointer"
          >
            解锁同步空间
          </button>
        </form>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="h-screen w-screen bg-white flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-[#1A88FF] to-[#007AFF] text-white flex items-center justify-center shadow-[0_2px_6px_rgba(0,122,255,0.28)]">
            <Server className="w-5 h-5" />
          </div>
          <span className="text-[13px] text-[#86868B]">正在连接局域网主服务器并同步全局块索引...</span>
        </div>
      </div>
    );
  }

  return (
    <div
      className="h-screen w-screen overflow-hidden flex bg-white text-[#1D1D1F]"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDraggingOver) setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setIsDraggingOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        const dropped = Array.from(e.dataTransfer.files || []);
        if (dropped.length > 0) {
          handleUploadFiles(dropped);
        }
      }}
    >
      {/* Hidden File & Directory Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const picked = Array.from(e.target.files || []);
          e.target.value = '';
          if (picked.length > 0) handleUploadFiles(picked);
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          const picked = Array.from(e.target.files || []);
          e.target.value = '';
          if (picked.length > 0) handleUploadFiles(picked);
        }}
      />

      {/* Left macOS Finder Sidebar */}
      <Sidebar
        activeSection={activeSection}
        selectedFolderId={selectedFolderId}
        onSelectSection={(sec) => {
          setActiveSection(sec);
          setSelectedFolderId(null);
          if (sec !== 'all' && sec !== 'videos' && sec !== 'documents') {
            setSelectedFileId(null);
          }
        }}
        onSelectFolder={(folderId) => {
          setActiveSection('all');
          setSelectedFolderId(folderId);
          setSelectedFileId(null);
        }}
        counts={counts}
        devices={devices}
        syncFolders={syncFolders}
        storage={storage}
        wsConnected={wsConnected}
      />

      {/* Right Main Area */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        <TopToolbar
          activeSection={activeSection}
          selectedFolder={selectedFolder}
          onClearFolder={() => {
            setActiveSection('all');
            setSelectedFolderId(null);
          }}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          devices={devices}
          activeDeviceId={activeDeviceId}
          onChangeActiveDevice={setActiveDeviceId}
          onTriggerFileUpload={() => fileInputRef.current?.click()}
          onTriggerFolderUpload={() => folderInputRef.current?.click()}
        />

        <div className="flex-1 min-h-0 flex overflow-hidden relative">
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden bg-white">
            <main className="flex-1 min-w-0 overflow-y-auto bg-white">
              {isFileBrowser && (
                <>
                  {viewMode === 'grid' ? (
                    <FileGridView
                      files={visibleFiles}
                      selectedFileId={selectedFileId}
                      selectedFolder={selectedFolder}
                      onSelectFile={(f) => setSelectedFileId(f.id)}
                      onToggleStorageMode={handleToggleStorageMode}
                      onUploadClick={() => fileInputRef.current?.click()}
                    />
                  ) : (
                    <FileListView
                      files={visibleFiles}
                      selectedFileId={selectedFileId}
                      selectedFolder={selectedFolder}
                      onSelectFile={(f) => setSelectedFileId(f.id)}
                      onToggleStorageMode={handleToggleStorageMode}
                      onDownloadFile={handleDownloadFile}
                      onUploadClick={() => fileInputRef.current?.click()}
                    />
                  )}
                </>
              )}

              {activeSection === 'transfers' && (
                <TransferDashboard
                  transfers={transfers}
                  storage={storage}
                  throughputHistory={throughputHistory}
                  linkMode={linkMode}
                  compressionEnabled={compressionEnabled}
                  onChangeLinkMode={(mode) => {
                    setLinkMode(mode);
                    handleSaveSettings({ defaultLinkMode: mode });
                  }}
                  onToggleCompression={(enabled) => {
                    setCompressionEnabled(enabled);
                    handleSaveSettings({ remoteCompression: enabled });
                  }}
                  onPause={handlePauseTransfer}
                  onResume={handleResumeTransfer}
                  onCancel={handleCancelTransfer}
                  onRunDeltaTest={handleRunDeltaTest}
                  onTriggerFileUpload={() => fileInputRef.current?.click()}
                />
              )}

              {activeSection === 'storage' && (
                <StorageOptimizer
                  files={files}
                  storage={storage}
                  settings={settings}
                  onToggleStorageMode={handleToggleStorageMode}
                  onReclaimColdVideos={handleReclaimColdVideos}
                  onSaveSettings={handleSaveSettings}
                />
              )}

              {activeSection === 'conflicts' && (
                <ConflictsView
                  files={files}
                  onResolveConflict={handleResolveConflict}
                  onSelectFile={(f) => {
                    setActiveSection('all');
                    setSelectedFileId(f.id);
                  }}
                />
              )}

              {activeSection === 'devices' && authToken && (
                <DevicesAndAgentView
                  devices={devices}
                  syncFolders={syncFolders}
                  settings={settings}
                  authToken={authToken}
                  onAddDevice={handleAddDevice}
                  onUpdateDevice={handleUpdateDevice}
                  onDeleteDevice={handleDeleteDevice}
                  onRotateDeviceToken={handleRotateDeviceToken}
                  onAddSyncFolder={handleAddSyncFolder}
                  onUpdateSyncFolder={handleUpdateSyncFolder}
                  onDeleteSyncFolder={handleDeleteSyncFolder}
                  onOpenSyncFolder={handleOpenSyncFolder}
                  onRequestPairingCode={handleRequestPairingCode}
                  onRedeemPairingCode={handleRedeemPairingCode}
                  onSaveSettings={handleSaveSettings}
                  onSavePasscode={handleSavePasscode}
                />
              )}
            </main>

            {/* Quiet Authentic macOS Finder Bottom Status Bar (File Views Only) */}
            {isFileBrowser && (
              <footer className="h-[28px] px-5 border-t border-black/[0.07] bg-[#FBFBFD] flex items-center justify-between text-[11px] text-[#86868B] tabular-nums shrink-0 select-none">
                <div className="flex items-center gap-2 min-w-0 truncate">
                  <span>{visibleFiles.length} 个项目</span>
                  <span aria-hidden="true">·</span>
                  {selectedFile ? (
                    <span className="text-[#1D1D1F] truncate">
                      已选「{selectedFile.name}」({formatBytes(selectedFile.sizeBytes, 1)})
                    </span>
                  ) : (
                    <span>
                      当前视图共{' '}
                      {formatBytes(
                        visibleFiles.reduce((sum, f) => sum + f.sizeBytes, 0),
                        1
                      )}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span>
                    本机可用 {formatBytes(Math.max(0, storage.localCapacityBytes - storage.localUsedBytes), 1)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{wsConnected ? '局域网实时同步中' : '正在重连局域网主服'}</span>
                </div>
              </footer>
            )}
          </div>

          {/* Right macOS Finder Quick Look / Inspector Drawer */}
          {isFileBrowser && authToken && (
            <FileInspectorDrawer
              file={selectedFile}
              syncFolders={syncFolders}
              authToken={authToken}
              onClose={() => setSelectedFileId(null)}
              onToggleStorageMode={handleToggleStorageMode}
              onDownloadFile={handleDownloadFile}
              onSimulateConflict={handleSimulateConflict}
              onRestoreVersion={handleRestoreVersion}
              onUpdateFile={handleUpdateFile}
              onDeleteFile={handleDeleteFile}
            />
          )}

          {/* Drag-and-Drop Overlay */}
          {isDraggingOver && (
            <div className="absolute inset-3 z-40 rounded-2xl border-2 border-dashed border-[#007AFF] bg-[#007AFF]/[0.06] backdrop-blur-xs flex flex-col items-center justify-center pointer-events-none">
              <div className="w-12 h-12 rounded-2xl bg-white shadow-sm flex items-center justify-center text-[#007AFF] mb-3">
                <Upload className="w-6 h-6" />
              </div>
              <p className="text-[15px] font-semibold text-[#1D1D1F]">
                松开即可启动局域网分块增量上传
              </p>
              <p className="text-[12.5px] text-[#6E6E73] mt-1">
                视频将自动截取首帧缩略图与时长，支持断点续传并实时推送至所有局域网电脑
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Subtle macOS Floating Feedback Toast */}
      {toastMessage && (
        <div className="fixed bottom-9 right-5 z-50 max-w-md px-4 py-2.5 rounded-xl bg-[#1D1D1F]/92 text-white text-[12.5px] shadow-[0_8px_24px_rgba(0,0,0,0.16)] backdrop-blur-md">
          {toastMessage}
        </div>
      )}
    </div>
  );
}

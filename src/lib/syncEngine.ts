import {
  classifyFileCategory,
  computeSyncthingBlockSize,
  type LinkMode,
  type SyncFile,
  type TransferSession,
} from '../shared/types';

export interface ActiveUploadContext {
  file: File;
  blockSize: number;
  blockHashes: string[];
  paused: boolean;
  cancelled: boolean;
  abortController: AbortController | null;
}

const activeUploadMap = new Map<string, ActiveUploadContext>();

export async function sha256Buffer(buffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Generates a crisp downscaled JPEG thumbnail (max 640px) directly in the browser for uploaded images
 * so thumbnails load instantaneously in both grid and list views.
 */
export async function extractImageThumbnail(file: File): Promise<string | null> {
  if (classifyFileCategory(file.name, file.type) !== 'image') {
    return null;
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    let finished = false;

    const cleanup = (result: string | null) => {
      if (finished) return;
      finished = true;
      URL.revokeObjectURL(objectUrl);
      resolve(result);
    };

    const timeout = window.setTimeout(() => cleanup(null), 5000);

    img.onload = () => {
      window.clearTimeout(timeout);
      try {
        const maxDim = 640;
        const w = img.naturalWidth || 1;
        const h = img.naturalHeight || 1;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        cleanup(dataUrl.length <= 512 * 1024 ? dataUrl : null);
      } catch {
        cleanup(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timeout);
      cleanup(null);
    };

    img.src = objectUrl;
  });
}

/**
 * Automatically extracts a representative video frame (16:9 JPEG data URL) and exact duration
 * directly in the browser using HTML5 <video> + <canvas>.
 */
export async function extractVideoFrameAndDuration(
  file: File
): Promise<{ thumbnailUrl: string | null; durationSec: number | null }> {
  const category = classifyFileCategory(file.name, file.type);
  if (category === 'image') {
    const thumbnailUrl = await extractImageThumbnail(file);
    return { thumbnailUrl, durationSec: null };
  }
  if (category !== 'video') {
    return { thumbnailUrl: null, durationSec: null };
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    let finished = false;
    const cleanup = (result: { thumbnailUrl: string | null; durationSec: number | null }) => {
      if (finished) return;
      finished = true;
      URL.revokeObjectURL(objectUrl);
      video.removeAttribute('src');
      video.load();
      resolve(result);
    };

    const timeout = window.setTimeout(() => {
      cleanup({ thumbnailUrl: null, durationSec: Number.isFinite(video.duration) ? Math.round(video.duration) : null });
    }, 6000);

    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      const targetTime = duration > 1.5 ? Math.min(2.0, duration * 0.15) : 0.1;
      try {
        video.currentTime = targetTime;
      } catch {
        window.clearTimeout(timeout);
        cleanup({ thumbnailUrl: null, durationSec: duration ? Math.round(duration) : null });
      }
    };

    video.onseeked = () => {
      window.clearTimeout(timeout);
      try {
        const canvas = document.createElement('canvas');
        const targetW = 640;
        const targetH = 360;
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup({ thumbnailUrl: null, durationSec: Number.isFinite(video.duration) ? Math.round(video.duration) : null });
          return;
        }
        const vw = video.videoWidth || targetW;
        const vh = video.videoHeight || targetH;
        const scale = Math.max(targetW / vw, targetH / vh);
        const drawW = vw * scale;
        const drawH = vh * scale;
        const dx = (targetW - drawW) / 2;
        const dy = (targetH - drawH) / 2;
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(video, dx, dy, drawW, drawH);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        cleanup({
          thumbnailUrl: dataUrl,
          durationSec: Number.isFinite(video.duration) ? Math.round(video.duration) : null,
        });
      } catch {
        cleanup({ thumbnailUrl: null, durationSec: Number.isFinite(video.duration) ? Math.round(video.duration) : null });
      }
    };

    video.onerror = () => {
      window.clearTimeout(timeout);
      cleanup({ thumbnailUrl: null, durationSec: null });
    };
  });
}

export interface UploadFileOptions {
  file: File;
  folder: string;
  folderId?: string | null;
  deviceId: string;
  deviceName: string;
  linkMode: LinkMode;
  compressionEnabled: boolean;
  authToken: string;
  baseVersion?: number | null;
  onSessionUpdate?: (session: TransferSession) => void;
  onSpeedSample?: (bytesPerSec: number, deltaSavedBytes: number) => void;
  onCompleted?: (file: SyncFile, session: TransferSession) => void;
  onError?: (message: string) => void;
}

export async function startResumableBlockUpload(opts: UploadFileOptions): Promise<string | null> {
  const {
    file,
    folder,
    folderId = null,
    deviceId,
    deviceName,
    linkMode,
    compressionEnabled,
    authToken,
    baseVersion = null,
    onSessionUpdate,
    onSpeedSample,
    onCompleted,
    onError,
  } = opts;

  try {
    // 1. Auto-capture video frame thumbnail or compressed image thumbnail
    const { thumbnailUrl, durationSec } = await extractVideoFrameAndDuration(file);

    // 2. Compute Syncthing BEP v1 dynamic block size & SHA-256 hash list
    const blockSize = computeSyncthingBlockSize(file.size);
    const totalBlocks = Math.max(1, Math.ceil(file.size / blockSize));
    const blockHashes: string[] = [];

    for (let i = 0; i < totalBlocks; i++) {
      const start = i * blockSize;
      const end = Math.min(file.size, start + blockSize);
      const buf = await file.slice(start, end).arrayBuffer();
      blockHashes.push(await sha256Buffer(buf));
    }

    const cat = classifyFileCategory(file.name, file.type);
    const fallbackFolder = cat === 'video' ? '视频' : cat === 'image' ? '图片' : '我的同步目录';
    const cleanFolder = folder.replace(/^\/+|\/+$/g, '') || fallbackFolder;
    const relPath = `${cleanFolder}/${file.name}`;

    // 3. Handshake with Master Server to discover existing blocks (delta sync)
    const initRes = await fetch('/api/transfers/init', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        fileName: file.name,
        relPath,
        folder: cleanFolder,
        folderId,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        blockSize,
        blockHashes,
        durationSec,
        thumbnailUrl,
        deviceId,
        deviceName,
        linkMode,
        compressionEnabled,
        baseVersion,
      }),
    });

    if (!initRes.ok) {
      const errData = await initRes.json().catch(() => ({}));
      throw new Error(errData.error || `初始化分块传输失败 (${initRes.status})`);
    }

    const { session, missingIndices } = (await initRes.json()) as {
      session: TransferSession;
      missingIndices: number[];
      reusedIndices: number[];
    };

    onSessionUpdate?.(session);

    const ctx: ActiveUploadContext = {
      file,
      blockSize,
      blockHashes,
      paused: false,
      cancelled: false,
      abortController: null,
    };
    activeUploadMap.set(session.id, ctx);

    await pumpMissingBlocks({
      sessionId: session.id,
      missingIndices,
      linkMode,
      authToken,
      onSessionUpdate,
      onSpeedSample,
      onCompleted,
      onError,
    });

    return session.id;
  } catch (err) {
    onError?.(err instanceof Error ? err.message : '文件上传失败');
    return null;
  }
}

async function pumpMissingBlocks(params: {
  sessionId: string;
  missingIndices: number[];
  linkMode: LinkMode;
  authToken: string;
  onSessionUpdate?: (session: TransferSession) => void;
  onSpeedSample?: (bytesPerSec: number, deltaSavedBytes: number) => void;
  onCompleted?: (file: SyncFile, session: TransferSession) => void;
  onError?: (message: string) => void;
}): Promise<void> {
  const { sessionId, missingIndices, linkMode, authToken, onSessionUpdate, onSpeedSample, onCompleted, onError } = params;
  const ctx = activeUploadMap.get(sessionId);
  if (!ctx) return;

  for (const idx of missingIndices) {
    if (ctx.paused || ctx.cancelled) {
      return;
    }

    const start = idx * ctx.blockSize;
    const end = Math.min(ctx.file.size, start + ctx.blockSize);
    const sliceBuf = await ctx.file.slice(start, end).arrayBuffer();

    const controller = new AbortController();
    ctx.abortController = controller;
    const t0 = performance.now();

    try {
      const putRes = await fetch(`/api/transfers/${sessionId}/block/${idx}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/octet-stream',
          Authorization: `Bearer ${authToken}`,
          'X-Block-Hash': ctx.blockHashes[idx],
        },
        body: sliceBuf,
        signal: controller.signal,
      });

      if (!putRes.ok) {
        const errData = await putRes.json().catch(() => ({}));
        throw new Error(errData.error || `块 #${idx} 上传失败`);
      }

      const data = (await putRes.json()) as { session: TransferSession };
      const elapsedSec = Math.max(0.015, (performance.now() - t0) / 1000);
      const instantBps = Math.round(sliceBuf.byteLength / elapsedSec);
      onSpeedSample?.(instantBps, data.session.bytesSavedDelta);
      onSessionUpdate?.(data.session);

      if (linkMode === 'remote' && missingIndices.length > 3) {
        await new Promise((r) => window.setTimeout(r, 95));
      } else if (missingIndices.length > 6) {
        await new Promise((r) => window.setTimeout(r, 25));
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError' || ctx.paused || ctx.cancelled) {
        return;
      }
      onError?.(err instanceof Error ? err.message : '传输中断，可随时点击继续');
      return;
    }
  }

  if (ctx.paused || ctx.cancelled) return;

  const completeRes = await fetch(`/api/transfers/${sessionId}/complete`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${authToken}`,
    },
  });
  if (!completeRes.ok) {
    const errData = await completeRes.json().catch(() => ({}));
    onError?.(errData.error || '主服务器合并文件失败');
    return;
  }

  const done = (await completeRes.json()) as { file: SyncFile; session: TransferSession };
  activeUploadMap.delete(sessionId);
  onSessionUpdate?.(done.session);
  onCompleted?.(done.file, done.session);
}

export async function pauseTransfer(sessionId: string, authToken: string): Promise<TransferSession | null> {
  const ctx = activeUploadMap.get(sessionId);
  if (ctx) {
    ctx.paused = true;
    ctx.abortController?.abort();
  }
  const res = await fetch(`/api/transfers/${sessionId}/pause`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${authToken}` },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { session: TransferSession };
  return data.session;
}

export async function resumeTransfer(
  sessionId: string,
  authToken: string,
  callbacks: {
    onSessionUpdate?: (session: TransferSession) => void;
    onSpeedSample?: (bytesPerSec: number, deltaSavedBytes: number) => void;
    onCompleted?: (file: SyncFile, session: TransferSession) => void;
    onError?: (message: string) => void;
  }
): Promise<boolean> {
  const ctx = activeUploadMap.get(sessionId);
  const res = await fetch(`/api/transfers/${sessionId}/resume`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${authToken}` },
  });
  if (!res.ok) return false;
  const { session, missingIndices } = (await res.json()) as {
    session: TransferSession;
    missingIndices: number[];
  };
  callbacks.onSessionUpdate?.(session);

  if (!ctx) {
    callbacks.onError?.('刷新后本地文件句柄已释放，重新拖入同名文件即可自动续传。');
    return false;
  }

  ctx.paused = false;
  await pumpMissingBlocks({
    sessionId,
    missingIndices,
    linkMode: session.linkMode,
    authToken,
    ...callbacks,
  });
  return true;
}

export async function cancelTransfer(sessionId: string, authToken: string): Promise<TransferSession | null> {
  const ctx = activeUploadMap.get(sessionId);
  if (ctx) {
    ctx.cancelled = true;
    ctx.abortController?.abort();
    activeUploadMap.delete(sessionId);
  }
  const res = await fetch(`/api/transfers/${sessionId}/cancel`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${authToken}` },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { session: TransferSession };
  return data.session;
}

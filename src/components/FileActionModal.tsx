import { useEffect, useState } from 'react';
import { AlertTriangle, Pencil, Trash2, X } from 'lucide-react';
import type { SyncFile } from '../shared/types';

export type FileDialogState =
  | { type: 'rename'; file: SyncFile }
  | { type: 'delete'; file: SyncFile }
  | null;

interface FileActionModalProps {
  dialog: FileDialogState;
  onClose: () => void;
  onConfirmRename: (file: SyncFile, newName: string) => Promise<{ ok: boolean; error?: string }>;
  onConfirmDelete: (file: SyncFile) => Promise<void>;
}

export function FileActionModal({
  dialog,
  onClose,
  onConfirmRename,
  onConfirmDelete,
}: FileActionModalProps) {
  const [nameDraft, setNameDraft] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (dialog?.type === 'rename') {
      setNameDraft(dialog.file.name);
      setErrorMsg('');
    }
    setSubmitting(false);
  }, [dialog]);

  useEffect(() => {
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, onClose]);

  if (!dialog) return null;

  if (dialog.type === 'rename') {
    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = nameDraft.trim();
      if (!trimmed || trimmed === dialog.file.name) {
        onClose();
        return;
      }
      setSubmitting(true);
      const res = await onConfirmRename(dialog.file, trimmed);
      setSubmitting(false);
      if (res.ok) {
        onClose();
      } else {
        setErrorMsg(res.error || '重命名失败');
      }
    };

    return (
      <div
        className="fixed inset-0 z-50 bg-black/30 backdrop-blur-xs flex items-center justify-center p-4"
        onClick={onClose}
      >
        <form
          onSubmit={handleSubmit}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-[380px] rounded-2xl bg-white border border-black/[0.08] shadow-[0_18px_48px_rgba(0,0,0,0.18)] p-5"
        >
          <div className="flex items-center justify-between mb-3.5">
            <div className="flex items-center gap-2 text-[14.5px] font-semibold text-[#1D1D1F]">
              <Pencil className="w-4 h-4 text-[#007AFF]" />
              <span>重命名文件</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.05] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <input
            type="text"
            autoFocus
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            className="w-full h-9 px-3 text-[13px] bg-white border border-black/[0.15] rounded-[8px] focus:outline-none focus:border-[#007AFF] focus:ring-3 focus:ring-[#007AFF]/15"
          />
          {errorMsg && <p className="mt-2 text-[12px] text-[#DC2626]">{errorMsg}</p>}

          <div className="mt-4 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-3.5 rounded-[7px] border border-black/[0.12] bg-white hover:bg-[#F5F5F7] text-[12.5px] text-[#1D1D1F] cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting || !nameDraft.trim()}
              className="h-8 px-4 rounded-[7px] bg-[#007AFF] hover:bg-[#0066D6] text-white text-[12.5px] font-medium cursor-pointer disabled:opacity-50"
            >
              {submitting ? '保存中...' : '确定'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // Delete confirmation modal
  const handleDelete = async () => {
    setSubmitting(true);
    await onConfirmDelete(dialog.file);
    setSubmitting(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/30 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[380px] rounded-2xl bg-white border border-black/[0.08] shadow-[0_18px_48px_rgba(0,0,0,0.18)] p-5"
      >
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[14.5px] font-semibold text-[#1D1D1F]">删除文件</h3>
            <p className="text-[12.5px] text-[#6E6E73] mt-1 leading-relaxed break-all">
              确定要从同步空间移除「<span className="text-[#1D1D1F] font-medium">{dialog.file.name}</span>」吗？此操作会同步到局域网内所有电脑。
            </p>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3.5 rounded-[7px] border border-black/[0.12] bg-white hover:bg-[#F5F5F7] text-[12.5px] text-[#1D1D1F] cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleDelete}
            className="h-8 px-4 rounded-[7px] bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{submitting ? '删除中...' : '确认删除'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

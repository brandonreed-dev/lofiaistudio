import { useState } from 'react';
import { FolderOpen, Plus, Trash2 } from 'lucide-react';
import {
  createChatFolder,
  deleteChatFolder,
  fetchChatFolders,
  type ChatFolderRecord,
} from '@/lib/services/chatService';

interface ChatFolderManagerProps {
  isOpen: boolean;
  onClose: () => void;
  onRefresh: () => void;
}

export function ChatFolderManager({ isOpen, onClose, onRefresh }: ChatFolderManagerProps) {
  const [name, setName] = useState('');
  const [folders, setFolders] = useState<ChatFolderRecord[]>([]);

  const loadFolders = async () => {
    try {
      setFolders(await fetchChatFolders());
    } catch {
      // ignore — leave the previous list
    }
  };

  if (!isOpen) return null;

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors mb-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[13px] font-semibold">
          <FolderOpen size={14} />
          Folders
        </div>
        <button
          className="relative flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={onClose}
        >
          ✕
        </button>
      </div>
      <div className="mb-1.5 text-[11px] text-[var(--text-2)]">Create folders and organize your chat sessions.</div>
      <div className="flex gap-1">
        <input
          className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors flex-1"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Folder name"
        />
        <button
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          onClick={async () => {
            if (!name.trim()) return;
            await createChatFolder({ id: crypto.randomUUID(), name: name.trim(), sessionIds: [] });
            setName('');
            loadFolders();
            onRefresh();
          }}
        >
          <Plus size={12} /> Add
        </button>
      </div>
      {folders.length === 0 ? (
        <div className="mt-2 text-[11px] text-[var(--text-3)]">No folders yet.</div>
      ) : (
        <div className="mt-2 flex flex-col gap-1">
          {folders.map((f) => (
            <div
              key={f.id}
              className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1 transition-colors hover:bg-[var(--bg-2)]"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs font-semibold">{f.name}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-[var(--text-2)]">
                  {f.sessionIds.length} sessions
                </div>
              </div>
              <button
                className="relative flex h-4 w-4 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-3)] transition-colors hover:bg-[var(--bg-3)]"
                title="Delete folder"
                onClick={async () => {
                  await deleteChatFolder(f.id);
                  loadFolders();
                  onRefresh();
                }}
              >
                <Trash2 size={10} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

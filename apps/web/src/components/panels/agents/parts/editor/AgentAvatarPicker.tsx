import * as Dialog from '@radix-ui/react-dialog';
import { useMemo, useState } from 'react';
import { ArrowUp, Image as ImageIcon, Upload, X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaProps } from '@/lib/studioUrl';
import { useStorageDirectory, useStorageSources } from '@/lib/queries/storage';
import { uploadToStorage } from '@/lib/services/storageUpload';

/**
 * Pick an agent avatar from Storage or upload a new one.
 *
 * The editor used to expose a raw URL field, which asked the user to know where the server's
 * media mount lives. This picker lists the real image files the Storage panel already browses
 * (their `mediaUrl` is server-built and only present when the file can actually be served),
 * and uploads into an `avatars` subfolder of the chosen source.
 */
export function AgentAvatarPicker({
  value,
  onChange,
  onClose,
}: {
  value: string | undefined;
  onChange: (url: string | undefined) => void;
  onClose: () => void;
}) {
  const { data: sources = [] } = useStorageSources();
  const available = sources.filter((source) => source.exists);
  const [sourceId, setSourceId] = useState(available[0]?.id ?? 'lofiaistudio');
  const [path, setPath] = useState('');
  const [url, setUrl] = useState(value ?? '');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data: directory } = useStorageDirectory(sourceId, path);
  const origin = getStudioOrigin();

  const files = useMemo(() => directory?.files ?? [], [directory]);
  const images = useMemo(
    () => files.filter((file) => file.type === 'file' && file.mimeCategory === 'image' && file.mediaUrl),
    [files],
  );
  const folders = files.filter((file) => file.type === 'directory');
  const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';

  const upload = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const result = await uploadToStorage({ sourceId, file, filename: file.name, subPath: 'avatars' });
      const mediaUrl =
        result.mediaUrl ?? `/api/files/${sourceId}/avatars/${file.name.split('/').map(encodeURIComponent).join('/')}`;
      onChange(mediaUrl);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/55" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[91] flex max-h-[90vh] w-[min(720px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[12px] border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]">
          <div className="flex items-start gap-3 border-b border-[var(--border-c)] px-5 py-3.5">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-[15px] font-semibold">Choose an avatar</Dialog.Title>
              <Dialog.Description className="text-[11.5px] text-[var(--text-3)]">
                Pick an image from Storage, upload one, or paste a URL.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close avatar picker"
                className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-[var(--text-2)] hover:bg-[var(--bg-3)]"
              >
                <X size={14} />
              </button>
            </Dialog.Close>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-c)] px-5 py-2.5">
            <Select
              className="h-8 w-48"
              aria-label="Storage source"
              value={sourceId}
              onChange={(event) => {
                setSourceId(event.target.value);
                setPath('');
              }}
            >
              {(available.length > 0 ? available : sources).map((source) => (
                <option key={source.id} value={source.id}>
                  {source.label}
                </option>
              ))}
            </Select>
            {path && (
              <button
                type="button"
                onClick={() => setPath(parent)}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2 text-xs font-semibold"
              >
                <ArrowUp size={12} /> Up
              </button>
            )}
            <span className="truncate text-[11px] text-[var(--text-3)]">/{path}</span>
            <label className="ml-auto inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[12px] font-semibold text-white">
              <Upload size={12} /> {uploading ? 'Uploading…' : 'Upload'}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void upload(file);
                }}
              />
            </label>
          </div>

          <div className="min-h-[220px] flex-1 overflow-y-auto p-4">
            {folders.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-1.5">
                {folders.map((folder) => (
                  <button
                    key={folder.relativePath}
                    type="button"
                    onClick={() => setPath(folder.relativePath)}
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2 text-[11.5px] font-semibold text-[var(--text-1)]"
                  >
                    {folder.name}
                  </button>
                ))}
              </div>
            )}

            {images.length === 0 ? (
              <div className="grid place-items-center py-10 text-center text-xs text-[var(--text-3)]">
                <ImageIcon size={22} className="mb-2 opacity-60" />
                No images in this folder. Upload one above.
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-2">
                {images.map((file) => (
                  <button
                    key={file.relativePath}
                    type="button"
                    aria-label={`Use ${file.name}`}
                    aria-pressed={value === file.mediaUrl}
                    onClick={() => {
                      onChange(file.mediaUrl);
                      onClose();
                    }}
                    className={`overflow-hidden rounded-lg border-2 bg-[var(--bg-2)] p-1 text-left transition-colors ${
                      value === file.mediaUrl
                        ? 'border-[var(--accent)]'
                        : 'border-transparent hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <img
                      {...studioMediaProps(origin, file.mediaUrl)}
                      alt=""
                      className="aspect-square w-full rounded object-cover"
                    />
                    <span className="mt-1 block truncate text-[10.5px] text-[var(--text-2)]">{file.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-[var(--border-c)] p-4">
            <Field label="Or paste an image URL">
              <div className="flex gap-2">
                <Input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://…" />
                <button
                  type="button"
                  disabled={!url.trim()}
                  onClick={() => {
                    onChange(url.trim());
                    onClose();
                  }}
                  className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[12px] font-semibold disabled:opacity-50"
                >
                  Use URL
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChange(undefined);
                    onClose();
                  }}
                  className="inline-flex h-8 cursor-pointer items-center rounded-md px-2 text-[12px] font-semibold text-[var(--text-2)] hover:bg-[var(--bg-3)]"
                >
                  Clear
                </button>
              </div>
            </Field>
            {error && <p className="mt-2 text-xs text-[var(--red)]">{error}</p>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

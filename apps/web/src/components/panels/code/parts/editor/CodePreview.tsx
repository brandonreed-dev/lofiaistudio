import { Box, Copy, ExternalLink, FileWarning, Music } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaProps } from '@/lib/studioUrl';
import { useCodeStore } from '@/stores/codeStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { formatBytes } from '@/components/ui/feedback';
import { pathForView } from '@/routes/routePaths';

/**
 * The preview for a file the editor cannot hold.
 *
 * Rendered from the buffer's own `mediaUrl`, which the **server** only sets when it can
 * actually serve the file — so this never points at a URL that 404s. When it is absent
 * (a workspace outside the served outputs mount) the panel says so instead of showing a
 * broken image, and the deep links reuse the router-state contract the Storage panel
 * already uses, so the target panel opens the file the same way it does from there.
 */
export function CodePreview() {
  const buffer = useCodeStore((s) => s.buffers.find((b) => b.id === s.activeBufferId) ?? null);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const navigate = useNavigate();

  if (!buffer) return null;
  const { name, path, category, mediaUrl, size } = buffer;
  const origin = getStudioOrigin();

  const button =
    'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors';

  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(path);
      pushToast(`Copied ${path}`);
    } catch {
      pushToast('Could not copy the path — clipboard access was refused');
    }
  };

  const openIn = (view: 'image' | 'video' | '3d') => {
    if (!mediaUrl) return;
    const key = view === 'image' ? 'previewImageUrl' : view === 'video' ? 'previewVideoUrl' : 'previewModelUrl';
    const nameKey = view === 'image' ? 'previewImageName' : view === 'video' ? 'previewVideoName' : 'previewModelName';
    navigate(pathForView(view), { state: { [key]: mediaUrl, [nameKey]: name } });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-auto bg-[var(--bg-1)] p-6 text-center">
      {mediaUrl && category === 'image' && (
        <img
          {...studioMediaProps(origin, mediaUrl)}
          alt={name}
          className="max-h-[60%] max-w-[80%] rounded-[10px] border border-[var(--border-c)]"
        />
      )}
      {mediaUrl && category === 'video' && (
        <video
          controls
          {...studioMediaProps(origin, mediaUrl)}
          className="max-h-[60%] max-w-[80%] rounded-[10px] border border-[var(--border-c)]"
        >
          <track kind="captions" />
        </video>
      )}
      {mediaUrl && category === 'audio' && (
        <audio controls {...studioMediaProps(origin, mediaUrl)} className="w-[min(520px,80%)]" />
      )}
      {!mediaUrl && <FileWarning size={32} className="text-[var(--text-3)]" aria-hidden />}
      {mediaUrl && category === 'model3d' && <Box size={32} className="text-[var(--accent)]" aria-hidden />}
      {!mediaUrl && category === 'audio' && <Music size={32} className="text-[var(--text-3)]" aria-hidden />}

      <div>
        <div className="text-[13px] font-semibold text-[var(--text-0)]">{name}</div>
        <div className="mt-0.5 text-xs text-[var(--text-3)]">
          {category}
          {size != null && ` · ${formatBytes(size)}`}
          {mediaUrl ? ' · not editable as text' : ' · not served by the workspace media mount'}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {category === 'image' && mediaUrl && (
          <button type="button" className={button} onClick={() => openIn('image')}>
            <ExternalLink size={13} />
            Open in Image
          </button>
        )}
        {category === 'video' && mediaUrl && (
          <button type="button" className={button} onClick={() => openIn('video')}>
            <ExternalLink size={13} />
            Open in Video
          </button>
        )}
        {category === 'model3d' && mediaUrl && (
          <button type="button" className={button} onClick={() => openIn('3d')}>
            <ExternalLink size={13} />
            Open in 3D Models
          </button>
        )}
        <button type="button" className={button} onClick={() => void copyPath()}>
          <Copy size={13} />
          Copy path
        </button>
      </div>
    </div>
  );
}

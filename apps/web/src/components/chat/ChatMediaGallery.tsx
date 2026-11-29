import { lazy, Suspense } from 'react';
import { Box, Download } from 'lucide-react';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaProps, studioMediaUrl } from '@/lib/studioUrl';
import type { ChatMediaItem } from './chatMedia';

// model-viewer is heavy and registers a custom element; it is only loaded when a reply actually
// contains a glTF link, so an ordinary text chat never pays for it.
const Model3DViewer = lazy(() =>
  import('@/components/panels/model3d/Model3DViewer').then((module) => ({ default: module.Model3DViewer })),
);

/** Images, audio, video and 3D models returned in a reply, below its markdown. */
export function ChatMediaGallery({ items }: { items: ChatMediaItem[] }) {
  if (items.length === 0) return null;
  const origin = getStudioOrigin();

  return (
    <div className="mt-2 flex flex-col gap-2">
      {items.map((item) => {
        if (item.kind === 'image') {
          return (
            <a
              key={item.url}
              href={studioMediaUrl(origin, item.url)}
              target="_blank"
              rel="noreferrer"
              className="block"
            >
              <img
                {...studioMediaProps(origin, item.url)}
                alt={item.alt}
                loading="lazy"
                className="max-h-[320px] w-full rounded-lg border border-[var(--border-c)] object-contain"
              />
            </a>
          );
        }
        if (item.kind === 'video') {
          return (
            <video
              key={item.url}
              {...studioMediaProps(origin, item.url)}
              controls
              className="max-h-[320px] w-full rounded-lg border border-[var(--border-c)]"
            />
          );
        }
        if (item.kind === 'audio') {
          return <audio key={item.url} {...studioMediaProps(origin, item.url)} controls className="w-full" />;
        }
        return (
          <div key={item.url} className="overflow-hidden rounded-lg border border-[var(--border-c)] bg-[var(--bg-2)]">
            <Suspense
              fallback={
                <div className="flex h-[220px] items-center justify-center gap-2 text-xs text-[var(--text-3)]">
                  <Box size={14} /> Loading 3D viewer…
                </div>
              }
            >
              <Model3DViewer src={studioMediaUrl(origin, item.url)} alt={item.alt} className="h-[260px] w-full" />
            </Suspense>
            <a
              href={studioMediaUrl(origin, item.url)}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 border-t border-[var(--border-c)] px-2 py-1.5 text-[11px] font-semibold text-[var(--text-2)] hover:text-[var(--accent)]"
            >
              <Download size={11} /> {item.alt}
            </a>
          </div>
        );
      })}
    </div>
  );
}

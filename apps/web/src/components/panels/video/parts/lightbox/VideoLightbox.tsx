import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useAppDialog } from '@/components/ui/dialog';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaProps } from '@/lib/studioUrl';
import type { GeneratedVideo } from '@/stores/videoStore';
import type { VideoActions } from '../../hooks/useVideoActions';
import { VideoDetails } from './VideoDetails';

interface VideoLightboxProps {
  video: GeneratedVideo | null;
  actions: VideoActions;
  onClose: () => void;
}

/**
 * The full-size viewer, shared by the generator's tiles and the history grid —
 * both write `videoStore.selectedVideo`, which is what opens this.
 *
 * Playback is the browser's own `<video controls>`, so the scrubber, the elapsed
 * time and the duration are the file's real ones rather than a synthetic
 * timeline. Radix Dialog gives it the focus trap, the scroll lock and Escape
 * handling, and the delete confirmation is the app's own `useAppDialog` (not
 * `window.confirm`). A delete removes the clip from the session's history; files
 * already saved to Storage are deliberately left alone, and the confirmation says
 * so.
 */
export function VideoLightbox({ video, actions, onClose }: VideoLightboxProps) {
  const { dialog, confirm } = useAppDialog();

  if (!video) return null;
  const origin = getStudioOrigin();

  const handleDelete = async () => {
    const confirmed = await confirm({
      title: 'Delete this video?',
      message: 'It is removed from this session’s history. Files already saved to Storage are not touched.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!confirmed) return;
    actions.remove(video);
    onClose();
  };

  return (
    <>
      <Dialog.Root
        open
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[92vh] w-[min(1040px,96vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] focus:outline-none md:flex-row">
            <Dialog.Title className="sr-only">Video details</Dialog.Title>
            <Dialog.Description className="sr-only">{video.prompt || 'Generated video'}</Dialog.Description>

            <div className="flex min-w-0 flex-1 items-center justify-center bg-black">
              <video
                {...studioMediaProps(origin, video.url)}
                controls
                autoPlay
                loop
                playsInline
                className="max-h-[50vh] w-full object-contain md:max-h-[92vh]"
              />
            </div>

            <div className="w-full overflow-y-auto p-4 md:w-[300px]">
              <VideoDetails video={video} actions={actions} onDelete={() => void handleDelete()} />
            </div>

            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close video"
                className="absolute right-3 top-3 flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-black/50 text-white transition-colors hover:bg-black/70"
              >
                <X size={16} />
              </button>
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {dialog}
    </>
  );
}

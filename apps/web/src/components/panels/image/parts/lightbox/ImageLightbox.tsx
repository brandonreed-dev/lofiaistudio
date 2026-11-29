import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useAppDialog } from '@/components/ui/dialog';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaProps } from '@/lib/studioUrl';
import type { GeneratedImage } from '@/stores/imageStore';
import type { ImageActions } from '../../hooks/useImageActions';
import { ImageDetails } from './ImageDetails';

interface ImageLightboxProps {
  image: GeneratedImage | null;
  actions: ImageActions;
  onClose: () => void;
}

/**
 * The full-size viewer, shared by the generator's tiles and the history grid —
 * both write `imageStore.selectedImage`, which is what opens this.
 *
 * Radix Dialog gives it the focus trap, the scroll lock and Escape handling, and
 * the delete confirmation is the app's own `useAppDialog` (not `window.confirm`).
 * A delete removes the image from the session's history; files already saved to
 * Storage are deliberately left alone, and the confirmation says so.
 */
export function ImageLightbox({ image, actions, onClose }: ImageLightboxProps) {
  const { dialog, confirm } = useAppDialog();

  if (!image) return null;
  const origin = getStudioOrigin();

  const handleDelete = async () => {
    const confirmed = await confirm({
      title: 'Delete this image?',
      message: 'It is removed from this session’s history. Files already saved to Storage are not touched.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!confirmed) return;
    actions.remove(image);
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
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[min(980px,96vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] focus:outline-none md:flex-row">
            <Dialog.Title className="sr-only">Image details</Dialog.Title>
            <Dialog.Description className="sr-only">{image.prompt || 'Generated image'}</Dialog.Description>

            <div className="flex min-w-0 flex-1 items-center justify-center bg-black">
              <img
                {...studioMediaProps(origin, image.url)}
                alt={image.prompt || 'Generated image'}
                className="max-h-[50vh] w-full object-contain md:max-h-[90vh]"
              />
            </div>

            <div className="w-full overflow-y-auto p-4 md:w-[300px]">
              <ImageDetails image={image} actions={actions} onDelete={() => void handleDelete()} />
            </div>

            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close image"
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

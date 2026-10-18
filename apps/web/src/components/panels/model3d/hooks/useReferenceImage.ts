import { useCallback, useRef, type ChangeEvent, DragEvent } from 'react';
import { useModel3DStore } from '@/stores/model3dStore';

/**
 * Reference image handling for image-to-3D: upload, drag & drop, remove. The
 * hidden file input ref is owned here and rendered by the prompt composer.
 *
 * There is no mode to set: attaching an image *is* what turns the next run into
 * image-to-3D (`model3dModeFor`).
 */
export function useReferenceImage() {
  const setReferenceImage = useModel3DStore((s) => s.setReferenceImage);
  const setReferenceImageFile = useModel3DStore((s) => s.setReferenceImageFile);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const readFile = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        setReferenceImage(event.target?.result as string);
        setReferenceImageFile(file);
      };
      reader.readAsDataURL(file);
    },
    [setReferenceImage, setReferenceImageFile],
  );

  const handleReferenceImageUpload = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;
      readFile(file);
      if (fileInputRef.current) fileInputRef.current.value = '';
    },
    [readFile],
  );

  const handleReferenceImageDrop = useCallback(
    (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const file = event.dataTransfer.files?.[0];
      if (file && file.type.startsWith('image/')) readFile(file);
    },
    [readFile],
  );

  const removeReferenceImage = useCallback(() => {
    setReferenceImage(null);
    setReferenceImageFile(null);
  }, [setReferenceImage, setReferenceImageFile]);

  return { fileInputRef, handleReferenceImageUpload, handleReferenceImageDrop, removeReferenceImage };
}

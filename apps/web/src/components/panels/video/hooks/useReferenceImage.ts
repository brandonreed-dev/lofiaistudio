import { useCallback, useRef, type ChangeEvent, DragEvent } from 'react';
import { useVideoStore } from '@/stores/videoStore';

/**
 * Reference image handling for image-to-video mode: upload, drag & drop,
 * remove. The hidden file input ref is owned here and rendered by the
 * reference image card.
 */
export function useReferenceImage() {
  const setReferenceImage = useVideoStore((s) => s.setReferenceImage);
  const setReferenceImageFile = useVideoStore((s) => s.setReferenceImageFile);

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
    (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      readFile(file);
      if (fileInputRef.current) fileInputRef.current.value = '';
    },
    [readFile],
  );

  const handleReferenceImageDrop = useCallback(
    (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const file = e.dataTransfer.files?.[0];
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

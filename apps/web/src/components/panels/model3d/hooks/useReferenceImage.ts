import { useCallback, useRef, type ChangeEvent } from 'react';
import { useModel3DStore } from '@/stores/model3dStore';

/**
 * Reference image upload for image-to-3d mode. The hidden file input ref is
 * owned here and rendered by the reference image card.
 */
export function useReferenceImage() {
  const setReferenceImage = useModel3DStore((s) => s.setReferenceImage);
  const setReferenceImageFile = useModel3DStore((s) => s.setReferenceImageFile);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        setReferenceImage(reader.result as string);
        setReferenceImageFile(file);
      };
      reader.readAsDataURL(file);
    },
    [setReferenceImage, setReferenceImageFile],
  );

  const removeReferenceImage = useCallback(() => {
    setReferenceImage(null);
    setReferenceImageFile(null);
  }, [setReferenceImage, setReferenceImageFile]);

  return { fileInputRef, handleFileUpload, removeReferenceImage };
}

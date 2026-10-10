import { Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import { useImageStore } from '@/stores/imageStore';
import { useReferenceImage } from '../../hooks/useReferenceImage';

/**
 * Reference image input for image-to-image mode. The upload/drop handlers and
 * file input ref come from `useReferenceImage`; the image data lives in the
 * store.
 */
export function ReferenceImageCard() {
  const referenceImage = useImageStore((s) => s.referenceImage);
  const referenceImageFile = useImageStore((s) => s.referenceImageFile);
  const { fileInputRef, handleReferenceImageUpload, handleReferenceImageDrop, removeReferenceImage } =
    useReferenceImage();

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-3.5">
      <div className="flex flex-col gap-2.5">
        <span className="text-xs font-medium text-[var(--text-2)]">Reference Image</span>
        <div
          className={`rounded-lg border-2 border-dashed border-[var(--border-c)] px-4 py-6 text-center ${referenceImage ? 'bg-[var(--bg-2)]' : 'bg-transparent'}`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleReferenceImageDrop}
        >
          {referenceImage ? (
            <div className="flex flex-col items-center gap-2">
              <img src={referenceImage} alt="Reference" className="max-h-[160px] max-w-full rounded-md" />
              {referenceImageFile && (
                <span className="text-[11px] text-[var(--text-3)]">{referenceImageFile?.name}</span>
              )}
              <button
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                onClick={removeReferenceImage}
              >
                <Trash2 size={14} />
                Remove
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <ImageIcon size={24} className="text-[var(--text-3)]" />
              <span className="text-[13px] text-[var(--text-2)]">Drop an image here or</span>
              <label className="cursor-pointer">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleReferenceImageUpload}
                />
                <span className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors">
                  <Upload size={14} />
                  Choose File
                </span>
              </label>
              <span className="text-[11px] text-[var(--text-3)]">
                Optional — if set, runs image-to-image; otherwise text-to-image
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

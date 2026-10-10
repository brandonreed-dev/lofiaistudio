import { Upload, X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { useModel3DStore } from '@/stores/model3dStore';
import { useReferenceImage } from '../../hooks/useReferenceImage';

/** Reference image upload for image-to-3d mode. */
export function ReferenceImageCard() {
  const referenceImage = useModel3DStore((s) => s.referenceImage);
  const { fileInputRef, handleFileUpload, removeReferenceImage } = useReferenceImage();

  return (
    <Field label="Reference Image">
      <div className="flex items-center gap-2.5">
        {referenceImage ? (
          <>
            <img
              src={referenceImage}
              alt="Reference"
              className="h-16 w-16 rounded-lg border border-[var(--border-c)] object-cover"
            />
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
              onClick={removeReferenceImage}
            >
              <X size={14} />
              Remove
            </button>
          </>
        ) : (
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={14} />
            Upload Image
          </button>
        )}
        <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileUpload} hidden />
      </div>
    </Field>
  );
}

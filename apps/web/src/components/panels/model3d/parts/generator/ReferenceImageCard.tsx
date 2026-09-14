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
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {referenceImage ? (
          <>
            <img
              src={referenceImage}
              alt="Reference"
              style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border-c)' }}
            />
            <button className="orch-btn" onClick={removeReferenceImage}>
              <X size={14} />Remove
            </button>
          </>
        ) : (
          <button className="orch-btn" onClick={() => fileInputRef.current?.click()}>
            <Upload size={14} />Upload Image
          </button>
        )}
        <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileUpload} hidden />
      </div>
    </Field>
  );
}

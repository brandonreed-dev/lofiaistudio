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
  const { fileInputRef, handleReferenceImageUpload, handleReferenceImageDrop, removeReferenceImage } = useReferenceImage();

  return (
    <div className="orch-card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <span style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500 }}>Reference Image</span>
        <div
          style={{
            border: '2px dashed var(--border-c)', borderRadius: 8,
            padding: '24px 16px', textAlign: 'center',
            background: referenceImage ? 'var(--bg-2)' : 'transparent',
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleReferenceImageDrop}
        >
          {referenceImage ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
              <img src={referenceImage} alt="Reference" style={{ maxWidth: '100%', maxHeight: 160, borderRadius: 6 }} />
              {referenceImageFile && <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{referenceImageFile?.name}</span>}
              <button className="orch-btn sm ghost" onClick={removeReferenceImage}>
                <Trash2 size={14} />Remove
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
              <ImageIcon size={24} style={{ color: 'var(--text-3)' }} />
              <span style={{ fontSize: 13, color: 'var(--text-2)' }}>Drop an image here or</span>
              <label style={{ cursor: 'pointer' }}>
                <input ref={fileInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleReferenceImageUpload} />
                <span className="orch-btn sm"><Upload size={14} />Choose File</span>
              </label>
              <span style={{ fontSize: 11, color: 'var(--text-3)' }}>Optional — if set, runs image-to-image; otherwise text-to-image</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { Box, FileDown, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import type { GeneratedModel3D } from '@/stores/model3dStore';
import { Model3DViewer, isViewable3DFormat, formatFor } from '../../Model3DViewer';
import { StarButton } from './StarButton';

interface ModelDetailProps {
  model: GeneratedModel3D;
  /** Rendered in the generator's single view; close returns to the grid. */
  onClose?: () => void;
  onRemove?: () => void;
  onLoadConfig?: () => void;
}

/** Detail card for a generated 3D model: viewer, read-only fields, actions. */
export function ModelDetail({ model, onClose, onRemove, onLoadConfig }: ModelDetailProps) {
  const format = formatFor(model);
  const viewable = isViewable3DFormat(format);

  return (
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div className="orch-card-header">
        <div className="orch-card-title">Model Detail</div>
        {onClose && <button className="orch-btn xs ghost" onClick={onClose}><X size={12} />Close</button>}
      </div>
      <div style={{ padding: 12 }}>
        {viewable ? (
          <Model3DViewer
            src={model.url}
            alt={model.prompt}
            style={{ width: '100%', height: 280, borderRadius: 8, background: 'var(--bg-3)' }}
          />
        ) : (
          <div style={{ height: 280, borderRadius: 8, background: 'var(--bg-3)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--text-2)' }}>
            <Box size={48} />
            <span style={{ fontSize: 12 }}>Preview unavailable for {format.toUpperCase()} — download to view</span>
          </div>
        )}
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Field label="Prompt">
          <textarea className="orch-textarea" rows={2} value={model.prompt} readOnly />
        </Field>
        {model.negativePrompt && (
          <Field label="Negative Prompt">
            <textarea className="orch-textarea" rows={2} value={model.negativePrompt} readOnly />
          </Field>
        )}
        <div className="orch-grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <Field label="Format">
            <input className="orch-input" value={format.toUpperCase()} readOnly />
          </Field>
          <Field label="Model">
            <input className="orch-input" value={model.modelId} readOnly />
          </Field>
          {model.seed != null && (
            <Field label="Seed">
              <input className="orch-input" value={model.seed} readOnly />
            </Field>
          )}
          {model.params.steps != null && (
            <Field label="Steps">
              <input className="orch-input" value={model.params.steps} readOnly />
            </Field>
          )}
        </div>
        <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{model.timestamp.toLocaleString()}</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <a
            href={model.url}
            download
            target="_blank"
            rel="noreferrer"
            className="orch-btn primary"
            style={{ flex: 1 }}
          >
            <FileDown size={14} />Download
          </a>
          <StarButton id={model.id} className="orch-btn" size={14} />
          {onLoadConfig && (
            <button className="orch-btn" onClick={onLoadConfig} title="Load config into generator">
              <SlidersHorizontal size={14} />
            </button>
          )}
          {onRemove && (
            <button className="orch-btn ghost" onClick={onRemove} style={{ color: 'var(--red)' }}>
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

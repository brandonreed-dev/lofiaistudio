import { Field } from '@/components/ui/field';
import { useVideoStore } from '@/stores/videoStore';

/** Prompt + negative prompt inputs. Prompt state lives in the store. */
export function PromptCard() {
  const prompt = useVideoStore((s) => s.prompt);
  const setPrompt = useVideoStore((s) => s.setPrompt);
  const negativePrompt = useVideoStore((s) => s.negativePrompt);
  const setNegativePrompt = useVideoStore((s) => s.setNegativePrompt);
  const isGenerating = useVideoStore((s) => s.isGenerating);

  return (
    <div className="orch-card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <Field label="Prompt">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe the video..."
            style={{ width: '100%', resize: 'none', borderRadius: 8, border: '1px solid var(--border-c)', background: 'var(--bg-2)', padding: '8px 12px', fontSize: 13.5, color: 'var(--text-1)', outline: 'none', minHeight: 60, lineHeight: 1.5 }}
            rows={3}
            disabled={isGenerating}
          />
        </Field>
        <Field label="Negative Prompt">
          <textarea
            value={negativePrompt}
            onChange={(e) => setNegativePrompt(e.target.value)}
            placeholder="What to avoid..."
            style={{ width: '100%', resize: 'none', borderRadius: 8, border: '1px solid var(--border-c)', background: 'var(--bg-2)', padding: '8px 12px', fontSize: 13.5, color: 'var(--text-1)', outline: 'none', minHeight: 40, lineHeight: 1.5 }}
            rows={2}
            disabled={isGenerating}
          />
        </Field>
      </div>
    </div>
  );
}

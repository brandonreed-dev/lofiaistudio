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
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-3.5">
      <div className="flex flex-col gap-2.5">
        <Field label="Prompt">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe the video..."
            className="min-h-[60px] w-full resize-none rounded-lg border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2 text-[13.5px] leading-[1.5] text-[var(--text-1)] outline-none"
            rows={3}
            disabled={isGenerating}
          />
        </Field>
        <Field label="Negative Prompt">
          <textarea
            value={negativePrompt}
            onChange={(e) => setNegativePrompt(e.target.value)}
            placeholder="What to avoid..."
            className="min-h-[40px] w-full resize-none rounded-lg border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2 text-[13.5px] leading-[1.5] text-[var(--text-1)] outline-none"
            rows={2}
            disabled={isGenerating}
          />
        </Field>
      </div>
    </div>
  );
}

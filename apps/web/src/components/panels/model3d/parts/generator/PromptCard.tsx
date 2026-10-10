import { Field } from '@/components/ui/field';
import { useModel3DStore } from '@/stores/model3dStore';
import { Textarea } from '@/components/ui/input';

/** Prompt + negative prompt inputs. Prompt state lives in the store. */
export function PromptCard() {
  const prompt = useModel3DStore((s) => s.prompt);
  const setPrompt = useModel3DStore((s) => s.setPrompt);
  const negativePrompt = useModel3DStore((s) => s.negativePrompt);
  const setNegativePrompt = useModel3DStore((s) => s.setNegativePrompt);

  return (
    <>
      <Field label="Prompt">
        <Textarea
          className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y"
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe the 3D object you want to generate..."
        />
      </Field>
      <Field label="Negative Prompt">
        <Textarea
          className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y"
          rows={2}
          value={negativePrompt}
          onChange={(e) => setNegativePrompt(e.target.value)}
          placeholder="What to avoid..."
        />
      </Field>
    </>
  );
}

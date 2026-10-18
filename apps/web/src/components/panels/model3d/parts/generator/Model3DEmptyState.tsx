import { EXAMPLE_PROMPTS } from '../../model3dPromptHelpers';

/**
 * The generator's empty state, shown inside the viewport.
 *
 * The four buttons are *starter ideas* (`EXAMPLE_PROMPTS`), not data: nothing
 * here claims a model was generated, saved or seen before. Clicking one fills the
 * prompt box so it can be edited before generating. The copy covers both flows,
 * because attaching a reference image is what switches to image-to-3D.
 */
export function Model3DEmptyState({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-[3] flex flex-col items-center justify-center gap-2.5 p-5 text-center">
      <h2 className="text-[22px] font-bold tracking-[-0.015em]">What should we build?</h2>
      <p className="max-w-[440px] text-[13.5px] text-[var(--text-2)]">
        Describe an object and the model will sculpt it — everything runs on this machine. Attach a reference image to
        build from a picture instead.
      </p>
      <div className="flex max-w-[600px] flex-wrap justify-center gap-2">
        {EXAMPLE_PROMPTS.map((example) => (
          <button
            key={example.title}
            type="button"
            onClick={() => onPick(example.prompt)}
            title={example.prompt}
            className="pointer-events-auto cursor-pointer rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] px-3.5 py-3 text-left transition-colors hover:border-[var(--accent)]"
          >
            <span className="block text-[13px] font-semibold text-[var(--text-0)]">{example.title}</span>
            <span className="text-[12.5px] text-[var(--text-2)]">{example.detail}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

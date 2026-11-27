import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Server, Sparkles, Boxes } from 'lucide-react';

const STEPS = [
  {
    title: 'Welcome to LoFi AI Studio',
    body: 'Everything runs on this machine. This short tour points at the three places to start: connect a runtime, choose a model, then make something.',
    icon: Sparkles,
  },
  {
    title: 'Connect a local runtime',
    body: 'Servers is where Ollama, llama.cpp, ComfyUI and the audio runtimes are registered and health-checked. A disconnected runtime is shown as disconnected, never hidden.',
    icon: Server,
    action: { label: 'Open Servers', path: '/servers' },
  },
  {
    title: 'Choose a model',
    body: 'Models → Catalog lists what this machine can run. A model you have not downloaded yet is still visible, with its real download size and runtime.',
    icon: Boxes,
    action: { label: 'Open Models', path: '/models' },
  },
  {
    title: 'Make your first thing',
    body: 'Chat, Image, Audio, Video, 3D and Code all use the same model picker and the same parameters. Start in Chat, or open a project to see the whole workspace.',
    icon: Sparkles,
    action: { label: 'Open Chat', path: '/chat' },
  },
] as const;

/**
 * The first-sign-in walkthrough.
 *
 * One modal, four short steps, and a direct link to the thing each step is about. It is shown
 * once per account per browser (the caller owns the flag), so a user who already knows the
 * Studio never sees it again.
 */
export function OnboardingWizard({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const current = STEPS[step]!;
  const Icon = current.icon;
  const last = step === STEPS.length - 1;

  const go = (path: string) => {
    onClose();
    navigate(path);
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/60" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[101] w-[min(480px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[14px] border border-[var(--border-c)] bg-[var(--bg-1)] p-6 shadow-[var(--shadow-lg)]">
          <div className="mb-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-3)]">
            First-run tour
            <span className="ml-auto normal-case tracking-normal">
              {step + 1} / {STEPS.length}
            </span>
          </div>

          <div className="mb-3 grid h-10 w-10 place-items-center rounded-xl bg-[var(--accent)]/15 text-[var(--accent)]">
            <Icon size={20} />
          </div>

          <Dialog.Title className="text-[18px] font-semibold">{current.title}</Dialog.Title>
          <Dialog.Description className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-2)]">
            {current.body}
          </Dialog.Description>

          <div className="mt-4 flex gap-1" aria-hidden="true">
            {STEPS.map((_, index) => (
              <span
                key={index}
                className={`h-1 flex-1 rounded-full ${index <= step ? 'bg-[var(--accent)]' : 'bg-[var(--bg-3)]'}`}
              />
            ))}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 cursor-pointer items-center rounded-md px-2.5 text-[12.5px] font-semibold text-[var(--text-2)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
            >
              Skip
            </button>
            {'action' in current && current.action && (
              <button
                type="button"
                onClick={() => go(current.action.path)}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-3 text-[12.5px] font-semibold text-[var(--text-0)] hover:bg-[var(--bg-3)]"
              >
                {current.action.label} <ArrowRight size={12} />
              </button>
            )}
            <span className="flex-1" />
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((value) => value - 1)}
                className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[12.5px] font-semibold"
              >
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => (last ? onClose() : setStep((value) => value + 1))}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 text-[12.5px] font-semibold text-white hover:bg-[#8c6cff]"
            >
              {last ? (
                <>
                  <Check size={13} /> Finish
                </>
              ) : (
                <>
                  Next <ArrowRight size={13} />
                </>
              )}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

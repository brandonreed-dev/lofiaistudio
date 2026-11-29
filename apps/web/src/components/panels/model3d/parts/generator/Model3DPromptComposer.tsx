import type { ChangeEvent, RefObject } from 'react';
import { useState } from 'react';
import { Minus, Plus, Sparkles, X } from 'lucide-react';
import { Textarea } from '@/components/ui/input';
import { useModel3DStore } from '@/stores/model3dStore';
import { useModelStore } from '@/stores';
import { useReferenceImage } from '../../hooks/useReferenceImage';
import { PromptMenu } from '@/components/panels/shared/library/PromptMenu';

interface Model3DPromptComposerProps {
  onGenerate: () => void;
  /** The prompt box, so the `/` hotkey can focus it. */
  promptRef: RefObject<HTMLTextAreaElement>;
}

const CHIP =
  'inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-1 text-[12.5px] text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]';
const CHIP_ON = 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)]';

/**
 * The composer: prompt, negative prompt, the reference-image tile and Generate.
 *
 * There is no Text-to-3D / Image-to-3D switch — attaching an image *is* what
 * makes the next run image-to-3D (`model3dModeFor`), exactly as the image and
 * video panels decide their flow. The tile is therefore always offered rather
 * than shown only in an "image" mode.
 */
export function Model3DPromptComposer({ onGenerate, promptRef }: Model3DPromptComposerProps) {
  const prompt = useModel3DStore((s) => s.prompt);
  const setPrompt = useModel3DStore((s) => s.setPrompt);
  const negativePrompt = useModel3DStore((s) => s.negativePrompt);
  const setNegativePrompt = useModel3DStore((s) => s.setNegativePrompt);
  const referenceImage = useModel3DStore((s) => s.referenceImage);
  const isGenerating = useModel3DStore((s) => s.isGenerating);
  const promptTemplates = useModel3DStore((s) => s.promptTemplates);
  const addTemplate = useModel3DStore((s) => s.addTemplate);
  const deletePromptTemplate = useModel3DStore((s) => s.deletePromptTemplate);
  const selectedModelId = useModelStore((s) => s.selectedModel['3d']);
  const { fileInputRef, handleReferenceImageUpload, handleReferenceImageDrop, removeReferenceImage } =
    useReferenceImage();
  const [showNegative, setShowNegative] = useState(false);

  return (
    <div className="mx-auto w-full" onDragOver={(event) => event.preventDefault()} onDrop={handleReferenceImageDrop}>
      <div className="rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] p-2.5 shadow-[0_2px_12px_rgba(0,0,0,0.06)] transition-colors focus-within:border-[var(--accent)]">
        <Textarea
          ref={promptRef}
          aria-label="Prompt"
          className="min-h-[48px] resize-none border-0 bg-transparent px-1 focus-visible:ring-0 focus-visible:ring-offset-0"
          rows={2}
          placeholder="Describe the object — shape, material, style…"
          value={prompt}
          disabled={isGenerating}
          onChange={(event) => setPrompt(event.target.value)}
        />
        {showNegative && (
          <Textarea
            aria-label="Negative prompt"
            className="mt-1.5 min-h-[36px] resize-none border-0 bg-transparent px-1 text-[13px] focus-visible:ring-0 focus-visible:ring-offset-0"
            rows={1}
            placeholder="Negative prompt — floating parts, holes, noise…"
            value={negativePrompt}
            disabled={isGenerating}
            onChange={(event) => setNegativePrompt(event.target.value)}
          />
        )}

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <ReferenceTile
            referenceImage={referenceImage}
            fileInputRef={fileInputRef}
            onUpload={handleReferenceImageUpload}
            onRemove={removeReferenceImage}
          />

          <PromptMenu
            prompts={promptTemplates}
            value={prompt}
            negativeValue={negativePrompt}
            withNegative
            onUse={(entry) => {
              setPrompt(entry.prompt);
              setNegativePrompt(entry.negativePrompt ?? '');
              if (entry.negativePrompt) setShowNegative(true);
            }}
            onSave={(draft) =>
              addTemplate({
                name: draft.name,
                prompt: draft.prompt,
                ...(draft.negativePrompt ? { negativePrompt: draft.negativePrompt } : {}),
              })
            }
            onDelete={deletePromptTemplate}
            disabled={isGenerating}
            triggerClassName={`${CHIP} disabled:cursor-not-allowed disabled:opacity-50`}
          />

          <button
            type="button"
            aria-pressed={showNegative}
            className={`${CHIP} ${showNegative ? CHIP_ON : ''}`}
            onClick={() => setShowNegative((open) => !open)}
          >
            <Minus size={12} />
            Negative
          </button>

          <span className="flex-1" />

          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!prompt.trim() || isGenerating || !selectedModelId}
            onClick={onGenerate}
          >
            <Sparkles size={14} />
            {isGenerating ? 'Building…' : 'Generate'}
            <span className="text-[11px] opacity-70">Ctrl+↵</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The reference-image tile: the file picker's trigger, the chosen image as its
 * own background and a remove button. Kept as its own component so the composer's
 * markup stays readable and the hidden input's ref has one home.
 */
function ReferenceTile({
  referenceImage,
  fileInputRef,
  onUpload,
  onRemove,
}: {
  referenceImage: string | null;
  fileInputRef: RefObject<HTMLInputElement>;
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void;
  onRemove: () => void;
}) {
  return (
    <div className="relative">
      <button
        type="button"
        className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border bg-cover bg-center text-[12.5px] transition-colors ${
          referenceImage
            ? 'w-9 justify-center border-[var(--accent)] p-0'
            : 'border-dashed border-[var(--text-3)] px-2.5 text-[var(--text-2)] hover:border-[var(--accent)]'
        }`}
        style={referenceImage ? { backgroundImage: `url(${referenceImage})` } : undefined}
        title="Reference image (optional) — turns the next run into image-to-3D"
        aria-label={referenceImage ? 'Replace the reference image' : 'Add a reference image'}
        onClick={() => fileInputRef.current?.click()}
      >
        {!referenceImage && (
          <>
            <Plus size={14} />
            Reference image
          </>
        )}
      </button>
      {referenceImage && (
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove the reference image"
          title="Remove the reference image"
          className="absolute -right-1.5 -top-1.5 flex h-4 w-4 cursor-pointer items-center justify-center rounded-full bg-[var(--text-0)] text-[var(--bg-1)]"
        >
          <X size={10} />
        </button>
      )}
      <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={onUpload} />
    </div>
  );
}

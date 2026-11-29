import type { RefObject } from 'react';
import { useState } from 'react';
import { Minus, Plus, Sparkles, X } from 'lucide-react';
import { Textarea } from '@/components/ui/input';
import { useImageStore } from '@/stores/imageStore';
import { useModelStore } from '@/stores';
import { useImageEnhance } from '../../hooks/useImageEnhance';
import { useReferenceImage } from '../../hooks/useReferenceImage';
import { ASPECT_RATIOS, dimensionsForAspect } from '../../imageParamsHelpers';
import { applyStyle, STYLE_PRESETS } from '../../imagePromptHelpers';
import { PromptMenu } from '@/components/panels/shared/library/PromptMenu';

interface ImagePromptComposerProps {
  onGenerate: () => void;
  /** The prompt box, so the `/` hotkey can focus it. */
  promptRef: RefObject<HTMLTextAreaElement>;
}

const CHIP =
  'inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-1 text-[12.5px] text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]';
const CHIP_ON = 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)]';

/**
 * The composer: prompt, negative prompt, the reference tile, the aspect chips,
 * the style chips and Generate.
 *
 * Everything it shows is real state: the aspect chips write `params.width/height`
 * (which the panel previously had no UI for at all), the style chips append to
 * the prompt, and Enhance calls the shared local text model. There is no ETA,
 * because nothing reports per-step timing.
 */
export function ImagePromptComposer({ onGenerate, promptRef }: ImagePromptComposerProps) {
  const prompt = useImageStore((s) => s.prompt);
  const setPrompt = useImageStore((s) => s.setPrompt);
  const negativePrompt = useImageStore((s) => s.negativePrompt);
  const setNegativePrompt = useImageStore((s) => s.setNegativePrompt);
  const params = useImageStore((s) => s.params);
  const setParams = useImageStore((s) => s.setParams);
  const referenceImage = useImageStore((s) => s.referenceImage);
  const isGenerating = useImageStore((s) => s.isGenerating);
  const promptTemplates = useImageStore((s) => s.promptTemplates);
  const addTemplate = useImageStore((s) => s.addTemplate);
  const deletePromptTemplate = useImageStore((s) => s.deletePromptTemplate);
  const selectedModelId = useModelStore((s) => s.selectedModel.image);
  const { enhancing, canEnhance, enhance } = useImageEnhance();
  const { fileInputRef, handleReferenceImageUpload, handleReferenceImageDrop, removeReferenceImage } =
    useReferenceImage();
  const [showNegative, setShowNegative] = useState(false);

  const activeRatio = ASPECT_RATIOS.find((ratio) => {
    const dimensions = dimensionsForAspect(ratio);
    return dimensions.width === params.width && dimensions.height === params.height;
  })?.id;

  const handleEnhance = async () => {
    const enhanced = await enhance(prompt);
    if (enhanced) setPrompt(enhanced);
  };

  return (
    <div
      className="mx-auto w-full rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] p-2.5 shadow-[0_2px_12px_rgba(0,0,0,0.06)] transition-colors focus-within:border-[var(--accent)]"
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleReferenceImageDrop}
    >
      <Textarea
        ref={promptRef}
        aria-label="Prompt"
        className="min-h-[48px] resize-none border-0 bg-transparent px-1 focus-visible:ring-0 focus-visible:ring-offset-0"
        rows={2}
        placeholder="Describe the image you want to generate…"
        value={prompt}
        disabled={isGenerating}
        onChange={(event) => setPrompt(event.target.value)}
      />
      {showNegative && (
        <Textarea
          aria-label="Negative prompt"
          className="mt-1.5 min-h-[36px] resize-none text-[12.5px]"
          rows={2}
          placeholder="Negative prompt — what to avoid (blurry, extra fingers…)"
          value={negativePrompt}
          disabled={isGenerating}
          onChange={(event) => setNegativePrompt(event.target.value)}
        />
      )}

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <div className="relative">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Reference image (optional) — enables image-to-image"
            aria-label={referenceImage ? 'Replace the reference image' : 'Add a reference image'}
            className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border bg-cover bg-center transition-colors ${
              referenceImage
                ? 'border-[var(--accent)]'
                : 'border-dashed border-[var(--text-3)] text-[var(--text-2)] hover:border-[var(--accent)]'
            }`}
            style={referenceImage ? { backgroundImage: `url(${referenceImage})` } : undefined}
          >
            {!referenceImage && <Plus size={14} />}
          </button>
          {referenceImage && (
            <button
              type="button"
              onClick={removeReferenceImage}
              aria-label="Remove the reference image"
              title="Remove the reference image"
              className="absolute -right-1.5 -top-1.5 flex h-4 w-4 cursor-pointer items-center justify-center rounded-full bg-[var(--text-0)] text-[var(--bg-1)]"
            >
              <X size={10} />
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleReferenceImageUpload}
          />
        </div>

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

        {ASPECT_RATIOS.map((ratio) => (
          <button
            key={ratio.id}
            type="button"
            aria-pressed={activeRatio === ratio.id}
            className={`${CHIP} ${activeRatio === ratio.id ? CHIP_ON : ''}`}
            onClick={() => setParams(dimensionsForAspect(ratio))}
          >
            {ratio.label}
          </button>
        ))}

        <button
          type="button"
          aria-pressed={showNegative}
          className={`${CHIP} ${showNegative ? CHIP_ON : ''}`}
          onClick={() => setShowNegative((open) => !open)}
        >
          <Minus size={12} />
          Negative
        </button>

        <button
          type="button"
          className={CHIP}
          disabled={enhancing || !prompt.trim()}
          title={
            canEnhance
              ? 'Rewrite this prompt with your local text model'
              : 'Enhance needs a text model — choose one in Chat → Parameters'
          }
          onClick={() => void handleEnhance()}
        >
          <Sparkles size={12} />
          {enhancing ? 'Thinking…' : 'Enhance'}
        </button>
      </div>

      <div className="mt-1.5 flex flex-wrap gap-1.5 px-0.5">
        {STYLE_PRESETS.map((style) => (
          <button
            key={style}
            type="button"
            className={CHIP}
            onClick={() => setPrompt(applyStyle(prompt, style))}
            title={`Append "${style.toLowerCase()}" to the prompt`}
          >
            + {style}
          </button>
        ))}

        <span className="flex-1" />

        <button
          type="button"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
          disabled={!prompt.trim() || isGenerating || !selectedModelId}
          onClick={onGenerate}
        >
          <Sparkles size={14} />
          {isGenerating ? 'Generating…' : 'Generate'}
          <span className="text-[11px] opacity-70">Ctrl+↵</span>
        </button>
      </div>
    </div>
  );
}

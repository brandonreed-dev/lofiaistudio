import type { RefObject } from 'react';
import { useState } from 'react';
import { Minus, Plus, Sparkles, X } from 'lucide-react';
import { Textarea } from '@/components/ui/input';
import { useVideoStore } from '@/stores/videoStore';
import { useModelStore } from '@/stores';
import { useReferenceImage } from '../../hooks/useReferenceImage';
import { activeSizePreset, SIZE_PRESETS } from '../../videoParamsHelpers';
import { applyMotion, MOTION_PRESETS } from '../../videoPromptHelpers';
import { PromptMenu } from '@/components/panels/shared/library/PromptMenu';

interface VideoPromptComposerProps {
  onGenerate: () => void;
  /** The prompt box, so the `/` hotkey can focus it. */
  promptRef: RefObject<HTMLTextAreaElement>;
}

const CHIP =
  'inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-1 text-[12.5px] text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]';
const CHIP_ON = 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)]';

/**
 * The composer: prompt, negative prompt, the start-frame tile, the frame-size
 * chips, the camera-motion chips and Generate.
 *
 * Everything it shows is real state: the size chips write `params.width/height`
 * (which the panel previously had no UI for), the motion chips append to the
 * prompt, and the start-frame tile is the same reference-image path the
 * image-to-video route already used. There is no ETA, because nothing reports
 * per-step timing.
 */
export function VideoPromptComposer({ onGenerate, promptRef }: VideoPromptComposerProps) {
  const prompt = useVideoStore((s) => s.prompt);
  const setPrompt = useVideoStore((s) => s.setPrompt);
  const negativePrompt = useVideoStore((s) => s.negativePrompt);
  const setNegativePrompt = useVideoStore((s) => s.setNegativePrompt);
  const params = useVideoStore((s) => s.params);
  const setParams = useVideoStore((s) => s.setParams);
  const referenceImage = useVideoStore((s) => s.referenceImage);
  const isGenerating = useVideoStore((s) => s.isGenerating);
  const promptTemplates = useVideoStore((s) => s.promptTemplates);
  const addTemplate = useVideoStore((s) => s.addTemplate);
  const deletePromptTemplate = useVideoStore((s) => s.deletePromptTemplate);
  const selectedModelId = useModelStore((s) => s.selectedModel.video);
  const { fileInputRef, handleReferenceImageUpload, handleReferenceImageDrop, removeReferenceImage } =
    useReferenceImage();
  const [showNegative, setShowNegative] = useState(false);
  const activePreset = activeSizePreset(params);

  return (
    <div className="mx-auto w-full" onDragOver={(event) => event.preventDefault()} onDrop={handleReferenceImageDrop}>
      <div className="rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] p-2.5 shadow-[0_2px_12px_rgba(0,0,0,0.06)] transition-colors focus-within:border-[var(--accent)]">
        <Textarea
          ref={promptRef}
          aria-label="Prompt"
          className="min-h-[48px] resize-none border-0 bg-transparent px-1 focus-visible:ring-0 focus-visible:ring-offset-0"
          rows={2}
          placeholder="Describe the video — subject, action, setting, mood…"
          value={prompt}
          disabled={isGenerating}
          onChange={(event) => setPrompt(event.target.value)}
        />
        {showNegative && (
          <Textarea
            aria-label="Negative prompt"
            className="mt-1.5 min-h-[36px] resize-none border-0 bg-transparent px-1 text-[13px] focus-visible:ring-0 focus-visible:ring-offset-0"
            rows={1}
            placeholder="Negative prompt — jitter, distortion, text, watermark…"
            value={negativePrompt}
            disabled={isGenerating}
            onChange={(event) => setNegativePrompt(event.target.value)}
          />
        )}

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <button
              type="button"
              className={`flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border bg-cover bg-center px-2.5 text-[12.5px] transition-colors ${
                referenceImage
                  ? 'w-9 justify-center border-[var(--accent)] p-0'
                  : 'border-dashed border-[var(--text-3)] text-[var(--text-2)] hover:border-[var(--accent)]'
              }`}
              style={referenceImage ? { backgroundImage: `url(${referenceImage})` } : undefined}
              title="Start frame (optional) — turns on image-to-video"
              aria-label={referenceImage ? 'Replace the start frame' : 'Add a start frame'}
              onClick={() => fileInputRef.current?.click()}
            >
              {!referenceImage && (
                <>
                  <Plus size={14} />
                  Start frame
                </>
              )}
            </button>
            {referenceImage && (
              <button
                type="button"
                onClick={removeReferenceImage}
                aria-label="Remove the start frame"
                title="Remove the start frame"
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

          {SIZE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={activePreset === preset.id}
              className={`${CHIP} ${activePreset === preset.id ? CHIP_ON : ''}`}
              onClick={() => setParams({ width: preset.width, height: preset.height })}
            >
              {preset.label}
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

          <span className="flex-1" />

          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!prompt.trim() || isGenerating || !selectedModelId}
            onClick={onGenerate}
          >
            <Sparkles size={14} />
            {isGenerating ? 'Rendering…' : 'Generate'}
            <span className="text-[11px] opacity-70">Ctrl+↵</span>
          </button>
        </div>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 px-0.5">
        <span className="text-xs text-[var(--text-2)]">Motion:</span>
        {MOTION_PRESETS.map((motion) => (
          <button
            key={motion}
            type="button"
            className={CHIP}
            onClick={() => setPrompt(applyMotion(prompt, motion))}
            title={`Append "${motion.toLowerCase()}" to the prompt`}
          >
            + {motion}
          </button>
        ))}
      </div>
    </div>
  );
}

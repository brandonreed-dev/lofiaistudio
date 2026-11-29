import { FileText } from 'lucide-react';
import { Textarea } from '@/components/ui/input';
import { useAudioStore } from '@/stores/audioStore';
import { useAudioModelLists } from '../../hooks/useAudioModels';
import { SAMPLE_PROMPTS } from '../../audioHelpers';
import { PromptMenu } from '@/components/panels/shared/library/PromptMenu';

interface TtsInputCardProps {
  /** Panel-level action: download the current text as a `.txt` file. */
  onSaveText: (text: string) => void;
}

const CHIP =
  'inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-1 text-[12.5px] text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]';
const GHOST =
  'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-50';

/**
 * TTS text input: the text, two starter samples, the snippet menu and the
 * character/model readout.
 *
 * The character count and model name are the same facts the run row's request
 * depends on, so they sit next to the box they describe rather than in the
 * header.
 */
export function TtsInputCard({ onSaveText }: TtsInputCardProps) {
  const text = useAudioStore((s) => s.text);
  const setText = useAudioStore((s) => s.setText);
  const isProcessing = useAudioStore((s) => s.isProcessing);
  const promptTemplates = useAudioStore((s) => s.promptTemplates);
  const addPromptTemplate = useAudioStore((s) => s.addPromptTemplate);
  const deletePromptTemplate = useAudioStore((s) => s.deletePromptTemplate);
  const { activeTtsModel } = useAudioModelLists();

  return (
    <div className="rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] p-4 transition-colors">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-[var(--text-0)]">Text to synthesize</span>
        <div className="flex items-center gap-1">
          <PromptMenu
            prompts={promptTemplates.map((template) => ({
              id: template.id,
              name: template.name,
              prompt: template.text,
            }))}
            value={text}
            onUse={(entry) => setText(entry.prompt)}
            onSave={(draft) => addPromptTemplate(draft.name, draft.prompt)}
            onDelete={deletePromptTemplate}
            disabled={isProcessing}
            triggerClassName={GHOST}
            placement="bottom"
            align="right"
          />
          <button
            type="button"
            className={GHOST}
            disabled={!text.trim()}
            title="Download this text as a .txt file"
            onClick={() => onSaveText(text)}
          >
            <FileText size={12} />
            Save text
          </button>
        </div>
      </div>

      <Textarea
        aria-label="Text to synthesize"
        className="mt-2 min-h-[120px] resize-y border-0 bg-transparent px-0 text-[15px] leading-[1.6] focus-visible:ring-0 focus-visible:ring-offset-0"
        rows={5}
        placeholder="Type or paste what should be spoken…"
        value={text}
        disabled={isProcessing}
        onChange={(event) => setText(event.target.value)}
      />

      <div className="mt-1 flex flex-wrap gap-1.5">
        {SAMPLE_PROMPTS.map((sample) => (
          <button key={sample.label} type="button" className={CHIP} onClick={() => setText(sample.text)}>
            {sample.label}
          </button>
        ))}
      </div>

      <div className="mt-3 text-xs text-[var(--text-2)]">
        {text.length} characters · {activeTtsModel?.name ?? 'no model selected'}
      </div>
    </div>
  );
}

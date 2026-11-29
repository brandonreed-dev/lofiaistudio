import { useChatStore } from '@/stores/chatStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { PromptMenu } from '../../shared/library/PromptMenu';

interface ChatPromptMenuProps {
  /** The composer's current text, saved verbatim as a new prompt. */
  value: string;
  /** Fills the composer with a saved prompt and closes the menu. */
  onUse: (prompt: string) => void;
  /** Switches the panel to the Prompts tab. */
  onManage?: () => void;
  disabled?: boolean;
}

const TOOL_BUTTON =
  'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-50';

/**
 * The chat composer's Prompts button.
 *
 * It is a thin store wiring around the shared {@link PromptMenu}: choose a
 * saved prompt to fill the composer, or save the composer's current text under
 * a name. Chat prompts never carry a negative prompt, so that option stays off.
 */
export function ChatPromptMenu({ value, onUse, onManage, disabled }: ChatPromptMenuProps) {
  const prompts = useChatStore((s) => s.promptTemplates);
  const addTemplate = useChatStore((s) => s.addTemplate);
  const deletePromptTemplate = useChatStore((s) => s.deletePromptTemplate);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  return (
    <PromptMenu
      prompts={prompts}
      value={value}
      onUse={(entry) => onUse(entry.prompt)}
      onSave={(draft) => {
        addTemplate({ name: draft.name, prompt: draft.prompt });
        pushToast(`Saved prompt "${draft.name}"`);
      }}
      onDelete={deletePromptTemplate}
      {...(onManage ? { onManage } : {})}
      {...(disabled !== undefined ? { disabled } : {})}
      triggerClassName={TOOL_BUTTON}
      saveLabel="Save current text as prompt"
    />
  );
}

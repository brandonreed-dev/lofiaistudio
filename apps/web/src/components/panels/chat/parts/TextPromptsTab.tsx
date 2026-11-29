import { useChatStore } from '@/stores/chatStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { PromptLibraryTab } from '../../shared/library/PromptLibraryTab';

interface TextPromptsTabProps {
  /** Panel root: jump back to the chat after filling the composer. */
  onOpenChat: () => void;
}

/**
 * Reusable prompt snippets for the chat composer.
 *
 * This is the library behind the composer's Prompts menu and the Prompts tab:
 * "Use prompt" writes the prompt into the message box and returns to the chat,
 * leaving the user free to edit it before sending. Templates are a separate
 * tab — they restore a whole chat setup rather than a single prompt.
 */
export function TextPromptsTab({ onOpenChat }: TextPromptsTabProps) {
  const prompts = useChatStore((s) => s.promptTemplates);
  const addTemplate = useChatStore((s) => s.addTemplate);
  const deletePromptTemplate = useChatStore((s) => s.deletePromptTemplate);
  const setInput = useChatStore((s) => s.setInput);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  return (
    <PromptLibraryTab
      prompts={prompts}
      description="Reusable prompts for the composer. Use prompt writes it into the message box so you can edit it first."
      emptyHint="Save one from the composer's Prompts menu, or add one here."
      onUse={(entry) => {
        setInput(entry.prompt);
        pushToast(`Inserted prompt "${entry.name}"`);
        onOpenChat();
      }}
      onDelete={deletePromptTemplate}
      onAdd={(draft) => addTemplate({ name: draft.name, prompt: draft.prompt })}
    />
  );
}

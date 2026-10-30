import { MessageSquare, Plus, X } from 'lucide-react';
import type { Agent } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { Avatar } from '@/components/ui/avatar';
import { ModelParamsChip } from '@/components/panels/shared/params/ModelParamsChip';
import { AssistantMenu } from './AssistantMenu';

interface AssistantHeaderProps {
  agents: Agent[];
  /** The agent the dock talks to; `null` when the roster has not answered yet. */
  agent: Agent | null;
  onAgentChange: (agentId: string) => void;
  onOpenParams: () => void;
  onNewConversation: () => void;
  onOpenInChat: () => void;
  onExport: () => void;
  onClose: () => void;
  /** The ⋯ menu's skill-trace toggle, owned by the store so it survives a reload. */
  showSkills: boolean;
  onToggleSkills: () => void;
  /** The ⋯ menu's settings snapshot, and whether there is a model to snapshot. */
  onSaveTemplate: () => void;
  canSaveTemplate: boolean;
  /** Export is offered only once there is something to export. */
  hasMessages: boolean;
}

const ICON_BUTTON =
  'relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]';

/**
 * The dock's top bar: who is answering, on which model, and what you can do to the conversation.
 *
 * The agent picker carries an explicit `aria-label` rather than relying on a wrapping `Field`: a raw
 * `<select>` inside `Field` renders with no accessible name (the Socials pass found it with axe's
 * `select-name`, which `eslint-plugin-jsx-a11y` does not report).
 */
export function AssistantHeader({
  agents,
  agent,
  onAgentChange,
  onOpenParams,
  onNewConversation,
  onOpenInChat,
  onExport,
  onClose,
  hasMessages,
  showSkills,
  onToggleSkills,
  onSaveTemplate,
  canSaveTemplate,
}: AssistantHeaderProps) {
  return (
    <div className="flex items-start gap-2.5 border-b border-[var(--border-c)] px-3 py-2.5">
      {agent ? (
        <Avatar
          {...defined('imageUrl', agent.avatarImageUrl)}
          label={agent.avatar}
          colorA={agent.colorA}
          colorB={agent.colorB}
          size={34}
          borderRadius="11px"
          fontSize={14}
          color="white"
          className="shrink-0"
        />
      ) : (
        <div className="h-[34px] w-[34px] shrink-0 rounded-[11px] bg-[var(--bg-3)]" aria-hidden="true" />
      )}

      <div className="min-w-0 flex-1 leading-tight">
        <select
          aria-label="Assistant agent"
          className="max-w-[150px] cursor-pointer border-0 bg-transparent p-0 text-[13.5px] font-bold text-[var(--text-0)] focus:outline-none"
          value={agent?.id ?? ''}
          onChange={(event) => onAgentChange(event.target.value)}
          disabled={agents.length === 0}
        >
          {agents.length === 0 && <option value="">No agents</option>}
          {agents.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
        <div className="mt-0.5 truncate text-[11.5px] text-[var(--text-2)]">{agent?.role ?? 'No agent selected'}</div>
        <div className="mt-1.5">
          <ModelParamsChip onOpen={onOpenParams} />
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          className={ICON_BUTTON}
          title="New conversation"
          aria-label="New conversation"
          onClick={onNewConversation}
        >
          <Plus size={16} />
        </button>
        <button
          type="button"
          className={ICON_BUTTON}
          title="Open in Chat"
          aria-label="Open in Chat"
          onClick={onOpenInChat}
        >
          <MessageSquare size={15} />
        </button>
        <AssistantMenu
          onExport={onExport}
          onSaveTemplate={onSaveTemplate}
          canSaveTemplate={canSaveTemplate}
          hasMessages={hasMessages}
          showSkills={showSkills}
          onToggleSkills={onToggleSkills}
        />
        <button
          type="button"
          className={ICON_BUTTON}
          onClick={onClose}
          aria-label="Close assistant"
          title="Close assistant"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}

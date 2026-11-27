import { useState, useRef, useEffect, useCallback } from 'react';
import { AtSign, BookOpen, FileText, FolderOpen, List, ListChecks, Send, Square, Upload } from 'lucide-react';
import type { Agent } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { VoiceInput } from './VoiceInput';
import { filterAgents, parseMention } from './chatInputHelpers';
import { Popover, PopoverItem } from '@/components/ui/popover';
import { Avatar } from '@/components/ui/avatar';
import { Textarea } from '@/components/ui/input';

interface ChatInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onClearConversation?: () => void;
  onFileUpload?: (files: FileList) => void;
  onVoiceTranscription?: (text: string) => void;
  isGenerating: boolean;
  disabled?: boolean;
  placeholder?: string;
  agents?: Agent[];
  onAgentMention?: (agent: Agent) => void;
  /** Opens the template picker (the composer's Prompts button). */
  onOpenTemplates?: () => void;
  /** Opens the Storage picker that references files by path instead of attaching them. */
  onReferenceFiles?: () => void;
  /** Plan mode: answer with a plan, never run a tool. */
  planMode?: boolean;
  onTogglePlanMode?: () => void;
  /** Choices mode: the model may end its reply with a structured `choices` block. */
  allowChoices?: boolean;
  onToggleChoices?: () => void;
  /** How many indexed collections the next turn retrieves from. */
  ragCount?: number;
  onOpenRag?: () => void;
  /**
   * `/summarize`. Listed only when the surface supplies it — a command that renders and does nothing is
   * exactly what this popover's earlier stubs were removed for.
   */
  onSummarize?: () => void;
  sttModelId?: string | null;
}

type SlashCommand = {
  id: string;
  name: string;
  description: string;
  action: () => void;
};

export function ChatInput({
  value,
  onChange,
  onSubmit,
  onClearConversation,
  onFileUpload,
  onVoiceTranscription,
  isGenerating,
  disabled,
  placeholder = 'Type a message...',
  agents = [],
  onAgentMention,
  onOpenTemplates,
  onReferenceFiles,
  planMode,
  onTogglePlanMode,
  allowChoices,
  onToggleChoices,
  ragCount = 0,
  onOpenRag,
  onSummarize,
  sttModelId,
}: ChatInputProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showMentions, setShowMentions] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [mentionIndex, setMentionIndex] = useState(0);
  const [showCommands, setShowCommands] = useState(false);

  // Auto-resize textarea
  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.style.height = 'auto';
      inputRef.current.style.height = Math.min(inputRef.current.scrollHeight, 200) + 'px';
    }
  }, [value]);

  // Handle @mention detection
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (showMentions) {
        return;
      }
      // Enter with the command popover open picks the highlighted command.
      if (showCommands && commands.length > 0) {
        const cmd = commands[Math.min(mentionIndex, commands.length - 1)];
        if (cmd) selectCommand(cmd);
        return;
      }
      onSubmit();
      return;
    }

    if (e.key === 'Escape') {
      setShowMentions(false);
      setShowCommands(false);
      return;
    }

    // Arrow up/down for mentions
    if (showMentions && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      setMentionIndex((prev) => {
        const filtered = filterAgents(agents, mentionQuery);
        if (e.key === 'ArrowUp') return Math.max(0, prev - 1);
        return Math.min(filtered.length - 1, prev + 1);
      });
      return;
    }

    // Arrow up/down for commands
    if (showCommands && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      setMentionIndex((prev) => {
        if (e.key === 'ArrowUp') return Math.max(0, prev - 1);
        return Math.min(commands.length - 1, prev + 1);
      });
      return;
    }

    // @ mention trigger
    if (e.key === '@' && agents.length > 0) {
      setShowMentions(true);
      setMentionQuery('');
      setMentionIndex(0);
    }

    // / command trigger
    if (e.key === '/' && value === '') {
      setShowCommands(true);
      setMentionIndex(0);
    }
  };

  const handleInput = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const newValue = e.target.value;
      onChange(newValue);

      // @mention detection: active when the cursor sits in an un-completed `@query`.
      const cursorPos = e.target.selectionStart || 0;
      const mention = parseMention(newValue, cursorPos);
      if (mention) {
        setShowMentions(true);
        setMentionQuery(mention.query);
        setMentionIndex(0);
      } else if (newValue === '/') {
        setShowCommands(true);
        setMentionIndex(0);
      } else {
        setShowMentions(false);
        setShowCommands(false);
      }
    },
    [onChange],
  );

  const selectAgent = useCallback(
    (agent: Agent) => {
      const cursorPos = inputRef.current?.selectionStart || 0;
      const beforeCursor = value.slice(0, cursorPos);
      const atIndex = beforeCursor.lastIndexOf('@');
      if (atIndex >= 0) {
        const newValue = value.slice(0, atIndex) + `@${agent.name} ` + value.slice(cursorPos);
        onChange(newValue);
      }
      setShowMentions(false);
      onAgentMention?.(agent);
      inputRef.current?.focus();
    },
    [value, onChange, onAgentMention],
  );

  // Slash commands. Only commands with a real implementation are listed —
  // stubs that did nothing (`export`, `template`, `workflow`) were removed.
  const commands: SlashCommand[] = [
    {
      id: 'clear',
      name: 'clear',
      description: 'Start a new conversation',
      action: () => {
        onChange('');
        onClearConversation?.();
      },
    },
    ...(onSummarize
      ? [
          {
            id: 'summarize',
            name: 'summarize',
            description: 'Put a summary of this conversation in the composer',
            action: onSummarize,
          },
        ]
      : []),
  ];

  const selectCommand = useCallback((cmd: SlashCommand) => {
    cmd.action();
    setShowCommands(false);
    inputRef.current?.focus();
  }, []);

  const handleTranscription = useCallback(
    (text: string) => {
      const newValue = value ? value + ' ' + text : text;
      onChange(newValue);
      onVoiceTranscription?.(text);
    },
    [value, onChange, onVoiceTranscription],
  );

  // The composer's "@" button opens the mention list by appending a trigger;
  // typing "@" directly does the same thing.
  const insertMention = useCallback(() => {
    onChange(value + '@');
    setShowMentions(true);
    setMentionQuery('');
    setMentionIndex(0);
    inputRef.current?.focus();
  }, [value, onChange]);

  // The mention/command popovers are listboxes owned by the textarea: focus stays
  // in the textarea and the arrow keys move `aria-activedescendant` over the rows.
  const filteredAgents = filterAgents(agents, mentionQuery);
  const mentionOpen = showMentions && filteredAgents.length > 0;
  const commandOpen = showCommands && commands.length > 0;
  const activeAgent = filteredAgents[Math.min(mentionIndex, filteredAgents.length - 1)];
  const activeCommand = commands[Math.min(mentionIndex, commands.length - 1)];
  const activeDescendant = mentionOpen
    ? `mention-option-${activeAgent?.id}`
    : commandOpen
      ? `command-option-${activeCommand?.id}`
      : undefined;

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors relative p-3.5">
      {/* Mention popover */}
      {mentionOpen && (
        <Popover id="mention-listbox">
          {filteredAgents.map((agent, i) => (
            <PopoverItem
              key={agent.id}
              id={`mention-option-${agent.id}`}
              selected={i === mentionIndex}
              onHover={() => setMentionIndex(i)}
              onClick={() => selectAgent(agent)}
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)] [&>svg]:h-4 [&>svg]:w-4">
                <Avatar
                  size={22}
                  colorA={agent.colorA}
                  colorB={agent.colorB}
                  label={agent.avatar}
                  fontSize={9}
                  color="white"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[13px] font-semibold">{agent.name}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-2)]">
                  {agent.role} &middot; {agent.model}
                </div>
              </div>
            </PopoverItem>
          ))}
        </Popover>
      )}

      {/* Command popover */}
      {commandOpen && (
        <Popover id="command-listbox">
          {commands.map((cmd, i) => (
            <PopoverItem
              key={cmd.id}
              id={`command-option-${cmd.id}`}
              selected={i === mentionIndex}
              onHover={() => setMentionIndex(i)}
              onClick={() => selectCommand(cmd)}
            >
              <div className="text-[13px] font-semibold">/{cmd.name}</div>
              <div className="text-[11px] text-[var(--text-2)]">{cmd.description}</div>
            </PopoverItem>
          ))}
        </Popover>
      )}

      {/* Input area */}
      <div className="flex gap-2">
        <Textarea
          ref={inputRef}
          value={value}
          onChange={handleInput}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          // The composer has no visible label, so the placeholder doubles as the
          // accessible name. Without this axe's `label` rule fails: a placeholder
          // alone is not an accessible name.
          aria-label={placeholder}
          aria-activedescendant={activeDescendant}
          aria-controls={mentionOpen ? 'mention-listbox' : commandOpen ? 'command-listbox' : undefined}
          className="max-h-[200px] flex-1"
          rows={1}
          disabled={disabled || isGenerating}
        />
        <div className="flex flex-col gap-1">
          {onVoiceTranscription && (
            <VoiceInput
              onTranscription={handleTranscription}
              disabled={disabled || isGenerating}
              {...defined('sttModelId', sttModelId)}
            />
          )}
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] h-10 min-w-10"
            onClick={onSubmit}
            title={isGenerating ? 'Stop generating' : 'Send'}
            // While generating the button stops the stream, so it stays
            // clickable (only the disabled prop blocks it).
            disabled={isGenerating ? disabled : !value.trim() || disabled}
          >
            {isGenerating ? <Square size={16} /> : <Send size={16} />}
          </button>
        </div>
      </div>

      {/* Bottom toolbar */}
      <div className="mt-2 flex items-center justify-between text-xs text-[var(--text-2)]">
        <div className="flex items-center gap-1">
          {/*
            Attach renders only when the owning surface can act on a file. A composer that shows the
            button and drops the file is the "control that cannot act" failure the conventions forbid
            — the assistant dock, for instance, has no file context until it renders the chips.
          */}
          {onFileUpload && (
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => fileInputRef.current?.click()}
              disabled={disabled}
            >
              <Upload size={12} />
              Attach
            </button>
          )}
          {agents.length > 0 && (
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={insertMention}
              disabled={disabled}
              title="Mention an agent"
            >
              <AtSign size={12} />
            </button>
          )}
          {onOpenTemplates && (
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={onOpenTemplates}
              disabled={disabled}
              title="Insert a prompt"
            >
              <FileText size={12} />
              Prompts
            </button>
          )}
          {onReferenceFiles && (
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={onReferenceFiles}
              disabled={disabled}
              title="Reference project files without attaching them"
            >
              <FolderOpen size={12} />
              Reference
            </button>
          )}
          {onOpenRag && (
            <button
              className={`inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-xs font-semibold transition-colors ${
                ragCount > 0
                  ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)]'
                  : 'border-transparent bg-transparent text-[var(--text-0)] hover:bg-[var(--bg-3)]'
              }`}
              onClick={onOpenRag}
              disabled={disabled}
              title="Retrieve from indexed knowledge collections"
            >
              <BookOpen size={12} />
              Knowledge{ragCount > 0 ? ` ${ragCount}` : ''}
            </button>
          )}
          {onTogglePlanMode && (
            <button
              className={`inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-xs font-semibold transition-colors ${
                planMode
                  ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)]'
                  : 'border-transparent bg-transparent text-[var(--text-0)] hover:bg-[var(--bg-3)]'
              }`}
              onClick={onTogglePlanMode}
              disabled={disabled}
              aria-pressed={planMode}
              title="Plan mode: answer with a plan, without running tools"
            >
              <ListChecks size={12} />
              Plan
            </button>
          )}
          {onToggleChoices && (
            <button
              className={`inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-xs font-semibold transition-colors ${
                allowChoices
                  ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)]'
                  : 'border-transparent bg-transparent text-[var(--text-0)] hover:bg-[var(--bg-3)]'
              }`}
              onClick={onToggleChoices}
              disabled={disabled}
              aria-pressed={allowChoices}
              title="Choices mode: let the reply end with a choose-one list rendered as buttons"
            >
              <List size={12} />
              Choices
            </button>
          )}
          {agents.length > 0 && <span className="text-[11px] text-[var(--text-3)]">@mention an agent to invoke</span>}
        </div>
        <span className="text-[11px] text-[var(--text-3)]">
          Enter to send &middot; Shift+Enter for newline &middot; Runs 100% on this machine
        </span>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.md,.pdf,.csv,.json,.js,.ts,.py,.jsx,.tsx,image/*"
        multiple
        className="hidden"
        aria-label="Attach files"
        onChange={(e) => onFileUpload?.(e.target.files!)}
      />
    </div>
  );
}

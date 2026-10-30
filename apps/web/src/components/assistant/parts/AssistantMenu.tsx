import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Bookmark, Check, Download, MoreHorizontal } from 'lucide-react';
import { useAssistantStore } from '@/stores/assistantStore';
import { ASSISTANT_DOCK_MODES } from '../assistantCatalog';

/**
 * The dock's ⋯ menu: placement and export.
 *
 * Radix rather than the mockup's absolutely-positioned `div` with a document click handler, because
 * focus return, Escape and keyboard navigation come with it — the same substitution the Storage,
 * Jobs and Integrations panels made.
 *
 * The mockup's **Clear conversation** is deliberately absent. A dock thread is a real `ChatSession`
 * (decision D1), so "clear" would either delete history or be exactly what the header's **New
 * conversation** button already does — the second is a duplicate control and the first is a
 * destructive action dressed as a tidy-up.
 */
export function AssistantMenu({
  onExport,
  onSaveTemplate,
  canSaveTemplate,
  hasMessages,
  showSkills,
  onToggleSkills,
}: {
  onExport: () => void;
  /** Snapshot the provider, model, parameters and prompt into a reusable template. */
  onSaveTemplate: () => void;
  /** False while no text model is selected: a snapshot of nothing is not a template. */
  canSaveTemplate: boolean;
  hasMessages: boolean;
  showSkills: boolean;
  onToggleSkills: () => void;
}) {
  const dockMode = useAssistantStore((s) => s.dockMode);
  const setDockMode = useAssistantStore((s) => s.setDockMode);

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          title="More"
          aria-label="More assistant options"
        >
          <MoreHorizontal size={16} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="z-[130] min-w-[228px] rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-1 shadow-[var(--shadow-lg)]"
        >
          <DropdownMenu.Label className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--text-3)]">
            Placement
          </DropdownMenu.Label>
          {ASSISTANT_DOCK_MODES.map((mode) => (
            <DropdownMenu.Item
              key={mode.id}
              onSelect={() => setDockMode(mode.id)}
              className="flex cursor-pointer items-start gap-2 rounded-md px-2.5 py-1.5 text-[13px] outline-none data-[highlighted]:bg-[var(--bg-3)]"
            >
              <span className="mt-0.5 w-3.5 shrink-0 text-[var(--accent)]">
                {dockMode === mode.id ? <Check size={13} /> : null}
              </span>
              <span className="min-w-0">
                <span className="block font-medium">{mode.label}</span>
                <span className="block text-[11px] text-[var(--text-2)]">{mode.hint}</span>
              </span>
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className="my-1 h-px bg-[var(--border-c)]" />
          <DropdownMenu.Item
            onSelect={onToggleSkills}
            className="flex cursor-pointer items-start gap-2 rounded-md px-2.5 py-1.5 text-[13px] outline-none data-[highlighted]:bg-[var(--bg-3)]"
          >
            <span className="mt-0.5 w-3.5 shrink-0 text-[var(--accent)]">
              {showSkills ? <Check size={13} /> : null}
            </span>
            <span className="min-w-0">
              <span className="block font-medium">Show which skills were used</span>
              <span className="block text-[11px] text-[var(--text-2)]">
                The tool trace under a reply — recorded either way
              </span>
            </span>
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-[var(--border-c)]" />
          <DropdownMenu.Item
            onSelect={onSaveTemplate}
            disabled={!canSaveTemplate}
            className="flex cursor-pointer items-start gap-2 rounded-md px-2.5 py-1.5 text-[13px] outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[highlighted]:bg-[var(--bg-3)]"
          >
            <Bookmark size={13} className="mt-0.5 shrink-0" />
            <span className="min-w-0">
              <span className="block font-medium">Save settings as a template</span>
              {/*
                Not "save as template": a `TextTemplate` is a provider/model/parameters/system-prompt
                snapshot, so the label says settings rather than implying the conversation is saved.
              */}
              <span className="block text-[11px] text-[var(--text-2)]">Provider, model, parameters, prompt</span>
            </span>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onSelect={onExport}
            disabled={!hasMessages}
            className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[highlighted]:bg-[var(--bg-3)]"
          >
            <Download size={13} /> Export conversation
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

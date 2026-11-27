import { useState } from 'react';
import { useCollection, runWorkflow } from '@/lib/queries/collections';
import { useNavigate } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { pathForView } from '@/routes/routePaths';
import { Input } from '@/components/ui/input';

export function CommandPalette() {
  const { commandOpen, setCommandOpen, openDrawer } = useOrchestrationStore();
  const { data: workflows = [] } = useCollection('workflows');
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const commands = [
    { group: 'Navigate', label: 'Go to Dashboard', action: () => navigate(pathForView('dashboard')) },
    { group: 'Navigate', label: 'Go to Agents', action: () => navigate(pathForView('agents')) },
    { group: 'Navigate', label: 'Go to Workflows', action: () => navigate(pathForView('workflows')) },
    { group: 'Navigate', label: 'Go to Models', action: () => navigate(pathForView('models')) },
    { group: 'Navigate', label: 'Go to Audio', action: () => navigate(pathForView('audio')) },
    { group: 'Create', label: 'Add New Agent', action: () => openDrawer('agent') },
    { group: 'Create', label: 'New workflow', action: () => openDrawer('workflow') },
    { group: 'Create', label: 'Install skill', action: () => openDrawer('skill') },
    ...workflows.map((workflow) => ({
      group: 'Run',
      label: `Run ${workflow.name}`,
      action: () => void runWorkflow(workflow.id),
    })),
  ];
  const visible = commands.filter((command) => command.label.toLowerCase().includes(query.toLowerCase()));

  if (!commandOpen) return null;

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) setCommandOpen(false);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/55" />
        <Dialog.Content className="fixed left-1/2 top-[12vh] z-[90] w-[min(640px,calc(100vw-32px))] -translate-x-1/2 overflow-hidden rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]">
          {/* Radix requires a title and description; both are visually hidden
              because the palette's own search box is the visible affordance. */}
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <Dialog.Description className="sr-only">Search for a command and press Enter to run it.</Dialog.Description>
          <div className="flex items-center gap-2.5 border-b border-[var(--border-c)] p-3">
            <Search className="h-4 w-4 text-[var(--text-2)]" />
            <Input
              autoFocus
              aria-label="Search commands"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search commands..."
              className="flex-1 border-0 bg-transparent"
            />
            <Dialog.Close asChild>
              <button
                className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                aria-label="Close"
              >
                <X />
              </button>
            </Dialog.Close>
          </div>
          <div className="max-h-[420px] overflow-y-auto p-1.5">
            {visible.map((command) => (
              <button
                className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2.5 text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                key={`${command.group}:${command.label}`}
                onClick={() => {
                  setCommandOpen(false);
                  command.action();
                }}
              >
                <span>{command.label}</span>
                <small className="text-[var(--text-3)]">{command.group}</small>
              </button>
            ))}
            {visible.length === 0 && <div className="p-7 text-center text-[var(--text-3)]">No commands found.</div>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

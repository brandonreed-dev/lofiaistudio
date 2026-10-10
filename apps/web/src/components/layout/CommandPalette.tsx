import { useState } from 'react';
import { useCollection, runWorkflow } from '@/lib/queries/collections';
import { useNavigate } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { pathForView } from '@/routes/routePaths';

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
    <div className="fixed inset-0 z-[80] bg-black/55" onClick={() => setCommandOpen(false)}>
      <div
        className="fixed left-1/2 top-[12vh] w-[min(640px,calc(100vw-32px))] -translate-x-1/2 overflow-hidden rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border-c)] p-3">
          <Search className="h-4 w-4 text-[var(--text-2)]" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search commands..."
            className="flex-1 border-0 bg-transparent text-[var(--text-0)] outline-none"
          />
          <button
            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
            onClick={() => setCommandOpen(false)}
          >
            <X />
          </button>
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
      </div>
    </div>
  );
}

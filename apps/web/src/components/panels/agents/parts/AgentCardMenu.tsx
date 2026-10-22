import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import type { Agent } from '@lofiaistudio/shared';
import { triggerDownload } from '@/components/ui/dialog';
import type { AgentActions } from '../hooks/useAgentActions';
import { deleteImpact } from '../agentHelpers';
import type { AgentAssociations } from '../types';

/**
 * The card's `⋯` menu.
 *
 * Its open flag lives here rather than in the card or the store: one component uses it,
 * and a menu that closed only on a second click of its own button would be a trap, so
 * it also closes on Escape and on a click outside.
 *
 * All four actions are real — Duplicate creates a copy, Enable/Disable writes the
 * stored status, Export JSON downloads the agent's own record, and Delete goes through
 * the shared confirm with the actual consequences spelled out.
 */
export function AgentCardMenu({
  agent,
  associations,
  actions,
}: {
  agent: Agent;
  associations: AgentAssociations;
  actions: AgentActions;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const run = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-label={`More actions for ${agent.name}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
      >
        <MoreHorizontal size={14} />
      </button>
      {open && (
        <div className="absolute right-0 top-6 z-10 min-w-[160px] rounded-lg border border-[var(--border-c)] bg-[var(--bg-1)] p-1 shadow-[0_10px_30px_rgba(0,0,0,0.25)]">
          <MenuItem onClick={() => run(() => void actions.duplicate(agent))}>Duplicate</MenuItem>
          <MenuItem
            onClick={() =>
              run(() => void actions.setStatus(agent, agent.status === 'disabled' ? 'active' : 'disabled'))
            }
          >
            {agent.status === 'disabled' ? 'Enable' : 'Disable'}
          </MenuItem>
          <MenuItem
            onClick={() =>
              run(() => triggerDownload(`${(agent.name ?? 'agent').replace(/\s+/g, '-').toLowerCase()}.json`, agent))
            }
          >
            Export JSON
          </MenuItem>
          <MenuItem danger onClick={() => run(() => void actions.remove(agent, deleteImpact(agent, associations)))}>
            Delete…
          </MenuItem>
        </div>
      )}
    </div>
  );
}

function MenuItem({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`block w-full cursor-pointer rounded-md border-0 bg-transparent px-3 py-1.5 text-left text-[13px] transition-colors hover:bg-[var(--bg-3)] ${
        danger ? 'text-[var(--red)]' : 'text-[var(--text-0)]'
      }`}
    >
      {children}
    </button>
  );
}

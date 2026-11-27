import type { AgentStatus } from '@lofiaistudio/shared';
import type { AgentSort } from './types';

/**
 * The panel's pure tables: what a status looks like, what you can sort by, and the
 * starter personas.
 *
 * No JSX and no React, so it is trivially unit-tested and can be imported by the
 * card, the list, the filter bar and the drawer without any of them owning a
 * second copy of the same table.
 */

export interface AgentStatusMeta {
  label: string;
  /** `--green` / `--amber` / `--red` / `--text-3`, used for the dot and the chip. */
  color: string;
  /** Tone for `StatusPill`-style rendering in the drawer and the list. */
  tone: 'ok' | 'warn' | 'err' | 'muted';
  /** One line explaining what the status means, for the drawer. */
  hint: string;
}

export const AGENT_STATUS_META: Record<AgentStatus, AgentStatusMeta> = {
  // `active` is the stored "enabled" state; the panel labels it Available so it cannot be
  // confused with the live "busy" a running task produces.
  active: { label: 'Available', color: 'var(--green)', tone: 'ok', hint: 'Enabled and ready to take work.' },
  busy: {
    label: 'Busy',
    color: 'var(--amber)',
    tone: 'warn',
    hint: 'Marked busy. This is a stored flag — a running task is a run, below.',
  },
  idle: { label: 'Idle', color: 'var(--text-3)', tone: 'muted', hint: 'Configured but not working.' },
  disabled: { label: 'Disabled', color: 'var(--red)', tone: 'err', hint: 'Excluded from the roster counts.' },
};

/** The status tabs, in the order the filter bar shows them. */
export const AGENT_STATUS_ORDER: Array<'all' | AgentStatus> = ['all', 'active', 'busy', 'idle', 'disabled'];

/** The sort options, all backed by a real field. */
export const AGENT_SORT_OPTIONS: ReadonlyArray<{ value: AgentSort; label: string }> = [
  { value: 'name', label: 'Name' },
  { value: 'recent', label: 'Recently active' },
  { value: 'status', label: 'Status' },
  { value: 'model', label: 'Model' },
];

/** Avatar gradient pairs a new agent can pick from (the mock's swatch row). */
export const AGENT_COLOR_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['#0ea5e9', '#6366f1'],
  ['#14b8a6', '#0ea5e9'],
  ['#6366f1', '#8e3fd1'],
  ['#e0449c', '#e08a1e'],
  ['#12a36b', '#0ea5e9'],
  ['#e08a1e', '#e5484d'],
];

/**
 * Starter personas.
 *
 * A pure catalogue rather than a server concept: picking one creates an agent with
 * that persona (via the same `createEntity` path the drawer uses) and then opens the
 * drawer to fine-tune it. The mock's six cards are all here, and "Blank" is the
 * honest default — a name and a prompt that say nothing they do not mean.
 */
export interface AgentTemplate {
  id: string;
  name: string;
  /** One line for the picker card. */
  summary: string;
  role: string;
  systemPrompt: string;
}

export const AGENT_TEMPLATES: ReadonlyArray<AgentTemplate> = [
  {
    id: 'blank',
    name: 'Blank',
    summary: 'A clean slate',
    role: 'Local AI worker',
    systemPrompt: 'You are a helpful LoFi AI Studio agent. Be clear, practical and collaborative.',
  },
  {
    id: 'researcher',
    name: 'Researcher',
    summary: 'Finds and summarises sources',
    role: 'Research assistant',
    systemPrompt:
      'You are a careful research assistant. Search, cross-check sources, and summarise findings with their caveats.',
  },
  {
    id: 'coder',
    name: 'Coder',
    summary: 'Reads, writes and reviews code',
    role: 'Coding agent',
    systemPrompt:
      'You are a senior engineer. Read the project files, propose the smallest change that works, and explain the trade-offs.',
  },
  {
    id: 'social',
    name: 'Social manager',
    summary: 'Drafts and schedules posts',
    role: 'Social media manager',
    systemPrompt:
      'You manage social posts. Draft in the brand voice, suggest timing, and never publish without approval.',
  },
  {
    id: 'support',
    name: 'Support agent',
    summary: 'Triages and answers email',
    role: 'Support triage',
    systemPrompt: 'You triage inbound messages, draft replies for a human to approve, and note follow-ups as tasks.',
  },
  {
    id: 'spokesperson',
    name: 'Spokesperson',
    summary: 'Friendly front door for users',
    role: 'Studio spokesperson',
    systemPrompt:
      'You are the spokesperson for LoFi AI Studio: friendly, professional, and the entry point for new users.',
  },
];

/** The colour pair to give a new agent, cycled so a fresh roster is not one colour. */
export function colorPairFor(index: number): readonly [string, string] {
  return AGENT_COLOR_PAIRS[index % AGENT_COLOR_PAIRS.length]!;
}

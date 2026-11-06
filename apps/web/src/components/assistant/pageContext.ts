import type { View } from '@/stores';
import { VIEW_LABELS } from '@/routes/viewTypes';
import type { NavBadgeCounts } from '@/components/layout/navBadges';

/**
 * What the assistant knows about the page you are on.
 *
 * Two rules carry this module, and they are why it is pure and table-driven:
 *
 * 1. **A figure is only ever one the shell already measured.** The numbers come from the same
 *    `useShellCounts()` reads the sidebar badges use — no new request is made for the dock — and a
 *    page with nothing measured says nothing rather than inventing a total.
 * 2. **The disclosure can be checked.** `sources` names the reads behind `summary`, so "what the
 *    assistant can see" lists facts rather than a reassuring paragraph.
 */
export interface AssistantPageContext {
  /** The page's own label, e.g. `Jobs`. */
  label: string;
  /** One measured sentence, or `null` when nothing on this page is measured. */
  summary: string | null;
  /** Starter prompts for this page. Static text — never a figure. */
  suggestions: string[];
  /** The reads `summary` was derived from, named for the disclosure. */
  sources: string[];
  /**
   * The project the Studio is scoped to, or `null` under All projects.
   *
   * It travels with the context because the two facts have to be stated **together**: the shell's
   * counts are studio-wide, while the panels on the page filter by the scope. A model told only the
   * counts would answer "7 cards" for a board showing two.
   */
  scopeLabel: string | null;
}

function count(n: number, singular: string, plural = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** The label a page shows, from the one table the shell uses for navigation. */
function labelFor(view: View | null | undefined): string {
  if (!view) return 'this page';
  return VIEW_LABELS[view] ?? 'this page';
}

/**
 * The suggestions each page offers.
 *
 * They are prompts, not features: every one is answerable in words today. A suggestion that needs an
 * action arrives with the approval card (Phase 3), not here.
 */
const SUGGESTIONS: Partial<Record<View, string[]>> = {
  dashboard: ['What needs attention?', 'Which runtimes are offline?'],
  text: ['Summarise this conversation so far', 'Which model should I use for this?'],
  image: ['How do I write a better prompt?', 'Which image model is installed?'],
  audio: ['Which speech models are installed?', 'How do I transcribe a recording?'],
  video: ['Which video runtimes are connected?', 'What does a clip request cost me?'],
  '3d': ['Which 3D runtimes are connected?', 'What formats can I preview?'],
  code: ['Explain what this workspace is', 'How do I open a file?'],
  inbox: ['What is unread?', 'Which mail needs a reply?'],
  socials: ['Which networks are connected?', 'What arrived today?'],
  calendar: ['What is on today?', 'Where is my next free slot?'],
  tasks: ['What is overdue?', 'What is in progress?'],
  jobs: ['What runs in the next 24 hours?', 'Which job failed last?'],
  agents: ['What can each agent do?', 'Which agent should I ask?'],
  skills: ['Which skills need a runtime?', 'How do I test a skill?'],
  workflows: ['Which workflows exist?', 'How does this workflow run?'],
  projects: ['What do my projects contain?', 'Which environments are used?'],
  servers: ['Which runtimes are offline?', 'How do I point Studio at a server?'],
  models: ['Which models are installed?', 'Which models are loaded?'],
  storage: ['How much is in each source?', 'What did the runtimes write?'],
  integrations: ['Which integrations are connected?', 'What needs attention?'],
  users: ['Who has access?', 'What roles exist?'],
  settings: ['Where are the runtime endpoints?', 'What does Reset change?'],
  license: ['What licence does this build use?', 'What is not included?'],
};

/**
 * The context for one view.
 *
 * `counts` is `null` before the shell's first read arrives — in which case every page reads as
 * unmeasured rather than as zero, which is the difference between "nothing is scheduled" and "nothing
 * has been read yet".
 */
export function pageContextFor(
  view: View | null | undefined,
  counts: NavBadgeCounts | null,
  scope: { scopeLabel: string | null } = { scopeLabel: null },
): AssistantPageContext {
  const label = labelFor(view);
  const suggestions = (view && SUGGESTIONS[view]) ?? ['What can you do here?', 'Where do I start?'];
  if (!view || !counts) return { label, summary: null, suggestions, sources: [], scopeLabel: scope.scopeLabel };

  const measured = (summary: string, ...sources: string[]): AssistantPageContext => ({
    label,
    summary,
    suggestions,
    sources,
    scopeLabel: scope.scopeLabel,
  });

  switch (view) {
    case 'dashboard':
      return measured(
        `${counts.runningRuntimes}/${counts.totalRuntimes} runtimes connected · ${count(counts.models, 'model')} installed`,
        'runtime status',
        'installed models',
      );
    case 'servers':
      return measured(`${counts.runningRuntimes} of ${counts.totalRuntimes} runtimes connected`, 'runtime status');
    case 'models':
      return measured(`${count(counts.models, 'model')} installed across every modality`, 'installed models');
    case 'agents':
      return measured(count(counts.agents, 'agent'), 'agents collection');
    case 'workflows':
      return measured(count(counts.workflows, 'workflow'), 'workflows collection');
    case 'skills':
      return measured(count(counts.skills, 'skill'), 'skills collection');
    case 'jobs':
      return measured(count(counts.taskSchedules, 'scheduled job'), 'task schedules collection');
    case 'tasks':
      return measured(`${count(counts.openTasks, 'card')} in flight`, 'board cards not in Done');
    case 'calendar':
      return measured(`${count(counts.calendarItemsToday, 'item')} today`, 'calendar events', 'scheduled-run overlay');
    case 'inbox':
      return measured(count(counts.unreadMessages, 'unread message'), 'inbox summary');
    case 'socials':
      return measured(count(counts.socialUnread, 'unread inbound item'), 'social summary');
    case 'projects':
      return measured(count(counts.projects, 'project'), 'projects collection');
    case 'text':
      // The Chat panel's own count is the channel drafts, which is what its badge shows.
      return counts.pendingApprovals > 0
        ? measured(count(counts.pendingApprovals, 'draft') + ' awaiting approval', 'channel approvals')
        : { label, summary: null, suggestions, sources: [], scopeLabel: scope.scopeLabel };
    default:
      // Storage, Integrations, Users, Settings, License, Code and the generators: nothing on them is
      // measured by the shell, so the dock names the page and says nothing more.
      return { label, summary: null, suggestions, sources: [], scopeLabel: scope.scopeLabel };
  }
}

/**
 * The sentence prepended to a prompt when page context is on.
 *
 * It states the page and the measured summary, and says so when there is no summary — so the model is
 * told what it does *not* know rather than left to guess. The caller sends nothing at all when the
 * toggle is off, which is what keeps the switch from being decorative.
 *
 * When a project is in scope it says **which one and what that does not cover**: the shell's counts stay
 * studio-wide, and a model that assumed otherwise would quote a whole-studio total for a panel that is
 * showing one project.
 */
export function pageContextPrompt(context: AssistantPageContext): string {
  const summary = context.summary
    ? `What that page currently shows: ${context.summary}.`
    : 'No figures from that page are available to you; ask rather than assume.';
  const scope = context.scopeLabel
    ? ` The Studio is scoped to the project "${context.scopeLabel}": that page's lists and charts show only that project's rows, while the counts quoted above are Studio-wide.`
    : '';
  return `[Page context] The user is on the "${context.label}" page of LoFi AI Studio. ${summary}${scope}\n\n`;
}

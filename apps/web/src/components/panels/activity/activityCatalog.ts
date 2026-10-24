import type { View } from '@/routes/viewTypes';
import type { ActivityOutcome, ActivityPreset, ActivityRange } from './types';

/** Range options: the label the header shows and the window they select. */
export const ACTIVITY_RANGES: ReadonlyArray<{
  value: ActivityRange;
  label: string;
  short: string;
  ms: number;
}> = [
  { value: '1h', label: 'Last hour', short: '1h', ms: 3_600_000 },
  { value: '24h', label: 'Last 24 hours', short: '24h', ms: 86_400_000 },
  { value: '7d', label: 'Last 7 days', short: '7d', ms: 604_800_000 },
  { value: '30d', label: 'Last 30 days', short: '30d', ms: 2_592_000_000 },
];

export const RANGE_MS: Record<ActivityRange, number> = {
  '1h': 3_600_000,
  '24h': 86_400_000,
  '7d': 604_800_000,
  '30d': 2_592_000_000,
};

/** The quick filters above the log. */
export const ACTIVITY_PRESETS: ReadonlyArray<{ value: ActivityPreset; label: string }> = [
  { value: 'all', label: 'All activity' },
  { value: 'errors', label: 'Errors only' },
  { value: 'slow', label: 'Slow (>5 s)' },
  { value: 'workflows', label: 'Workflows' },
  { value: 'agents', label: 'Agents' },
  { value: 'media', label: 'Generative media' },
];

/**
 * Outcome metadata.
 *
 * `unknown` is a real bucket, not a placeholder: rows written before the server
 * recorded a status have no outcome, and colouring them green would turn legacy
 * noise into a success metric.
 */
export const ACTIVITY_STATUS_META: Record<ActivityOutcome, { label: string; color: string }> = {
  success: { label: 'Success', color: 'var(--green)' },
  warning: { label: 'Warning', color: 'var(--amber)' },
  error: { label: 'Error', color: 'var(--red)' },
  info: { label: 'Info', color: 'var(--accent-2)' },
  unknown: { label: 'Unknown', color: 'var(--text-3)' },
};

export const ACTIVITY_STATUS_ORDER: ActivityOutcome[] = ['success', 'warning', 'error', 'info', 'unknown'];

interface TypeMeta {
  label: string;
  color: string;
  view?: View;
}

/**
 * Known event types. Anything absent still renders: `typeMeta()` derives a
 * label from the type string, so a new server event cannot disappear from the
 * panel just because this table was not updated.
 */
export const ACTIVITY_TYPE_META: Record<string, TypeMeta> = {
  'runtime.text.completed': { label: 'Text', color: 'var(--accent)', view: 'servers' },
  'runtime.image.completed': { label: 'Image', color: 'var(--amber)', view: 'servers' },
  'runtime.video.completed': { label: 'Video', color: 'var(--green)', view: 'servers' },
  'runtime.audio.transcribed': { label: 'Transcription', color: 'var(--pink)', view: 'servers' },
  'runtime.audio.synthesized': { label: 'Speech', color: 'var(--pink)', view: 'servers' },
  'runtime.3d.completed': { label: '3D', color: 'var(--blue)', view: 'servers' },
  'workflow.run.started': { label: 'Workflow', color: 'var(--accent-2)', view: 'workflows' },
  'workflow.run.completed': { label: 'Workflow', color: 'var(--accent-2)', view: 'workflows' },
  'workflow.run.failed': { label: 'Workflow', color: 'var(--accent-2)', view: 'workflows' },
  'workflow.imported': { label: 'Workflow import', color: 'var(--accent-2)', view: 'workflows' },
  'workflow.version.restored': { label: 'Version restore', color: 'var(--accent-2)', view: 'workflows' },
  'webhook.triggered': { label: 'Webhook', color: 'var(--accent-2)', view: 'integrations' },
  'models.download.started': { label: 'Download', color: 'var(--blue)', view: 'models' },
  'models.download.deleted': { label: 'Download', color: 'var(--blue)', view: 'models' },
  'system.seeded': { label: 'System', color: 'var(--text-2)' },
  'runtime.ready': { label: 'Runtime', color: 'var(--text-2)', view: 'servers' },
  // Recorded runtime lifecycle transitions, written by
  // `services/runtimes/runtimeEventRecorder` — one row per process or connectivity change.
  // `entityType: 'runtimes'` is what makes "Open in Servers" work.
  'runtime.started': { label: 'Runtime', color: 'var(--text-2)', view: 'servers' },
  'runtime.stopped': { label: 'Runtime', color: 'var(--text-2)', view: 'servers' },
  'runtime.crashed': { label: 'Runtime', color: 'var(--text-2)', view: 'servers' },
  'runtime.restarted': { label: 'Runtime', color: 'var(--text-2)', view: 'servers' },
  'runtime.online': { label: 'Runtime', color: 'var(--text-2)', view: 'servers' },
  'runtime.offline': { label: 'Runtime', color: 'var(--text-2)', view: 'servers' },
  'chat.created': { label: 'Chat', color: 'var(--accent)', view: 'text' },
  'chat.updated': { label: 'Chat', color: 'var(--accent)', view: 'text' },
  // Recorded agent work, written by the run recorder — one row per run, whichever
  // surface ran it. `entityType: 'agents'` is what makes "Open in Agents" work.
  'agent.run.completed': { label: 'Agent', color: 'var(--accent-2)', view: 'agents' },
  'agent.run.failed': { label: 'Agent', color: 'var(--accent-2)', view: 'agents' },
  'agent.run.cancelled': { label: 'Agent', color: 'var(--accent-2)', view: 'agents' },
  // Recorded skill executions, written by `services/skills/skillRunRecorder` — one row per
  // run, whichever surface ran it (the panel's Test run, an agent's tool call, a workflow
  // node). `entityType: 'skills'` is what makes "Open in Skills" work.
  'skill.run.completed': { label: 'Skill', color: 'var(--blue)', view: 'skills' },
  'skill.run.failed': { label: 'Skill', color: 'var(--blue)', view: 'skills' },
  'skill.run.skipped': { label: 'Skill', color: 'var(--blue)', view: 'skills' },
  'skill.version.restored': { label: 'Version restore', color: 'var(--blue)', view: 'skills' },
};

/** Event types that count as generative media for the preset. */
export const MEDIA_TYPES = new Set([
  'runtime.image.completed',
  'runtime.video.completed',
  'runtime.audio.transcribed',
  'runtime.audio.synthesized',
  'runtime.3d.completed',
]);

/** Entity type / prefix → the panel that owns it. */
const ENTITY_VIEW: Record<string, { view: View; label: string }> = {
  agent: { view: 'agents', label: 'Agents' },
  agents: { view: 'agents', label: 'Agents' },
  skill: { view: 'skills', label: 'Skills' },
  skills: { view: 'skills', label: 'Skills' },
  workflow: { view: 'workflows', label: 'Workflows' },
  workflows: { view: 'workflows', label: 'Workflows' },
  project: { view: 'projects', label: 'Projects' },
  projects: { view: 'projects', label: 'Projects' },
  task: { view: 'tasks', label: 'Tasks' },
  tasks: { view: 'tasks', label: 'Tasks' },
  taskSchedule: { view: 'jobs', label: 'Jobs' },
  taskSchedules: { view: 'jobs', label: 'Jobs' },
  calendarEvent: { view: 'calendar', label: 'Calendar' },
  calendarEvents: { view: 'calendar', label: 'Calendar' },
  model: { view: 'models', label: 'Models' },
  models: { view: 'models', label: 'Models' },
  download: { view: 'models', label: 'Models' },
  downloads: { view: 'models', label: 'Models' },
  runtime: { view: 'servers', label: 'Servers' },
  runtimes: { view: 'servers', label: 'Servers' },
  webhook: { view: 'integrations', label: 'Integrations' },
  webhooks: { view: 'integrations', label: 'Integrations' },
  integration: { view: 'integrations', label: 'Integrations' },
  integrations: { view: 'integrations', label: 'Integrations' },
  user: { view: 'users', label: 'Users' },
  users: { view: 'users', label: 'Users' },
  role: { view: 'users', label: 'Users & Roles' },
  roles: { view: 'users', label: 'Users & Roles' },
  organization: { view: 'organizations', label: 'Organizations' },
  organizations: { view: 'organizations', label: 'Organizations' },
  channel: { view: 'text', label: 'Chat' },
  channels: { view: 'text', label: 'Chat' },
  chat: { view: 'text', label: 'Chat' },
  session: { view: 'text', label: 'Chat' },
  storage: { view: 'storage', label: 'Storage' },
  file: { view: 'storage', label: 'Storage' },
  code: { view: 'code', label: 'Code' },
};

/** `runtime.3d.completed` → “Runtime 3d completed”. */
function humaniseType(type: string): string {
  const [prefix = type, ...rest] = type.split('.');
  const base = prefix
    .replace(/s$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase();
  const action = rest.join(' ').toLowerCase();
  return [base, action]
    .filter(Boolean)
    .join(' ')
    .split(' ')
    .filter(Boolean)
    .map((word, index) => (index === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(' ');
}

/** Label, colour and destination for any event type. */
export function typeMeta(type: string): TypeMeta {
  const exact = ACTIVITY_TYPE_META[type];
  if (exact) return exact;
  if (type.startsWith('runtime.')) return { label: 'Runtime', color: 'var(--accent-2)' };
  if (type.startsWith('workflow.')) return { label: 'Workflow', color: 'var(--accent-2)' };
  if (type.startsWith('agent')) return { label: 'Agent', color: 'var(--accent-2)' };
  if (type.startsWith('models.')) return { label: 'Model', color: 'var(--blue)' };
  if (type.startsWith('webhook')) return { label: 'Webhook', color: 'var(--accent-2)' };
  return { label: humaniseType(type), color: 'var(--text-2)' };
}

/** The panel that owns an entity (or an event's type prefix), if one does. */
export function entityView(entityType?: string, type?: string): { view: View; label: string } | null {
  if (entityType && ENTITY_VIEW[entityType]) return ENTITY_VIEW[entityType]!;
  if (type) {
    const [prefix] = type.split('.');
    if (prefix && ENTITY_VIEW[prefix]) return ENTITY_VIEW[prefix]!;
  }
  return null;
}

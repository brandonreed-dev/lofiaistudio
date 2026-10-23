import type {
  DashboardMetrics,
  Modality,
  ProviderDescriptor,
  RuntimeEvent,
  RuntimeServiceId,
  RuntimeStatus,
  SupervisorServiceStatus,
  SupervisorSnapshot,
  SystemResources,
} from '@lofiaistudio/shared';
import { MODALITIES, RUNTIME_SERVICES, SERVICE_FOR_RUNTIME } from '@lofiaistudio/shared';
import { formatBytes } from '@/components/ui/feedback';
import { serviceCapabilities } from './runtimeCatalog';
import type {
  ServerConflict,
  ServerDependency,
  ServerFilters,
  ServerImpact,
  ServerKpi,
  ServerRow,
  ServerStatus,
} from './types';

/**
 * The Servers panel's pure logic.
 *
 * Five reads become one row per **service** (`buildServerRows`), and every figure, filter
 * and view derives from those rows — so the KPI row, the cards, the dependency view and the
 * incidents count cannot disagree about what is online or what served what.
 *
 * Every figure carries its coverage rule: a value with no measurement is `—` with a caption,
 * never a zero (`docs/dashboard.md` sets the rule; `docs/activity.md` and `docs/agents.md`
 * follow it).
 */

export interface ServerSources {
  runtimes: RuntimeStatus[];
  supervisor?: SupervisorSnapshot | undefined;
  /** Every provider, so a service's modalities are known whether or not it is online. */
  providers: ProviderDescriptor[];
  metrics?: DashboardMetrics | undefined;
  resources?: SystemResources | undefined;
  /** The recorded transitions, newest first. */
  events: RuntimeEvent[];
  /** What the app is currently pointed at, per modality (`modelStore`). */
  selectedProviders: Partial<Record<Modality, string | null>>;
}

/** How far back the incidents figure looks. */
export const INCIDENT_WINDOW_HOURS = 48;

/**
 * A row's state, derived rather than read from one field.
 *
 * The process state is the more specific truth when Studio owns the process: a service can
 * be `running` and still not answer (its probe failed), and that is `offline` — a real
 * incident — not `online`. A service with no endpoint *and* an endpoint key has simply not
 * been pointed anywhere yet, which is neither.
 */
export function serverStatus(input: {
  connected: boolean;
  endpoint: string;
  requiresEndpoint: boolean;
  process: SupervisorServiceStatus | undefined;
}): ServerStatus {
  switch (input.process?.state) {
    case 'starting':
    case 'restarting':
      return 'starting';
    case 'stopping':
      return 'stopping';
    case 'crashed':
      return 'crashed';
    default:
      break;
  }
  if (input.requiresEndpoint && input.endpoint.trim() === '') return 'unconfigured';
  return input.connected ? 'online' : 'offline';
}

/** Requests, errors and a weighted latency for one service, from the metrics payload. */
export function metricsFor(
  metrics: DashboardMetrics | undefined,
  adapters: readonly string[],
): { requests: number; errors: number; avgLatencyMs: number | null; measured: number } {
  const rows = (metrics?.models ?? []).filter((row) => row.runtime !== undefined && adapters.includes(row.runtime));
  if (rows.length === 0) return { requests: 0, errors: 0, avgLatencyMs: null, measured: 0 };

  let requests = 0;
  let errors = 0;
  let weighted = 0;
  let weight = 0;
  let measured = 0;
  for (const row of rows) {
    requests += row.requests;
    errors += row.errors;
    if (row.avgLatencyMs !== null) {
      // Weighted by requests, so a model used once cannot outweigh the service's real mean.
      weighted += row.avgLatencyMs * row.requests;
      weight += row.requests;
      measured += 1;
    }
  }
  return { requests, errors, avgLatencyMs: weight > 0 ? weighted / weight : null, measured };
}

/** Every service, joined with health, process state, capabilities, usage and history. */
export function buildServerRows(sources: ServerSources): ServerRow[] {
  const supervisionEnabled = sources.supervisor?.enabled ?? false;
  const processByService = new Map<RuntimeServiceId, SupervisorServiceStatus>(
    (sources.supervisor?.services ?? []).map((status) => [status.service, status]),
  );
  const providersByRuntime = new Map(
    sources.providers.filter((provider) => provider.kind === 'local').map((provider) => [provider.id, provider]),
  );

  const latestEvent = new Map<RuntimeServiceId, RuntimeEvent>();
  for (const event of [...sources.events].sort((a, b) => b.at.localeCompare(a.at))) {
    if (!latestEvent.has(event.service)) latestEvent.set(event.service, event);
  }

  return (Object.keys(RUNTIME_SERVICES) as RuntimeServiceId[]).map((service) => {
    const definition = RUNTIME_SERVICES[service];
    const statuses = sources.runtimes.filter((status) => definition.adapters.includes(status.type));
    const models = statuses.flatMap((status) => status.models);
    const process = processByService.get(service);
    const endpoint = statuses.find((status) => status.endpoint.trim() !== '')?.endpoint ?? '';
    const provider = definition.adapters
      .map((adapter) => providersByRuntime.get(adapter))
      .find((entry) => entry !== undefined);
    const usage = metricsFor(sources.metrics, definition.adapters);
    const lastEvent = latestEvent.get(service);
    const vramUsage = statuses.find((status) => status.vramUsage !== undefined)?.vramUsage;
    const vramTotal = statuses.find((status) => status.vramTotal !== undefined)?.vramTotal;
    const version = statuses.find((status) => status.version !== undefined)?.version;

    return {
      service,
      label: definition.label,
      kind: definition.kind,
      adapters: [...definition.adapters],
      modalities: provider ? [...provider.supportedModalities] : [],
      status: serverStatus({
        connected: statuses.some((status) => status.connected),
        endpoint,
        requiresEndpoint: definition.endpointKey !== null,
        process,
      }),
      process,
      endpoint,
      models,
      loadedCount: models.filter((model) => model.status === 'loaded').length,
      requests: usage.requests,
      avgLatencyMs: usage.avgLatencyMs,
      errors: usage.errors,
      capabilities: serviceCapabilities(service, supervisionEnabled),
      ...(version === undefined ? {} : { version }),
      ...(vramUsage === undefined ? {} : { vramUsage }),
      ...(vramTotal === undefined ? {} : { vramTotal }),
      ...(lastEvent === undefined ? {} : { lastEvent }),
    };
  });
}

/** Real counts per status filter, so the chips cannot disagree with the grid. */
export function serverStatusCounts(rows: ServerRow[]): Record<'all' | 'online' | 'offline' | 'attention', number> {
  return {
    all: rows.length,
    online: rows.filter((row) => row.status === 'online').length,
    offline: rows.filter((row) => row.status === 'offline' || row.status === 'crashed').length,
    attention: rows.filter((row) => row.status !== 'online' && row.status !== 'unconfigured').length,
  };
}

/** Search, status and kind, as one pure derivation. */
export function filterServerRows(rows: ServerRow[], filters: ServerFilters): ServerRow[] {
  const query = filters.search.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.kind !== 'all' && row.kind !== filters.kind) return false;
    if (filters.status === 'online' && row.status !== 'online') return false;
    if (filters.status === 'offline' && row.status !== 'offline' && row.status !== 'crashed') return false;
    if (filters.status === 'attention' && (row.status === 'online' || row.status === 'unconfigured')) return false;
    if (!query) return true;
    return `${row.label} ${row.service} ${row.endpoint} ${row.adapters.join(' ')}`.toLowerCase().includes(query);
  });
}

/**
 * Two services pointed at the same address.
 *
 * `qwen3-asr` and `qwen3-tts` are one service here, which is why this looks for two
 * *services* on one URL rather than two adapters — the pair that legitimately shares port
 * 8001 is not a conflict, and reporting it as one was the bug this table exists to avoid.
 */
export function serverConflicts(rows: ServerRow[]): ServerConflict[] {
  const byUrl = new Map<string, ServerRow[]>();
  for (const row of rows) {
    const url = row.endpoint.trim().replace(/\/+$/, '').toLowerCase();
    if (!url || !row.capabilities.probeable) continue;
    byUrl.set(url, [...(byUrl.get(url) ?? []), row]);
  }
  return [...byUrl.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([url, group]) => ({
      url,
      services: group.map((row) => ({ service: row.service, label: row.label })),
    }));
}

/** What the app is pointed at for each modality, and whether that service is up. */
export function serverDependencies(
  rows: ServerRow[],
  selected: Partial<Record<Modality, string | null>>,
): ServerDependency[] {
  return (Object.keys(MODALITIES) as Modality[]).map((modality) => {
    const provider = selected[modality] ?? null;
    const service = provider
      ? (SERVICE_FOR_RUNTIME as Record<string, RuntimeServiceId | undefined>)[provider]
      : undefined;
    const row = service ? rows.find((entry) => entry.service === service) : undefined;
    return {
      modality,
      provider,
      ...(service === undefined ? {} : { service }),
      ...(row === undefined ? {} : { row }),
      // A cloud provider has no local service to be broken; only a missing local runtime is.
      broken: Boolean(row && row.status !== 'online'),
    };
  });
}

/**
 * Services that are not online, and the modalities that lose their provider with them.
 *
 * `unconfigured` is excluded: a service nobody has pointed anywhere is not an outage, and
 * counting it would make the list permanently noisy on a fresh install.
 */
export function serverImpacts(rows: ServerRow[], dependencies: ServerDependency[]): ServerImpact[] {
  return rows
    .filter((row) => row.status !== 'online' && row.status !== 'unconfigured')
    .map((row) => ({
      service: row.service,
      label: row.label,
      status: row.status,
      modalities: dependencies
        .filter((dependency) => dependency.service === row.service && dependency.broken)
        .map((dependency) => dependency.modality),
    }));
}

/** The recorded incidents inside the window, newest first. */
export function incidentsInWindow(events: RuntimeEvent[], now = Date.now()): RuntimeEvent[] {
  const cutoff = now - INCIDENT_WINDOW_HOURS * 60 * 60 * 1000;
  return events.filter(
    (event) => (event.type === 'crashed' || event.type === 'offline') && Date.parse(event.at) >= cutoff,
  );
}

/** The transitions recorded for one service, newest first. */
export function eventsForService(events: RuntimeEvent[], service: RuntimeServiceId): RuntimeEvent[] {
  return events.filter((event) => event.service === service);
}

/** `—` when nothing measured, milliseconds under a second, seconds above it. */
export function formatLatency(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`;
}

/** `n of m loaded · reported by x of y services` — the coverage rule for a summed figure. */
export function loadedCoverage(rows: ServerRow[]): string {
  const reporting = rows.filter((row) => row.models.length > 0).length;
  const loaded = rows.reduce((total, row) => total + row.loadedCount, 0);
  const models = rows.reduce((total, row) => total + row.models.length, 0);
  return `${loaded} of ${models} loaded · reported by ${reporting} of ${rows.length} services`;
}

/**
 * The six measured figures.
 *
 * Each one is either measured or `—`, and every one carries the coverage that makes it
 * honest. Nothing here is multiplied by an assumed price or divided by a guessed capacity:
 * the mock's "memory in use / 32 GB" bar had no per-service attribution to divide by, so the
 * card reports the *host* figure `GET /api/system/resources` actually measures.
 */
export function serverKpis(rows: ServerRow[], sources: ServerSources): ServerKpi[] {
  const online = rows.filter((row) => row.status === 'online').length;
  const offline = rows.length - online;
  const loaded = rows.reduce((total, row) => total + row.loadedCount, 0);
  const models = rows.reduce((total, row) => total + row.models.length, 0);

  const metrics = sources.metrics;
  const measured = (metrics?.models ?? []).filter((row) => row.avgLatencyMs !== null);
  const weighted = measured.reduce((total, row) => total + (row.avgLatencyMs ?? 0) * row.requests, 0);
  const weight = measured.reduce((total, row) => total + row.requests, 0);
  const latency = weight > 0 ? weighted / weight : null;

  const memory = sources.resources?.memory;
  const cpu = sources.resources?.cpu.usagePercent;
  const incidents = incidentsInWindow(sources.events).length;

  return [
    {
      id: 'online',
      label: 'Runtimes online',
      value: `${online} / ${rows.length}`,
      caption: offline === 0 ? 'Every service answered' : `${offline} not online`,
      tone: offline === 0 ? 'green' : 'amber',
    },
    {
      id: 'models',
      label: 'Models loaded',
      value: models === 0 ? '—' : `${loaded} of ${models}`,
      caption: models === 0 ? 'No service reported a model list' : loadedCoverage(rows),
      tone: 'accent',
    },
    {
      id: 'requests',
      label: 'Requests',
      value: metrics ? String(metrics.totals.requests) : '—',
      caption: metrics ? `Measured over ${metrics.range}` : 'No usage recorded yet',
      tone: 'blue',
    },
    {
      id: 'latency',
      label: 'Avg latency',
      value: formatLatency(latency),
      caption:
        measured.length === 0
          ? 'No runtime reported a duration'
          : `From ${measured.length} of ${(metrics?.models ?? []).length} models`,
      tone: 'amber',
    },
    {
      id: 'memory',
      label: 'Host memory',
      value: memory ? `${formatBytes(memory.usedBytes)} / ${formatBytes(memory.totalBytes)}` : '—',
      caption: cpu === undefined ? 'CPU not reported by this platform' : `CPU ${cpu}% busy`,
      tone: 'purple',
    },
    {
      id: 'incidents',
      label: `Incidents · ${INCIDENT_WINDOW_HOURS} h`,
      value: String(incidents),
      caption: incidents === 0 ? 'No crash or outage recorded' : 'From recorded transitions',
      tone: incidents === 0 ? 'green' : 'red',
    },
  ];
}

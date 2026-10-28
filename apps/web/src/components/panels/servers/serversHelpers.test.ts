import { describe, expect, it } from 'vitest';
import type {
  DashboardMetrics,
  ModelUsageRow,
  ProviderDescriptor,
  RuntimeEvent,
  RuntimeStatus,
  SupervisorServiceStatus,
} from '@lofiaistudio/shared';
import {
  buildServerRows,
  eventsForService,
  filterServerRows,
  formatLatency,
  incidentsInWindow,
  loadedCoverage,
  metricsFor,
  serverConflicts,
  serverDependencies,
  serverImpacts,
  serverKpis,
  serverStatus,
  serverStatusCounts,
  type ServerSources,
} from './serversHelpers';
import { DEFAULT_SERVER_FILTERS } from '@/stores/serversStore';

/**
 * The Servers panel's derivations.
 *
 * The join is the part worth testing: five reads become one row per service, and every
 * figure, filter and view derives from those rows. The two rules that carry the panel's
 * honesty are here as tests — a service with no endpoint is *not configured* rather than
 * offline, and a figure with no measurement is `—` rather than zero.
 */

function status(type: RuntimeStatus['type'], overrides: Partial<RuntimeStatus> = {}): RuntimeStatus {
  return { type, connected: true, endpoint: 'http://localhost:1', models: [], ...overrides };
}

function provider(
  id: ProviderDescriptor['id'],
  modalities: ProviderDescriptor['supportedModalities'],
): ProviderDescriptor {
  return { id, kind: 'local', name: id, supportedModalities: modalities, connected: true };
}

function process(
  service: SupervisorServiceStatus['service'],
  state: SupervisorServiceStatus['state'],
): SupervisorServiceStatus {
  return { service, label: service, kind: 'external', adapters: [], state, restarts: 0 };
}

function event(overrides: Partial<RuntimeEvent> = {}): RuntimeEvent {
  return {
    id: 'e1',
    service: 'ollama',
    type: 'started',
    // Relative to the run, not a fixed date. `incidentsInWindow` looks back 48 hours, so a
    // hard-coded timestamp silently becomes an "old event" once the suite runs more than two
    // days after it was written — which is exactly how the KPI test above started failing.
    at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    source: 'supervisor',
    ...overrides,
  };
}

function usageRow(overrides: Partial<ModelUsageRow> = {}): ModelUsageRow {
  return {
    modelId: 'llama3.2',
    runtime: 'ollama',
    modality: 'text',
    requests: 0,
    errors: 0,
    avgLatencyMs: null,
    tokens: 0,
    tokensPerSecond: null,
    ...overrides,
  };
}

/** Only the fields this panel reads; the payload has ten more sections of its own. */
function metrics(models: ModelUsageRow[], requests = 0): DashboardMetrics {
  return { range: '7d', models, totals: { requests } } as DashboardMetrics;
}

function sources(overrides: Partial<ServerSources> = {}): ServerSources {
  return {
    runtimes: [],
    providers: [],
    events: [],
    selectedProviders: {},
    ...overrides,
  };
}

describe('serverStatus', () => {
  it('prefers the process state when Studio owns the process', () => {
    const at = (state: SupervisorServiceStatus['state'], connected: boolean) =>
      serverStatus({ connected, endpoint: 'x', requiresEndpoint: true, process: process('ollama', state) });

    expect(at('starting', false)).toBe('starting');
    expect(at('crashed', true)).toBe('crashed');
    // Running but not answering is an outage, not "online" — the probe is the truth.
    expect(at('running', false)).toBe('offline');
    expect(at('running', true)).toBe('online');
  });

  it('calls an endpoint-less service "not configured" only when it needs one', () => {
    expect(serverStatus({ connected: false, endpoint: '', requiresEndpoint: true, process: undefined })).toBe(
      'unconfigured',
    );
    // A built-in has no endpoint key, so an empty endpoint is simply offline.
    expect(serverStatus({ connected: false, endpoint: '', requiresEndpoint: false, process: undefined })).toBe(
      'offline',
    );
  });
});

describe('buildServerRows', () => {
  it('joins health, capabilities, usage and the newest transition onto one service', () => {
    const rows = buildServerRows(
      sources({
        runtimes: [
          status('ollama', {
            models: [{ id: 'llama3.2', name: 'Llama 3.2', modality: 'text', status: 'loaded', runtime: 'ollama' }],
          }),
        ],
        providers: [provider('ollama', ['text'])],
        metrics: metrics([usageRow({ requests: 10, avgLatencyMs: 40 })]),
        events: [
          event({ id: 'old', at: '2026-10-01T00:00:00.000Z' }),
          event({ id: 'new', type: 'crashed', at: '2026-10-22T00:00:00.000Z' }),
        ],
      }),
    );

    const ollama = rows.find((row) => row.service === 'ollama')!;
    expect(ollama).toMatchObject({
      label: 'Ollama',
      kind: 'external',
      status: 'online',
      endpoint: 'http://localhost:1',
      loadedCount: 1,
      requests: 10,
      avgLatencyMs: 40,
      modalities: ['text'],
    });
    // Newest first, whichever order the collection came in.
    expect(ollama.lastEvent?.id).toBe('new');
    expect(ollama.capabilities).toMatchObject({ supervised: false, configurable: true, probeable: true });
  });

  it('describes the qwen3 pair as one service with two adapters', () => {
    const rows = buildServerRows(
      sources({
        runtimes: [status('qwen3-asr'), status('qwen3-tts')],
        providers: [provider('qwen3-asr', ['audio']), provider('qwen3-tts', ['audio'])],
      }),
    );

    const audio = rows.find((row) => row.service === 'qwen3-audio')!;
    expect(audio.adapters).toEqual(['qwen3-asr', 'qwen3-tts']);
    expect(audio.status).toBe('online');
    // One row, not two: this is the whole reason the panel keys on the process.
    expect(rows.filter((row) => row.service === 'qwen3-audio')).toHaveLength(1);
  });

  it('refuses to supervise a built-in, and hides supervision when it is off', () => {
    const withSupervision = buildServerRows(sources({ supervisor: { enabled: true, services: [] } }));
    expect(withSupervision.find((row) => row.service === 'llama-cpp')!.capabilities).toMatchObject({
      supervised: false,
      configurable: false,
      probeable: false,
    });
    expect(withSupervision.find((row) => row.service === 'ollama')!.capabilities.supervised).toBe(true);

    const without = buildServerRows(
      sources({ supervisor: { enabled: false, services: [process('ollama', 'running')] } }),
    );
    // The process state is still shown; nothing may be asked to start it.
    expect(without.find((row) => row.service === 'ollama')!.capabilities.supervised).toBe(false);
    expect(without.find((row) => row.service === 'ollama')!.process?.state).toBe('running');
  });
});

describe('metricsFor', () => {
  it('weights the mean latency by requests, so one idle model cannot skew it', () => {
    const result = metricsFor(
      metrics([
        usageRow({ modelId: 'a', requests: 90, avgLatencyMs: 100, errors: 1 }),
        usageRow({ modelId: 'b', requests: 10, avgLatencyMs: 1000 }),
      ]),
      ['ollama'],
    );

    expect(result.requests).toBe(100);
    expect(result.errors).toBe(1);
    // (90×100 + 10×1000) / 100 — not the unweighted 550.
    expect(result.avgLatencyMs).toBe(190);
    expect(result.measured).toBe(2);
  });

  it('answers null when nothing reported a duration', () => {
    expect(metricsFor(metrics([usageRow({ requests: 5 })]), ['ollama']).avgLatencyMs).toBeNull();
  });
});

describe('filters and counts', () => {
  // A real `/api/runtimes` answers for **every** registered adapter, built-ins included —
  // which is why the fixture gives the two in-process engines a status too.
  const rows = buildServerRows(
    sources({
      runtimes: [
        status('ollama'),
        status('comfyui', { connected: false }),
        status('llama-cpp', { endpoint: 'Built-in (node-llama-cpp)' }),
        status('transformers', { endpoint: 'Built-in (transformers.js)' }),
      ],
      supervisor: { enabled: true, services: [process('qwen3-audio', 'crashed')] },
    }),
  );

  it('counts real statuses, and keeps unconfigured out of "attention"', () => {
    expect(serverStatusCounts(rows)).toMatchObject({ all: 7, online: 3, offline: 2 });
    // comfyui (offline) and qwen3-audio (crashed); the generic service has no endpoint, so
    // it is "not configured" rather than needing attention.
    expect(serverStatusCounts(rows).attention).toBe(2);
  });

  it('filters by status, kind and search', () => {
    expect(filterServerRows(rows, { ...DEFAULT_SERVER_FILTERS, status: 'online' }).map((row) => row.service)).toEqual([
      'llama-cpp',
      'transformers',
      'ollama',
    ]);
    expect(
      filterServerRows(rows, { ...DEFAULT_SERVER_FILTERS, status: 'attention' }).map((row) => row.service),
    ).toEqual(['comfyui', 'qwen3-audio']);
    expect(
      filterServerRows(rows, { ...DEFAULT_SERVER_FILTERS, kind: 'built-in' }).every((row) => row.kind === 'built-in'),
    ).toBe(true);
    expect(filterServerRows(rows, { ...DEFAULT_SERVER_FILTERS, search: 'comf' }).map((row) => row.service)).toEqual([
      'comfyui',
    ]);
    // Search reaches the endpoint too, which is what you type when you know the port.
    expect(filterServerRows(rows, { ...DEFAULT_SERVER_FILTERS, search: 'localhost:1' })).toHaveLength(2);
  });
});

describe('conflicts', () => {
  it('flags two services on one address, and never the qwen3 pair', () => {
    const rows = buildServerRows(
      sources({
        runtimes: [
          status('ollama', { endpoint: 'http://localhost:8000/' }),
          status('comfyui', { endpoint: 'http://localhost:8000' }),
          // Two adapters, one service, one port: a legitimate share, not a conflict.
          status('qwen3-asr', { endpoint: 'http://localhost:8001' }),
          status('qwen3-tts', { endpoint: 'http://localhost:8001' }),
        ],
      }),
    );

    const conflicts = serverConflicts(rows);
    expect(conflicts).toHaveLength(1);
    // Trailing slashes and case do not hide a conflict.
    expect(conflicts[0]!.url).toBe('http://localhost:8000');
    expect(conflicts[0]!.services.map((entry) => entry.service).sort()).toEqual(['comfyui', 'ollama']);
  });

  it('has nothing to say about services with no endpoint', () => {
    const rows = buildServerRows(
      sources({ runtimes: [status('llama-cpp', { endpoint: '' }), status('transformers', { endpoint: '' })] }),
    );
    expect(serverConflicts(rows)).toEqual([]);
  });
});

describe('dependencies and impact', () => {
  const rows = buildServerRows(
    sources({
      runtimes: [status('ollama'), status('comfyui', { connected: false })],
    }),
  );

  it('resolves the selected provider to its service', () => {
    const dependencies = serverDependencies(rows, { text: 'ollama', image: 'comfyui', video: 'openai' });

    expect(dependencies.find((entry) => entry.modality === 'text')).toMatchObject({ service: 'ollama', broken: false });
    expect(dependencies.find((entry) => entry.modality === 'image')).toMatchObject({
      service: 'comfyui',
      broken: true,
    });
    // A cloud provider has no local service to be broken.
    expect(dependencies.find((entry) => entry.modality === 'video')).toMatchObject({
      provider: 'openai',
      broken: false,
    });
    expect(dependencies.find((entry) => entry.modality === 'video')?.service).toBeUndefined();
    expect(dependencies.find((entry) => entry.modality === 'audio')).toMatchObject({ provider: null, broken: false });
  });

  it('lists what an offline service takes down, and stays quiet about unconfigured ones', () => {
    const dependencies = serverDependencies(rows, { image: 'comfyui' });
    const impacts = serverImpacts(rows, dependencies);

    expect(impacts.find((impact) => impact.service === 'comfyui')!.modalities).toEqual(['image']);
    // Every other service is either online or has never been pointed anywhere.
    expect(impacts.every((impact) => impact.status !== 'unconfigured')).toBe(true);
  });
});

describe('figures', () => {
  it('counts incidents in the window and ignores the rest', () => {
    const now = Date.parse('2026-10-23T12:00:00.000Z');
    const events = [
      event({ id: 'a', type: 'crashed', at: '2026-10-23T11:00:00.000Z' }),
      event({ id: 'b', type: 'offline', at: '2026-10-23T00:00:00.000Z' }),
      // Outside the 48 h window.
      event({ id: 'c', type: 'crashed', at: '2026-10-20T00:00:00.000Z' }),
      // A normal transition is not an incident.
      event({ id: 'd', type: 'started', at: '2026-10-23T11:30:00.000Z' }),
    ];

    expect(incidentsInWindow(events, now).map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('filters one service, and formats a latency honestly', () => {
    const events = [event({ id: 'a', service: 'ollama' }), event({ id: 'b', service: 'comfyui' })];
    expect(eventsForService(events, 'comfyui').map((entry) => entry.id)).toEqual(['b']);

    expect(formatLatency(null)).toBe('—');
    expect(formatLatency(undefined)).toBe('—');
    expect(formatLatency(41.4)).toBe('41 ms');
    expect(formatLatency(1500)).toBe('1.50 s');
  });

  it('describes model coverage rather than asserting a total', () => {
    const rows = buildServerRows(
      sources({
        runtimes: [
          status('ollama', {
            models: [
              { id: 'a', name: 'A', modality: 'text', status: 'loaded', runtime: 'ollama' },
              { id: 'b', name: 'B', modality: 'text', status: 'unloaded', runtime: 'ollama' },
            ],
          }),
        ],
      }),
    );

    expect(loadedCoverage(rows)).toBe('1 of 2 loaded · reported by 1 of 7 services');
  });
});

describe('serverKpis', () => {
  it('carries a coverage caption on every figure, and never invents a zero', () => {
    const empty = sources({ runtimes: [status('ollama')] });
    const kpis = serverKpis(buildServerRows(empty), empty);

    expect(kpis.map((kpi) => kpi.id)).toEqual(['online', 'models', 'requests', 'latency', 'memory', 'incidents']);
    expect(kpis[0]).toMatchObject({ value: `1 / ${buildServerRows(empty).length}`, tone: 'amber' });
    // No model list anywhere → a dash with the reason, not "0 of 0".
    expect(kpis[1]).toMatchObject({ value: '—', caption: 'No service reported a model list' });
    // No metrics payload → a dash, not a confident 0.
    expect(kpis[2]!.value).toBe('—');
    expect(kpis[3]!.value).toBe('—');
    expect(kpis[4]!.value).toBe('—');
    expect(kpis[5]).toMatchObject({ value: '0', tone: 'green' });
  });

  it('reports measured values when the sources have them', () => {
    const filled = sources({
      runtimes: [status('ollama')],
      metrics: metrics([usageRow({ requests: 40, avgLatencyMs: 250 })], 40),
      resources: {
        cpu: { cores: 8, usagePercent: 12 },
        memory: { totalBytes: 32 * 1024 ** 3, usedBytes: 8 * 1024 ** 3, freeBytes: 24 * 1024 ** 3 },
      } as SystemResources,
      events: [event({ type: 'crashed' })],
    });
    const kpis = serverKpis(buildServerRows(filled), filled);

    expect(kpis[0]).toMatchObject({ tone: 'amber' });
    expect(kpis[2]).toMatchObject({ value: '40', caption: 'Measured over 7d' });
    expect(kpis[3]).toMatchObject({ value: '250 ms', caption: 'From 1 of 1 models' });
    expect(kpis[4]!.value).toContain('/');
    expect(kpis[5]).toMatchObject({ value: '1', tone: 'red' });
  });
});

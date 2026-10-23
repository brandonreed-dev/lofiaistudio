import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import { RUNTIME_DISCOVERY_CANDIDATES, type SupervisorSnapshot } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';
import { SupervisorError, type ProcessSupervisor } from '../../services/runtimes/processSupervisor.js';

/**
 * The runtimes routes.
 *
 * Two halves: the status/connect surface every panel reads, and the supervision surface
 * the Servers panel drives. The supervisor and the probe are injected, so nothing here
 * launches a process or touches the network — and the *mapping* from a refusal to an HTTP
 * status is pinned, because a `no-command` answered as a 500 would look like a server bug
 * rather than something the user can fix in Configure.
 */
let app: Express;
let root: string;

const status = (type: string, connected: boolean) => ({
  type,
  connected,
  endpoint: `http://localhost/${type}`,
  models: [],
});

const adapterRegistry = {
  getStatuses: vi.fn(async () => [status('ollama', true)]),
  connectAll: vi.fn(async () => [status('ollama', true), status('comfyui', false)]),
  getAll: () => [],
};

const snapshot: SupervisorSnapshot = { enabled: true, services: [] };

const supervisor = {
  available: () => true,
  snapshot: vi.fn(() => snapshot),
  status: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
  restart: vi.fn(),
  logs: vi.fn((service: string, since = 0) => ({ service, lines: [], nextSince: since })),
  settled: vi.fn(),
  startAutoStart: vi.fn(),
  stopAll: vi.fn(),
} satisfies ProcessSupervisor;

const probe = vi.fn(async () => ({ reachable: true, status: 200, latencyMs: 7 }));

beforeAll(async () => {
  // The route resolves the stored endpoints before every status read, so the settings
  // repository has to be backed by an isolated store — the same setup `settings.test.ts`
  // uses. A throwaway config dir must be set before the db module is imported.
  root = mkdtempSync(join(tmpdir(), 'lofi-runtimes-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;

  const { initializeDatabase } = await import('../../db/index.js');
  initializeDatabase();
  const { createRuntimesRouter } = await import('./runtimes.js');

  app = express();
  app.use(express.json());
  app.use('/api/runtimes', createRuntimesRouter({ adapterRegistry, supervisor, probe }));
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

describe('GET /api/runtimes', () => {
  it('reports every adapter status', async () => {
    const res = await apiRequest(app).get('/api/runtimes').expect(200);

    expect(res.body.data).toEqual([status('ollama', true)]);
    expect(adapterRegistry.getStatuses).toHaveBeenCalled();
  });
});

describe('POST /api/runtimes/connect', () => {
  it('re-probes and answers with the refreshed list', async () => {
    const res = await apiRequest(app).post('/api/runtimes/connect').expect(200);

    expect(res.body.data).toHaveLength(2);
    expect(adapterRegistry.connectAll).toHaveBeenCalled();
  });
});

describe('GET /api/runtimes/supervisor', () => {
  it('answers with the supervisor snapshot, flag included', async () => {
    const res = await apiRequest(app).get('/api/runtimes/supervisor').expect(200);

    expect(res.body.data).toEqual(snapshot);
  });
});

describe('POST /api/runtimes/probe', () => {
  it('refuses a missing or non-http url', async () => {
    await apiRequest(app).post('/api/runtimes/probe').send({}).expect(400);
    const bad = await apiRequest(app).post('/api/runtimes/probe').send({ url: 'localhost:11434' }).expect(400);
    expect(bad.body.error).toMatch(/must start with http/);
    expect(probe).not.toHaveBeenCalled();
  });

  it('answers with the probe result', async () => {
    const res = await apiRequest(app)
      .post('/api/runtimes/probe')
      .send({ url: '  http://localhost:11434  ' })
      .expect(200);

    expect(probe).toHaveBeenCalledWith('http://localhost:11434');
    expect(res.body.data).toMatchObject({ reachable: true, status: 200 });
  });
});

describe('POST /api/runtimes/:service/{start,stop,restart}', () => {
  it('answers with the resulting status', async () => {
    supervisor.start.mockReturnValue({ service: 'ollama', state: 'starting' } as never);

    const res = await apiRequest(app).post('/api/runtimes/ollama/start').expect(200);

    expect(supervisor.start).toHaveBeenCalledWith('ollama');
    expect(res.body.data.state).toBe('starting');
  });

  it('maps a refusal to a status the caller can act on', async () => {
    const cases: [SupervisorError['code'], number][] = [
      ['unknown-service', 404],
      ['built-in', 400],
      ['no-command', 400],
      ['already-running', 409],
      ['not-running', 409],
      ['unavailable', 503],
    ];

    for (const [code, expected] of cases) {
      supervisor.stop.mockImplementation(() => {
        throw new SupervisorError(code, `refused: ${code}`);
      });

      const res = await apiRequest(app).post('/api/runtimes/ollama/stop').expect(expected);
      expect(res.body.error).toBe(`refused: ${code}`);
    }
  });

  it('reports an unexpected failure as a 500', async () => {
    supervisor.restart.mockImplementation(() => {
      throw new Error('boom');
    });

    await apiRequest(app).post('/api/runtimes/ollama/restart').expect(500);
  });
});

describe('POST /api/runtimes/discover', () => {
  afterEach(() => {
    // Restore the default the other suites rely on.
    probe.mockImplementation(async () => ({ reachable: true, status: 200, latencyMs: 7 }));
  });

  it('probes every candidate and says which one is already configured', async () => {
    probe.mockImplementation(async (url: string) =>
      url.includes(':1234')
        ? { reachable: true, status: 200, latencyMs: 5 }
        : { reachable: false, latencyMs: 1, error: 'ECONNREFUSED' },
    );

    const res = await apiRequest(app).post('/api/runtimes/discover').expect(200);
    const rows = res.body.data as Array<{
      port: number;
      url: string;
      reachable: boolean;
      configured: boolean;
      service: string;
    }>;

    expect(rows).toHaveLength(RUNTIME_DISCOVERY_CANDIDATES.length);

    const lmStudio = rows.find((row) => row.port === 1234)!;
    expect(lmStudio).toMatchObject({ url: 'http://localhost:1234', reachable: true, service: 'openai-compatible' });
    // Nothing points at LM Studio yet, so the panel should offer to use it.
    expect(lmStudio.configured).toBe(false);
    // ComfyUI is seeded to its default, so the panel must not offer to "add" it again.
    expect(rows.find((row) => row.port === 8188)?.configured).toBe(true);
  });

  it('probes the path each candidate actually needs, not just its root', async () => {
    await apiRequest(app).post('/api/runtimes/discover').expect(200);

    // Ollama and ComfyUI answer at their root; Qwen3 Audio has /health and Unsloth (like
    // every OpenAI-compatible server) answers on /v1/models.
    expect(probe).toHaveBeenCalledWith('http://localhost:11434');
    expect(probe).toHaveBeenCalledWith('http://localhost:8188');
    expect(probe).toHaveBeenCalledWith('http://localhost:8001/health');
    expect(probe).toHaveBeenCalledWith('http://localhost:8888/v1/models');
    expect(probe).toHaveBeenCalledWith('http://localhost:1234/v1/models');
  });

  it('reports an unreachable candidate with the reason, rather than dropping it', async () => {
    probe.mockImplementation(async () => ({ reachable: false, latencyMs: 1, error: 'ECONNREFUSED' }));

    const res = await apiRequest(app).post('/api/runtimes/discover').expect(200);

    expect(res.body.data).toHaveLength(RUNTIME_DISCOVERY_CANDIDATES.length);
    expect(res.body.data[0]).toMatchObject({ reachable: false, error: 'ECONNREFUSED' });
  });
});

describe('GET /api/runtimes/events', () => {
  it('answers the recorded transitions, newest first', async () => {
    const { runtimeEventRepository } = await import('../../services/repositories/index.js');
    runtimeEventRepository.replace([
      { id: 'e1', service: 'ollama', type: 'started', at: '2026-10-01T00:00:00.000Z', source: 'supervisor' },
      { id: 'e2', service: 'comfyui', type: 'crashed', at: '2026-10-02T00:00:00.000Z', source: 'supervisor' },
    ]);

    const res = await apiRequest(app).get('/api/runtimes/events').expect(200);

    expect(res.body.data.map((event: { id: string }) => event.id)).toEqual(['e2', 'e1']);
  });

  it('filters by service and honours a limit', async () => {
    const { runtimeEventRepository } = await import('../../services/repositories/index.js');
    runtimeEventRepository.replace([
      { id: 'e1', service: 'ollama', type: 'started', at: '2026-10-01T00:00:00.000Z', source: 'supervisor' },
      { id: 'e2', service: 'ollama', type: 'stopped', at: '2026-10-02T00:00:00.000Z', source: 'supervisor' },
      { id: 'e3', service: 'comfyui', type: 'started', at: '2026-10-03T00:00:00.000Z', source: 'supervisor' },
    ]);

    const filtered = await apiRequest(app).get('/api/runtimes/events?service=ollama').expect(200);
    expect(filtered.body.data.map((event: { id: string }) => event.id)).toEqual(['e2', 'e1']);

    const limited = await apiRequest(app).get('/api/runtimes/events?limit=1').expect(200);
    expect(limited.body.data).toHaveLength(1);
  });
});

describe('GET /api/runtimes/:service/logs', () => {
  it('passes the cursor through', async () => {
    const res = await apiRequest(app).get('/api/runtimes/ollama/logs?since=42').expect(200);

    expect(supervisor.logs).toHaveBeenCalledWith('ollama', 42);
    expect(res.body.data).toMatchObject({ service: 'ollama', nextSince: 42 });
  });

  it('treats a missing or nonsense cursor as the start of the buffer', async () => {
    await apiRequest(app).get('/api/runtimes/ollama/logs').expect(200);
    expect(supervisor.logs).toHaveBeenLastCalledWith('ollama', 0);

    await apiRequest(app).get('/api/runtimes/ollama/logs?since=nope').expect(200);
    expect(supervisor.logs).toHaveBeenLastCalledWith('ollama', 0);
  });

  it('answers 404 for a service it does not know', async () => {
    supervisor.logs.mockImplementationOnce(() => {
      throw new SupervisorError('unknown-service', 'Unknown runtime service: a1111');
    });

    await apiRequest(app).get('/api/runtimes/a1111/logs').expect(404);
  });
});

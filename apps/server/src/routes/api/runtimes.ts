import { Router } from 'express';
import type { RuntimeDiscoveryRow } from '@lofiaistudio/shared';
import { defined, RUNTIME_DISCOVERY_CANDIDATES } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import {
  applyRuntimeEndpoints,
  currentRuntimeEndpoints,
  endpointForService,
  listRuntimeEvents,
  probeEndpoint,
  runtimeSupervisor,
  SupervisorError,
  type ProcessSupervisor,
  type ProbeEndpoint,
} from '../../services/runtimes/index.js';
import { createApiRouteHelpers } from './context.js';

/**
 * Runtime connection & status routes.
 *
 * Extracted from the legacy `registerApiRoutes` monolith. Mounted at
 * `/runtimes` so the public paths are `GET /api/runtimes` and
 * `POST /api/runtimes/connect`, plus the process-supervision surface:
 *
 * | Route | Purpose |
 * | --- | --- |
 * | `GET /api/runtimes/supervisor` | `SupervisorSnapshot` — process state per **service** |
 * | `POST /api/runtimes/probe` | Is anything listening on this URL? |
 * | `POST /api/runtimes/:service/{start,stop,restart}` | Launch/stop a service Studio owns |
 * | `GET /api/runtimes/:service/logs?since=` | The service's captured output, as a tail |
 *
 * `process` is deliberately **not** folded into `RuntimeStatus`: five panels read that
 * payload, and "connected" (a health probe) is a different question from "state" (a
 * process this server may or may not own).
 *
 * The supervisor and the probe are injectable so a test drives them without launching
 * anything; in production both default to the process-wide singletons.
 */

export interface RuntimesRouterDeps {
  adapterRegistry: AdapterRegistry;
  supervisor?: ProcessSupervisor;
  probe?: ProbeEndpoint;
}

/** Supervisor refusals → HTTP. A refusal is not a 500: every one of these is answerable. */
function statusForSupervisorError(error: SupervisorError): number {
  switch (error.code) {
    case 'unknown-service':
      return 404;
    case 'already-running':
    case 'not-running':
      return 409;
    case 'unavailable':
      return 503;
    default:
      return 400;
  }
}

/** A stored endpoint without its trailing slashes, so `http://host:1/` matches `http://host:1`. */
function trimSlashes(url: string | undefined): string {
  return (url ?? '').trim().replace(/\/+$/, '');
}

export function createRuntimesRouter(deps: RuntimesRouterDeps): Router {
  const router = Router();
  const { respond, fail } = createApiRouteHelpers(router);
  const { adapterRegistry } = deps;
  const supervisor = deps.supervisor ?? runtimeSupervisor;
  const probe = deps.probe ?? probeEndpoint;

  /**
   * Point the adapters at the endpoints currently in force.
   *
   * Called before every status read and every reconnect, so a runtime endpoint edited in
   * Settings is used immediately rather than after a restart. Idempotent and cheap.
   */
  const syncEndpoints = (): void => {
    try {
      applyRuntimeEndpoints(adapterRegistry, currentRuntimeEndpoints());
    } catch {
      // A registry that cannot be re-pointed is not a reason to fail the read.
    }
  };

  // GET /api/runtimes — list the status of every registered runtime adapter.
  router.get('/', async (_req, res) => {
    try {
      syncEndpoints();
      const statuses = await adapterRegistry.getStatuses();
      respond(res, statuses);
    } catch (error) {
      fail(res, error);
    }
  });

  // POST /api/runtimes/connect — connect to all registered runtimes.
  router.post('/connect', async (_req, res) => {
    try {
      syncEndpoints();
      const statuses = await adapterRegistry.connectAll();
      respond(res, statuses);
    } catch (error) {
      fail(res, error);
    }
  });

  // GET /api/runtimes/supervisor — process state per service, and whether it is even on.
  router.get('/supervisor', (_req, res) => {
    respond(res, supervisor.snapshot());
  });

  /**
   * POST /api/runtimes/probe — ask a URL whether anything is listening.
   *
   * Server-side rather than from the browser for two reasons: a `fetch` from the web app
   * to `localhost:11434` is a cross-origin request that only works where the runtime
   * happens to send CORS headers, and `lib/api` would attach this app's session and
   * launch tokens to a third-party origin. The URL is user-supplied and this server
   * binds to loopback, so there is no allowlist to enforce here — the caller is the
   * operator, and a probe is a GET with no body.
   */
  router.post('/probe', async (req, res) => {
    const body = (req.body ?? {}) as { url?: unknown };
    const url = typeof body.url === 'string' ? body.url.trim() : '';
    if (!url) return fail(res, 'url is required', 400);
    if (!/^https?:\/\//i.test(url)) return fail(res, 'url must start with http:// or https://', 400);
    respond(res, await probe(url));
  });

  /**
   * POST /api/runtimes/discover — ask the known local addresses whether they answer.
   *
   * A fixed candidate table probed **in parallel**, server-side, rather than a port scan:
   * this app talks to model servers it knows how to speak to, and 65,535 probes would be
   * both slow and a port-scanning tool. `configured` compares against the service's
   * *resolved* endpoint, so the panel offers "use this one" only where it changes something.
   */
  router.post('/discover', async (_req, res) => {
    const endpoints = currentRuntimeEndpoints();
    const rows = await Promise.all(
      RUNTIME_DISCOVERY_CANDIDATES.map(async (candidate): Promise<RuntimeDiscoveryRow> => {
        const url = `http://localhost:${candidate.port}`;
        const result = await probe(`${url}${candidate.probePath}`);
        const configured = endpointForService(endpoints, candidate.service);
        return {
          port: candidate.port,
          label: candidate.label,
          service: candidate.service,
          url,
          reachable: result.reachable,
          latencyMs: result.latencyMs,
          configured: trimSlashes(configured) === url,
          commandHint: candidate.commandHint,
          ...defined('status', result.status),
          ...defined('error', result.error),
        };
      }),
    );
    respond(res, rows);
  });

  // GET /api/runtimes/events — the recorded lifecycle transitions, newest first.
  //
  // Written only by the server (the supervisor's transitions and the watchdog's
  // connectivity changes), never by a client — the same rule the agent-run log follows.
  router.get('/events', (req, res) => {
    const service = typeof req.query.service === 'string' ? req.query.service : undefined;
    const limit = Number(req.query.limit);
    respond(res, listRuntimeEvents({ ...(service ? { service } : {}), ...(limit > 0 ? { limit } : {}) }));
  });

  // GET /api/runtimes/:service/logs — the captured output, as a cursor-based tail.
  router.get('/:service/logs', (req, res) => {
    const since = Number(req.query.since);
    try {
      respond(res, supervisor.logs(req.params.service as never, Number.isFinite(since) && since > 0 ? since : 0));
    } catch (error) {
      if (error instanceof SupervisorError) return fail(res, error.message, statusForSupervisorError(error));
      fail(res, error);
    }
  });

  // POST /api/runtimes/:service/{start,stop,restart} — the actions Studio can honestly offer.
  for (const action of ['start', 'stop', 'restart'] as const) {
    router.post(`/:service/${action}`, (req, res) => {
      try {
        respond(res, supervisor[action](req.params.service as never));
      } catch (error) {
        if (error instanceof SupervisorError) return fail(res, error.message, statusForSupervisorError(error));
        fail(res, error);
      }
    });
  }

  return router;
}

import { Router } from 'express';
import type { McpServerConfig } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';
import {
  callTool,
  connectServer,
  disconnectServer,
  listTools,
  serverInfo,
  serverInfos,
} from '../../services/mcp/mcpHost.js';

/** Refuse a server row the host could not spawn. */
function validateMcp(body: Record<string, unknown>, existing?: McpServerConfig): string | undefined {
  if (!existing && typeof body.command !== 'string') return 'command is required to create an MCP server';
  if ('command' in body && (typeof body.command !== 'string' || !body.command.trim())) {
    return 'command must be a non-empty string';
  }
  if ('args' in body && (!Array.isArray(body.args) || body.args.some((arg) => typeof arg !== 'string'))) {
    return 'args must be an array of strings';
  }
  if ('cwd' in body && typeof body.cwd !== 'string') {
    return 'cwd must be a string';
  }
  if ('enabled' in body && typeof body.enabled !== 'boolean') {
    return 'enabled must be a boolean';
  }
  return undefined;
}

/**
 * MCP server routes: CRUD over the `mcpServers` collection, plus connect/disconnect and tool
 * listing/calling. Mounted at `/api/mcp/servers`.
 */
export function createMcpRouter(): Router {
  const router = Router();
  const { respond, fail, createCrudRoutes } = createApiRouteHelpers(router);

  /**
   * The live state of every configured server.
   *
   * Registered before the generic CRUD routes, because `/:id` would otherwise capture `status`. A
   * configured server with no session is `off`; `lastError` is present only while a failed session is
   * still held. The editor uses this to say *ready*, *off* or *why* rather than guessing from config.
   */
  router.get('/status', (_req, res) => respond(res, serverInfos()));

  createCrudRoutes<McpServerConfig>('/', 'mcpServers', validateMcp);

  router.post('/:id/connect', async (req, res) => {
    try {
      respond(res, await connectServer(req.params.id));
    } catch (error) {
      fail(res, error);
    }
  });

  router.post('/:id/disconnect', (_req, res) => {
    disconnectServer(_req.params.id);
    respond(res, serverInfo(_req.params.id) ?? true);
  });

  router.get('/:id/tools', async (req, res) => {
    try {
      respond(res, { tools: await listTools(req.params.id) });
    } catch (error) {
      fail(res, error);
    }
  });

  router.post('/:id/tools/:tool', async (req, res) => {
    try {
      const args =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};
      respond(res, await callTool(req.params.id, req.params.tool, args));
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}

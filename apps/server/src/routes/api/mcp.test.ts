import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * The MCP control surface.
 *
 * The status read is the one route with an ordering hazard: it must be registered before the generic
 * CRUD `/:id` route, or `status` is read as a server id and answered 404. That is what this pins.
 */
let createMcpRouter: typeof import('./mcp.js').createMcpRouter;
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-mcp-routes-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createMcpRouter } = await import('./mcp.js'));
  repos = await import('../../services/repositories/index.js');

  app = express();
  app.use(express.json());
  app.use('/api/mcp/servers', createMcpRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

describe('MCP server routes', () => {
  it('lists configured servers from /status instead of treating it as an id', async () => {
    repos.mcpServerRepository.add({
      id: 'unity',
      name: 'Unity MCP',
      command: 'uvx.exe',
      args: ['--from', 'mcpforunityserver==9.4.6', 'mcp-for-unity'],
      enabled: true,
      createdAt: '',
      updatedAt: '',
    });

    const res = await apiRequest(app).get('/api/mcp/servers/status').expect(200);

    expect(res.body.data).toEqual([{ id: 'unity', name: 'Unity MCP', status: 'off', toolCount: 0 }]);
  });
});

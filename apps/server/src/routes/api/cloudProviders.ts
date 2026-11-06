import { Router } from 'express';
import type { Request, Response } from 'express';
import type { CloudProviderConfig, Modality } from '@lofiaistudio/shared';
import { defined, type Patch } from '@lofiaistudio/shared';
import { listCloudModels } from '../../services/cloudModelCatalog.js';
import { getCloudAdapterRegistry, refreshCloudAdapterRegistry } from '../../services/cloudProviderRegistry.js';
import { decrypt, encrypt } from '../../services/cloudKeys.js';
import { cloudProviderRepository } from '../../services/repositories/index.js';
import { fail, respond } from './context.js';

/**
 * What a read says about a stored key.
 *
 * **Never a fragment of the ciphertext.** These rows hold `enc:v1:<iv>.<tag>.<ct>`, so
 * slicing the stored value produced the same `enc:v1:...xxxx` for every provider: it told a
 * user nothing, it disclosed twelve characters of ciphertext, and a client that echoed it
 * back would have had the *mask* encrypted over the real key on the next save (S-7 in
 * `docs/refactor/16-security-audit.md`). The shape is now a constant plus a boolean, which is
 * what the panel actually needed to know.
 */
export const MASKED_KEY = '••••••••';

/** True when a client sent back a mask rather than a key. */
function looksMasked(value: string): boolean {
  return value.includes('•') || (value.includes('...') && value.length <= 16);
}

/** A provider row as a client may see it: the key replaced by a constant mask. */
function toProviderView(provider: CloudProviderConfig) {
  const { apiKey, ...rest } = provider as CloudProviderConfig & { apiKey?: string };
  return { ...rest, hasKey: Boolean(apiKey), ...defined('apiKey', apiKey ? MASKED_KEY : undefined) };
}

export function createCloudProvidersRouter(): Router {
  const router = Router();

  // GET /api/cloud-providers - List all configured cloud providers (without exposing API keys)
  router.get('/', (_req: Request, res: Response) => {
    respond(res, cloudProviderRepository.list().map(toProviderView));
  });

  // GET /api/cloud-providers/:id - Get a specific provider config
  router.get('/:id', (req: Request, res: Response) => {
    const providers = cloudProviderRepository.list();
    const provider = providers.find((p) => p.id === req.params.id);
    if (!provider) {
      return fail(res, 'Provider not found', 404);
    }
    respond(res, toProviderView(provider));
  });

  // PUT /api/cloud-providers/:id - Save/update a provider config (with API key)
  router.put('/:id', (req: Request, res: Response) => {
    const id = req.params.id!;
    const { apiKey, baseUrl, enabled } = req.body as {
      apiKey?: string;
      baseUrl?: string;
      enabled?: boolean;
    };

    // A switch that accepts `"false"` would store a truthy value and leave the provider on —
    // the same class of bug the agent and settings validators refuse.
    if (enabled !== undefined && typeof enabled !== 'boolean') {
      return fail(res, 'enabled must be a boolean', 400);
    }

    // A blank field means "unchanged"; a field carrying the mask back is the same request
    // made by accident, and encrypting it would destroy the stored key. Both are ignored —
    // the rule the channel and social editors already keep.
    const keyToStore = typeof apiKey === 'string' && apiKey.trim() && !looksMasked(apiKey) ? apiKey.trim() : undefined;
    if (apiKey !== undefined && typeof apiKey !== 'string') {
      return fail(res, 'apiKey must be a string', 400);
    }

    const providers = cloudProviderRepository.list();
    const existing = providers.find((p) => p.id === id);

    if (existing) {
      const update: Patch<CloudProviderConfig> = { id: id as CloudProviderConfig['id'] };
      if (keyToStore) update.apiKey = encrypt(keyToStore);
      if (baseUrl !== undefined) update.baseUrl = baseUrl;
      if (enabled !== undefined) update.enabled = enabled;
      cloudProviderRepository.update(id, update);
    } else {
      // Create new provider entry
      const newProvider: CloudProviderConfig = {
        id: id as CloudProviderConfig['id'],
        name: req.body.name || id,
        ...defined('apiKey', keyToStore ? encrypt(keyToStore) : undefined),
        ...defined('baseUrl', baseUrl),
        ...defined('enabled', enabled),
        supportedModalities: req.body.supportedModalities || [],
      };
      cloudProviderRepository.add(newProvider);
    }

    respond(res, { id });

    // Keys changed → rebuild the shared adapter registry in place so the new
    // key is usable immediately (chat, workflows, and text routes) without a
    // server restart.
    refreshCloudAdapterRegistry();
  });

  // GET /api/cloud-providers/:id/models - Live model catalog for a provider
  // (cached briefly; falls back to a curated list when the provider is down).
  router.get('/:id/models', async (req: Request, res: Response) => {
    try {
      const modality = (typeof req.query.modality === 'string' ? req.query.modality : 'text') as Modality;
      const providerId = req.params.id as CloudProviderConfig['id'];
      const result = await listCloudModels(getCloudAdapterRegistry(), providerId, modality);
      respond(res, {
        provider: providerId,
        modality,
        models: result.models,
        degraded: result.degraded,
      });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Failed to list cloud models', 400);
    }
  });

  // DELETE /api/cloud-providers/:id - Remove a provider config
  router.delete('/:id', (req: Request, res: Response) => {
    cloudProviderRepository.remove(req.params.id!);
    refreshCloudAdapterRegistry();
    respond(res, { id: req.params.id });
  });

  // POST /api/cloud-providers/:id/validate - Test a provider connection
  router.post('/:id/validate', async (req: Request, res: Response) => {
    try {
      const providers = cloudProviderRepository.list();
      const provider = providers.find((p) => p.id === req.params.id);
      if (!provider || !provider.apiKey) {
        return fail(res, 'Provider not configured', 404);
      }

      const adapter = getCloudAdapterRegistry().get(provider.id);

      if (!adapter) {
        return fail(res, `No adapter for provider: ${provider.id}`, 400);
      }

      const valid = await adapter.validateConnection();
      respond(res, { valid });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Validation failed');
    }
  });

  return router;
}

// Re-export for modules that previously imported the credential helpers here.
export { decrypt, encrypt };

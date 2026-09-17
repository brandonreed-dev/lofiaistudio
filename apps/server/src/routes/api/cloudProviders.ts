import { Router } from 'express';
import type { Request, Response } from 'express';
import { dbOperations } from '../../db/index.js';
import type { CloudProviderConfig, ApiResponse, CloudModelCatalogResponse, Modality } from '@lofiaistudio/shared';
import { listCloudModels } from '../../services/cloudModelCatalog.js';
import {
  getCloudAdapterRegistry,
  refreshCloudAdapterRegistry,
} from '../../services/cloudProviderRegistry.js';
import { decrypt, encrypt } from '../../services/cloudKeys.js';

export function createCloudProvidersRouter(): Router {
  const router = Router();

  // GET /api/cloud-providers - List all configured cloud providers (without exposing full API keys)
  router.get('/', (_req: Request, res: Response) => {
    const providers = dbOperations.getCollection<CloudProviderConfig>('cloudProviders');
    // Mask API keys for security
    const masked = providers.map((p) => ({
      ...p,
      apiKey: p.apiKey ? `${p.apiKey.slice(0, 8)}...${p.apiKey.slice(-4)}` : undefined,
    }));
    const response: ApiResponse<CloudProviderConfig[]> = { success: true, data: masked };
    res.json(response);
  });

  // GET /api/cloud-providers/:id - Get a specific provider config
  router.get('/:id', (req: Request, res: Response) => {
    const providers = dbOperations.getCollection<CloudProviderConfig>('cloudProviders');
    const provider = providers.find((p) => p.id === req.params.id);
    if (!provider) {
      const response: ApiResponse<null> = { success: false, error: 'Provider not found' };
      return res.status(404).json(response);
    }
    const response: ApiResponse<CloudProviderConfig> = {
      success: true,
      data: {
        ...provider,
        apiKey: provider.apiKey ? `${provider.apiKey.slice(0, 8)}...${provider.apiKey.slice(-4)}` : undefined,
      },
    };
    res.json(response);
  });

  // PUT /api/cloud-providers/:id - Save/update a provider config (with API key)
  router.put('/:id', (req: Request, res: Response) => {
    const { id } = req.params;
    const { apiKey, baseUrl } = req.body as { apiKey?: string; baseUrl?: string };

    const providers = dbOperations.getCollection<CloudProviderConfig>('cloudProviders');
    const existing = providers.find((p) => p.id === id);

    if (existing) {
      const update: Partial<CloudProviderConfig> = { id: id as CloudProviderConfig['id'] };
      if (apiKey) update.apiKey = encrypt(apiKey);
      if (baseUrl !== undefined) update.baseUrl = baseUrl;
      dbOperations.updateInCollection('cloudProviders', id, update);
    } else {
      // Create new provider entry
      const newProvider: CloudProviderConfig = {
        id: id as CloudProviderConfig['id'],
        name: req.body.name || id,
        apiKey: apiKey ? encrypt(apiKey) : undefined,
        baseUrl,
        supportedModalities: req.body.supportedModalities || [],
      };
      dbOperations.addToCollection('cloudProviders', newProvider);
    }

    const response: ApiResponse<{ id: string }> = { success: true, data: { id } };
    res.json(response);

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
      const response: ApiResponse<CloudModelCatalogResponse> = {
        success: true,
        data: {
          provider: providerId,
          modality,
          models: result.models,
          degraded: result.degraded,
        },
      };
      res.json(response);
    } catch (error) {
      const response: ApiResponse<null> = {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to list cloud models',
      };
      res.status(400).json(response);
    }
  });

  // DELETE /api/cloud-providers/:id - Remove a provider config
  router.delete('/:id', (req: Request, res: Response) => {
    dbOperations.deleteFromCollection('cloudProviders', req.params.id);
    refreshCloudAdapterRegistry();
    const response: ApiResponse<{ id: string }> = { success: true, data: { id: req.params.id } };
    res.json(response);
  });

  // POST /api/cloud-providers/:id/validate - Test a provider connection
  router.post('/:id/validate', async (req: Request, res: Response) => {
    try {
      const providers = dbOperations.getCollection<CloudProviderConfig>('cloudProviders');
      const provider = providers.find((p) => p.id === req.params.id);
      if (!provider || !provider.apiKey) {
        const response: ApiResponse<null> = { success: false, error: 'Provider not configured' };
        return res.status(404).json(response);
      }

      const adapter = getCloudAdapterRegistry().get(provider.id);

      if (!adapter) {
        const response: ApiResponse<null> = { success: false, error: `No adapter for provider: ${provider.id}` };
        return res.status(400).json(response);
      }

      const valid = await adapter.validateConnection();
      const response: ApiResponse<{ valid: boolean }> = { success: true, data: { valid } };
      res.json(response);
    } catch (error) {
      const response: ApiResponse<null> = {
        success: false,
        error: error instanceof Error ? error.message : 'Validation failed',
      };
      res.status(500).json(response);
    }
  });

  return router;
}

// Re-export for modules that previously imported the credential helpers here.
export { decrypt, encrypt };
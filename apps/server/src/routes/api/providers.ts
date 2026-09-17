import { Router } from 'express';
import type { Request, Response } from 'express';
import type { Modality, ProviderDescriptor } from '@lofiaistudio/shared';
import { CLOUD_PROVIDERS, RUNTIME_LABELS } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import type { CloudAdapterRegistry } from '../../adapters/cloud/index.js';
import { dbOperations } from '../../db/index.js';
import { createApiRouteHelpers } from './context.js';

/**
 * Provider directory routes.
 *
 * Mounted at `/providers`, so the public path is `GET /api/providers`.
 * Local runtime adapters and cloud providers are reported through one shape so
 * the UI can offer a single "Provider" selector before the model selector.
 */

export interface ProvidersRouterDeps {
  adapterRegistry: AdapterRegistry;
  cloudAdapterRegistry: CloudAdapterRegistry;
}

export function createProvidersRouter(deps: ProvidersRouterDeps): Router {
  const router = Router();
  const { respond, fail } = createApiRouteHelpers(router);
  const { adapterRegistry, cloudAdapterRegistry } = deps;

  // GET /api/providers?modality=text — every provider, local and cloud.
  router.get('/', async (req: Request, res: Response) => {
    try {
      const modality = typeof req.query.modality === 'string' && req.query.modality
        ? (req.query.modality as Modality)
        : undefined;

      const providers: ProviderDescriptor[] = [];

      // ── Local runtime adapters ────────────────────────────────────────
      for (const adapter of adapterRegistry.getAll()) {
        const supportedModalities = adapter.getSupportedModalities();
        if (modality && !supportedModalities.includes(modality)) continue;

        let modelCount = 0;
        try {
          const models = await adapter.getModels();
          modelCount = modality ? models.filter((m) => m.modality === modality).length : models.length;
        } catch {
          // A single adapter failing to enumerate its models shouldn't hide it
          // from the provider list — it just reports zero models.
        }

        providers.push({
          id: adapter.type,
          kind: 'local',
          name: RUNTIME_LABELS[adapter.type] ?? adapter.type,
          supportedModalities,
          connected: adapter.isConnected(),
          endpoint: adapter.endpoint,
          modelCount,
        });
      }

      // ── Cloud providers ───────────────────────────────────────────────
      // Configured providers are known from the adapter registry (built from
      // stored API keys); the rest come from the shared catalog so users can
      // see what's available before adding a key.
      const configured = new Set(cloudAdapterRegistry.getAll().map((adapter) => adapter.provider));
      const stored = new Set(
        dbOperations
          .getCollection<{ id?: string }>('cloudProviders')
          .map((provider) => provider.id)
          .filter((id): id is string => typeof id === 'string')
      );

      for (const provider of Object.values(CLOUD_PROVIDERS)) {
        const supportedModalities = provider.supportedModalities as readonly Modality[];
        if (modality && !supportedModalities.includes(modality)) continue;

        providers.push({
          id: provider.id,
          kind: 'cloud',
          name: provider.name,
          supportedModalities: [...supportedModalities],
          connected: configured.has(provider.id),
          endpoint: undefined,
          // Without a key there is nothing to query; with one, the catalog is
          // fetched lazily by `GET /api/cloud-providers/:id/models`.
          modelCount: configured.has(provider.id) ? undefined : 0,
          requiresApiKey: true,
        });
      }

      respond(res, providers);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
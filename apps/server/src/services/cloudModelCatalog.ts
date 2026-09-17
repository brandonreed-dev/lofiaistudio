import type { CloudCatalogModel, CloudProvider, Modality } from '@lofiaistudio/shared';
import { CLOUD_PROVIDER_FALLBACK_MODELS } from '@lofiaistudio/shared';
import type { CloudAdapterRegistry } from '../adapters/cloud/index.js';

/**
 * Cloud model catalog lookups with a short TTL cache and a curated fallback.
 *
 * Provider catalogs are remote and rate limited, so successful responses are
 * cached briefly; when a provider is unreachable (offline, bad key, 429) the
 * curated `CLOUD_PROVIDER_FALLBACK_MODELS` list is returned with
 * `degraded: true` so the UI can say so.
 */

const CACHE_TTL_MS = Number(process.env.CLOUD_MODEL_CACHE_TTL_MS ?? 5 * 60 * 1000);

interface CacheEntry {
  expiresAt: number;
  models: CloudCatalogModel[];
}

const cache = new Map<string, CacheEntry>();

/** Test seam: drop every cached catalog. */
export function clearCloudModelCache(): void {
  cache.clear();
}

function fallbackModels(provider: CloudProvider, modality: Modality): CloudCatalogModel[] {
  if (modality !== 'text') return [];
  return (CLOUD_PROVIDER_FALLBACK_MODELS[provider] ?? []).map((id) => ({
    id,
    name: id,
    provider,
    modality,
  }));
}

export interface CloudModelListResult {
  models: CloudCatalogModel[];
  /** True when the live catalog could not be fetched and a fallback was used. */
  degraded: boolean;
}

export async function listCloudModels(
  registry: CloudAdapterRegistry,
  provider: CloudProvider,
  modality: Modality
): Promise<CloudModelListResult> {
  const adapter = registry.get(provider);
  if (!adapter) {
    throw new Error(
      `Cloud provider "${provider}" is not configured — add an API key in the Integrations panel.`
    );
  }
  if (!adapter.supportedModalities.includes(modality)) {
    throw new Error(`Cloud provider "${provider}" does not support ${modality}.`);
  }

  const cacheKey = `${provider}:${modality}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { models: cached.models, degraded: false };
  }

  if (!adapter.listModels) {
    return { models: fallbackModels(provider, modality), degraded: true };
  }

  try {
    const models = (await adapter.listModels()).filter((model) => model.modality === modality);
    if (models.length === 0) {
      return { models: fallbackModels(provider, modality), degraded: true };
    }
    cache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, models });
    return { models, degraded: false };
  } catch {
    // Deliberately not cached: a transient failure shouldn't pin the fallback.
    return { models: fallbackModels(provider, modality), degraded: true };
  }
}

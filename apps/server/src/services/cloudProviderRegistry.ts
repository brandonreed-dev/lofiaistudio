import { CloudAdapterRegistry, createCloudAdapters } from '../adapters/cloud/index.js';
import { decrypt, migrateCiphertext } from './cloudKeys.js';
import { cloudProviderRepository } from './repositories/index.js';

/**
 * Single, long-lived cloud adapter registry.
 *
 * The registry instance identity is stable and its adapters are replaced in
 * place whenever stored API keys change, so route modules that captured the
 * registry at startup (text routes, workflow runner, WebSocket chat) see key
 * updates immediately — previously the registry was snapshotted once at
 * startup and required a server restart.
 */
let registry: CloudAdapterRegistry | null = null;

/** Rebuild the adapter set from the stored (encrypted) provider configs. */
export function refreshCloudAdapterRegistry(): CloudAdapterRegistry {
  const target = registry ?? new CloudAdapterRegistry();
  registry = target;

  const apiKeys: Record<string, string> = {};
  const baseUrls: Record<string, string | undefined> = {};
  const enabled: Record<string, boolean | undefined> = {};

  for (const provider of cloudProviderRepository.list()) {
    if (provider.apiKey) {
      // One-time upgrade: a key written before the AES-256-GCM migration is
      // re-encrypted in place the first time the registry is built (at startup,
      // and again after every key change).
      const stored = migrateCiphertext(provider.apiKey);
      if (stored !== provider.apiKey) {
        cloudProviderRepository.update(provider.id, { apiKey: stored });
      }
      apiKeys[provider.id] = decrypt(stored);
    }
    if (provider.baseUrl) {
      baseUrls[provider.id] = provider.baseUrl;
    }
    // Absent means on: a row written before the switch existed keeps working.
    if (provider.enabled === false) {
      enabled[provider.id] = false;
    }
  }

  target.replaceAll(createCloudAdapters(apiKeys, baseUrls, enabled));
  return target;
}

/** The shared registry, built lazily from the database on first use. */
export function getCloudAdapterRegistry(): CloudAdapterRegistry {
  return registry ?? refreshCloudAdapterRegistry();
}

/** Test seam: drop the cached registry. */
export function resetCloudAdapterRegistry(): void {
  registry = null;
}

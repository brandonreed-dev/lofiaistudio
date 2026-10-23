import { describe, expect, it } from 'vitest';
import { RUNTIME_SERVICES, SUPERVISABLE_SERVICE_IDS, type RuntimeServiceId } from '@lofiaistudio/shared';
import {
  PROCESS_STATE_META,
  SERVER_STATUS_META,
  SERVICE_COLOURS,
  SERVICE_ICONS,
  serviceCapabilities,
} from './runtimeCatalog';

const ALL: readonly RuntimeServiceId[] = Object.keys(RUNTIME_SERVICES) as RuntimeServiceId[];

describe('the service catalogue', () => {
  it('colours and names every service, so a new one cannot render blank', () => {
    for (const service of ALL) {
      expect(SERVICE_COLOURS[service], service).toMatch(/^#[0-9a-f]{6}$/);
      expect(SERVICE_ICONS[service], service).toBeTruthy();
    }
    expect(Object.keys(SERVICE_COLOURS)).toHaveLength(ALL.length);
  });

  it('gives every process state and row status a label and a tone', () => {
    for (const meta of Object.values(PROCESS_STATE_META)) {
      expect(meta.label.length).toBeGreaterThan(0);
      expect(['ok', 'wr', 'er', 'mut']).toContain(meta.tone);
    }
    for (const meta of Object.values(SERVER_STATUS_META)) {
      expect(meta.label.length).toBeGreaterThan(0);
    }
    // "Not configured" is deliberately not "Offline": nothing has been pointed at it yet.
    expect(SERVER_STATUS_META.unconfigured.label).toBe('Not configured');
    expect(SERVER_STATUS_META.offline.label).toBe('Offline');
  });
});

describe('serviceCapabilities', () => {
  it('offers supervision only for an external service, and only when it is switched on', () => {
    for (const service of SUPERVISABLE_SERVICE_IDS) {
      expect(serviceCapabilities(service, true).supervised, service).toBe(true);
      expect(serviceCapabilities(service, false).supervised, service).toBe(false);
    }
    for (const service of ALL) {
      if (RUNTIME_SERVICES[service].kind === 'built-in') {
        expect(serviceCapabilities(service, true).supervised, service).toBe(false);
      }
    }
  });

  it('offers an endpoint and a probe only where the settings record has a key', () => {
    for (const service of ALL) {
      const capabilities = serviceCapabilities(service, true);
      const hasKey = RUNTIME_SERVICES[service].endpointKey !== null;
      expect(capabilities.configurable, service).toBe(hasKey);
      expect(capabilities.probeable, service).toBe(hasKey);
    }
    // The built-ins are in-process: nothing to probe and nothing to configure.
    expect(serviceCapabilities('llama-cpp', true)).toMatchObject({ probeable: false, configurable: false });
  });
});

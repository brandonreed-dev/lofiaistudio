import { describe, expect, it } from 'vitest';
import type { IntegrationRow } from './types';
import {
  CATEGORY_PILLS,
  CLOUD_PROVIDER_COLOURS,
  EDITOR_TAB_LABELS,
  INTEGRATION_SORTS,
  KIND_CAPABILITIES,
  KIND_META,
  STATUS_FILTER_OPTIONS,
  STATUS_META,
  categoryCounts,
  rowColour,
} from './integrationCatalog';
import type { IntegrationKind, IntegrationStatus } from './types';

const KINDS: IntegrationKind[] = [
  'cloud',
  'runtime',
  'account',
  'calendar',
  'channel',
  'social',
  'third-party',
  // The eighth source: the Craft suite's MCP client host.
  'craft',
];
const STATUSES: IntegrationStatus[] = ['connected', 'attention', 'disabled', 'unconfigured'];

/** A row stub — only the fields the catalogue functions read. */
function row(kind: IntegrationKind, sourceId: string): IntegrationRow {
  return {
    id: `${kind}:${sourceId}`,
    kind,
    sourceId,
    name: sourceId,
    detail: '',
    status: 'connected',
    statusLabel: 'Connected',
    capabilities: KIND_CAPABILITIES[kind],
  };
}

describe('KIND_META', () => {
  it('describes every kind, with a label, a category label, an icon and a colour', () => {
    for (const kind of KINDS) {
      const meta = KIND_META[kind];
      expect(meta.label).toBeTruthy();
      expect(meta.categoryLabel).toBeTruthy();
      expect(meta.icon).toBeTruthy();
      expect(meta.colour).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});

describe('KIND_CAPABILITIES', () => {
  it('pins the action each kind can really perform', () => {
    // The table the panel renders from. A change here is a change to what a row
    // offers, so it has to be deliberate — which is the point of pinning it.
    expect(KIND_CAPABILITIES.cloud.primary).toBe('validate');
    expect(KIND_CAPABILITIES.runtime.primary).toBe('reconnect');
    expect(KIND_CAPABILITIES.account.primary).toBe('sync');
    expect(KIND_CAPABILITIES.calendar.primary).toBe('sync');
    expect(KIND_CAPABILITIES.channel.primary).toBe('test');
    // Nothing to ping on a `integrations` row, and no importer behind it.
    expect(KIND_CAPABILITIES['third-party'].primary).toBeUndefined();
  });

  it('offers the sync tab only where real sync fields exist', () => {
    const withSyncTab = KINDS.filter((kind) => KIND_CAPABILITIES[kind].tabs.includes('sync'));
    expect(new Set(withSyncTab)).toEqual(new Set(['account', 'channel', 'third-party']));
    expect(KIND_CAPABILITIES.cloud.tabs).toEqual(['credentials']);
    expect(KIND_CAPABILITIES.runtime.tabs).toEqual(['credentials']);
  });

  it('marks only runtime, calendar and social as inspectors', () => {
    const inspectors = KINDS.filter((kind) => !KIND_CAPABILITIES[kind].editable);
    // A social account's fields depend on its platform, so its form stays in the Socials panel —
    // this directory reads it and can sync or pause it, but does not pretend to edit it.
    expect(new Set(inspectors)).toEqual(new Set(['runtime', 'calendar', 'social']));
  });

  it('has a label for every tab it declares', () => {
    for (const kind of KINDS) {
      for (const tab of KIND_CAPABILITIES[kind].tabs) {
        expect(EDITOR_TAB_LABELS[tab]).toBeTruthy();
      }
    }
  });
});

describe('rowColour', () => {
  it('uses a provider’s brand colour for a cloud row', () => {
    expect(rowColour(row('cloud', 'openai'))).toBe(CLOUD_PROVIDER_COLOURS.openai);
  });

  it('falls back to the kind colour for an id outside the catalogue', () => {
    expect(rowColour(row('cloud', 'not-a-provider'))).toBe(KIND_META.cloud.colour);
  });

  it('uses the kind colour for every other kind', () => {
    expect(rowColour(row('runtime', 'ollama'))).toBe(KIND_META.runtime.colour);
    expect(rowColour(row('channel', 'chan-1'))).toBe(KIND_META.channel.colour);
  });
});

describe('categoryCounts', () => {
  it('counts each kind and the total', () => {
    const counts = categoryCounts([row('cloud', 'openai'), row('cloud', 'anthropic'), row('channel', 'c1')]);
    expect(counts.all).toBe(3);
    expect(counts.cloud).toBe(2);
    expect(counts.channel).toBe(1);
    expect(counts.runtime).toBe(0);
  });
});

describe('the panel’s option tables', () => {
  it('gives every kind a pill, and offers the seven kinds plus All', () => {
    const ids = CATEGORY_PILLS.map((pill) => pill.id);
    expect(ids).toEqual(['all', ...KINDS]);
  });

  it('offers every status in the filter, plus All', () => {
    const ids = STATUS_FILTER_OPTIONS.map((option) => option.id);
    // Order in the dropdown is a presentation choice; *coverage* is the contract.
    expect(ids[0]).toBe('all');
    expect(new Set(ids.slice(1))).toEqual(new Set(STATUSES));
  });

  it('labels every status', () => {
    for (const status of STATUSES) expect(STATUS_META[status].label).toBeTruthy();
  });

  it('offers only real sort fields', () => {
    expect(INTEGRATION_SORTS.map((option) => option.id)).toEqual(['name', 'status', 'kind']);
  });
});

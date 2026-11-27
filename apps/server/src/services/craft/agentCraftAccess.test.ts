import { describe, expect, it } from 'vitest';
import { craftAppsForAgent } from './agentCraftAccess.js';

const APPS = [{ id: 'photocraft' }, { id: 'lightcraft' }, { id: 'solidcraft' }];

describe('craftAppsForAgent', () => {
  it('keeps every ready app when the agent has no allow-list (legacy rows)', () => {
    expect(craftAppsForAgent(APPS)).toEqual(APPS);
  });

  it('keeps only the granted apps', () => {
    expect(craftAppsForAgent(APPS, ['lightcraft'])).toEqual([{ id: 'lightcraft' }]);
  });

  it('treats an empty list as no access', () => {
    expect(craftAppsForAgent(APPS, [])).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import type { SettingsRowDef } from './types';
import { rowsForSurface } from './settingsHelpers';

describe('rowsForSurface', () => {
  const rows: SettingsRowDef[] = [
    { id: 'both', category: 'mobile', label: 'Both', description: '' },
    { id: 'shell', category: 'mobile', label: 'Shell only', description: '', availableFor: 'shell' },
    { id: 'browser', category: 'mobile', label: 'Browser only', description: '', availableFor: 'browser' },
  ];

  it('shows untagged and shell rows in the packaged shell', () => {
    expect(rowsForSurface(rows, true).map((row) => row.id)).toEqual(['both', 'shell']);
  });

  it('shows untagged and browser rows on the web', () => {
    expect(rowsForSurface(rows, false).map((row) => row.id)).toEqual(['both', 'browser']);
  });
});

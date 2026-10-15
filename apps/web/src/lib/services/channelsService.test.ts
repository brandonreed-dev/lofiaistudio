import { describe, expect, it } from 'vitest';
import { CHANNEL_PLATFORMS, platformMeta, verifyChannelToken } from './channelsService';

describe('CHANNEL_PLATFORMS', () => {
  it('covers the platforms the mock offers', () => {
    expect(CHANNEL_PLATFORMS.map((entry) => entry.id)).toEqual([
      'slack',
      'teams',
      'discord',
      'telegram',
      'whatsapp',
      'matrix',
    ]);
  });

  it('gives every platform a label, glyph and colour', () => {
    for (const entry of CHANNEL_PLATFORMS) {
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.glyph.length).toBeGreaterThan(0);
      expect(entry.color).toMatch(/^#/);
    }
  });
});

describe('platformMeta', () => {
  it('resolves a known platform', () => {
    expect(platformMeta('discord').label).toBe('Discord');
  });

  it('falls back to the first platform for an unknown id', () => {
    expect(platformMeta('nope' as never).id).toBe('slack');
  });
});

describe('verifyChannelToken', () => {
  it('is honest that relays are not enabled, naming the platform', async () => {
    const result = await verifyChannelToken('slack', 'xoxb-token');

    expect(result.ok).toBe(false);
    expect(result.reason).toContain('Slack');
    expect(result.reason).toContain('not enabled');
  });
});

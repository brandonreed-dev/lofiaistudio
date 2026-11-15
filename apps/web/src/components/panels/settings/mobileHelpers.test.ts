import { describe, expect, it } from 'vitest';
import type { MobileHostInfo, MobilePairing } from '@lofiaistudio/shared';
import { pairingBlocker, pairingChecklist } from './mobileHelpers';

/**
 * The Mobile card's copy.
 *
 * Two things are pinned: a blocker is always a sentence (never an empty string that renders as
 * a disabled button explaining nothing), and the checklist never contains the token itself — it
 * is shown once, in its own field, and a formatted instruction is how a secret ends up in a
 * screenshot or a bug report.
 */
function host(overrides: Partial<MobileHostInfo> = {}): MobileHostInfo {
  return {
    lanMode: true,
    port: 3001,
    addresses: ['192.168.1.20'],
    urls: ['http://192.168.1.20:3001'],
    pairable: true,
    ...overrides,
  };
}

describe('pairingBlocker', () => {
  it('is null when the Studio can be paired', () => {
    expect(pairingBlocker(host())).toBeNull();
  });

  it('passes the server’s own sentence through, so the two cannot disagree', () => {
    const reason = 'LAN access is off. Start the Studio with LOFIAISTUDIO_LAN=1 …';
    expect(pairingBlocker(host({ pairable: false, reason }))).toBe(reason);
  });

  it('still says something when the read never arrived', () => {
    expect(pairingBlocker(undefined)).toContain('did not report');
  });

  it('never answers an empty sentence for an unpairable host', () => {
    const sentence = pairingBlocker(host({ pairable: false }));
    expect(typeof sentence).toBe('string');
    expect(sentence?.trim().length).toBeGreaterThan(0);
  });
});

describe('pairingChecklist', () => {
  const pairing: MobilePairing = { token: 'lofi_secret-value', label: 'Pixel', host: host() };

  it('starts with the address the device should open', () => {
    expect(pairingChecklist(pairing)[0]).toContain('http://192.168.1.20:3001');
  });

  it('falls back to naming the LAN address when none was reported', () => {
    const withoutUrls = { ...pairing, host: host({ addresses: [], urls: [], pairable: false, reason: 'none' }) };
    expect(pairingChecklist(withoutUrls)[0]).toContain('LAN address');
  });

  it('names the device but never prints the token', () => {
    const steps = pairingChecklist(pairing).join(' ');

    expect(steps).toContain('Pixel');
    expect(steps).not.toContain(pairing.token);
  });
});

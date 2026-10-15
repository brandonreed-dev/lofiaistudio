import type { ChannelPlatform } from '@/components/panels/chat/types';

/**
 * The channel platform catalog and the connection seam.
 *
 * The platform relays (Slack, Teams, …) are **not enabled in this build**, so
 * {@link verifyChannelToken} is honest about that rather than pretending to
 * connect. This is the single place a real relay will plug in later; the UI
 * already reports the reason it returns.
 */

export interface ChannelPlatformMeta {
  id: ChannelPlatform;
  label: string;
  /** Short glyph shown on the platform tile. */
  glyph: string;
  color: string;
}

export const CHANNEL_PLATFORMS: ChannelPlatformMeta[] = [
  { id: 'slack', label: 'Slack', glyph: 'S', color: '#4a154b' },
  { id: 'teams', label: 'Microsoft Teams', glyph: 'T', color: '#5059c9' },
  { id: 'discord', label: 'Discord', glyph: 'D', color: '#5865f2' },
  { id: 'telegram', label: 'Telegram', glyph: '✈', color: '#229ed9' },
  { id: 'whatsapp', label: 'WhatsApp', glyph: 'W', color: '#25d366' },
  { id: 'matrix', label: 'Matrix', glyph: 'M', color: '#111111' },
];

/** Branding for a platform id; always returns a usable value. */
export function platformMeta(platform: ChannelPlatform): ChannelPlatformMeta {
  return CHANNEL_PLATFORMS.find((entry) => entry.id === platform) ?? CHANNEL_PLATFORMS[0]!;
}

export interface ChannelVerifyResult {
  ok: boolean;
  reason: string;
}

/**
 * Verifies a channel's bot token. Returns `ok: false` with an actionable reason
 * until the relays ship, so a saved channel is never shown as live when it is
 * not.
 */
export async function verifyChannelToken(platform: ChannelPlatform, _token: string): Promise<ChannelVerifyResult> {
  const { label } = platformMeta(platform);
  return {
    ok: false,
    reason: `The ${label} relay is not enabled in this build. The channel is saved locally and will connect once relays ship.`,
  };
}

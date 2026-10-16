import type {
  Channel,
  ChannelApproval,
  ChannelMessage,
  ChannelPlatform,
  ChannelTestResult,
  ChannelWithStatus,
} from '@lofiaistudio/shared';
import { IMPLEMENTED_CHANNEL_PLATFORMS } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Network layer for chat channels.
 *
 * The server owns the connection (one long-poll relay per channel) and the bot
 * token, which is why this module only ever *sends* a token: every read comes
 * back masked, so a compromised page cannot exfiltrate one.
 */

/** Presentation metadata for the platform tiles. The id union lives in shared. */
export interface ChannelPlatformMeta {
  id: ChannelPlatform;
  label: string;
  /** Short glyph shown on the tile. */
  glyph: string;
  color: string;
}

export const CHANNEL_PLATFORM_META: ChannelPlatformMeta[] = [
  { id: 'telegram', label: 'Telegram', glyph: '✈', color: '#229ed9' },
  { id: 'slack', label: 'Slack', glyph: 'S', color: '#4a154b' },
  { id: 'teams', label: 'Microsoft Teams', glyph: 'T', color: '#5059c9' },
  { id: 'discord', label: 'Discord', glyph: 'D', color: '#5865f2' },
  { id: 'whatsapp', label: 'WhatsApp', glyph: 'W', color: '#25d366' },
  { id: 'matrix', label: 'Matrix', glyph: 'M', color: '#111111' },
];

/** Branding for a platform id; always returns a usable value. */
export function platformMeta(platform: ChannelPlatform): ChannelPlatformMeta {
  return CHANNEL_PLATFORM_META.find((entry) => entry.id === platform) ?? CHANNEL_PLATFORM_META[0]!;
}

/** Whether a relay exists for this platform yet. */
export function isPlatformImplemented(platform: ChannelPlatform): boolean {
  return IMPLEMENTED_CHANNEL_PLATFORMS.includes(platform);
}

/** The fields the API accepts on create/update. */
export interface ChannelInput {
  platform?: ChannelPlatform;
  name?: string;
  agentIds?: string[];
  behavior?: Channel['behavior'];
  enabled?: boolean;
  /** Plaintext token. Echoing the mask back is harmless — the server ignores it. */
  botToken?: string;
  chatId?: string;
  chatTitle?: string;
}

export async function fetchChannels(): Promise<ChannelWithStatus[]> {
  const data = await api<{ channels: ChannelWithStatus[] }>('/api/channels');
  return data.channels;
}

export async function createChannel(input: ChannelInput): Promise<ChannelWithStatus> {
  return api<ChannelWithStatus>('/api/channels', { method: 'POST', body: JSON.stringify(input) });
}

export async function updateChannel(channelId: string, input: ChannelInput): Promise<ChannelWithStatus> {
  return api<ChannelWithStatus>(`/api/channels/${channelId}`, { method: 'PUT', body: JSON.stringify(input) });
}

export async function deleteChannel(channelId: string): Promise<void> {
  await api(`/api/channels/${channelId}`, { method: 'DELETE' });
}

/**
 * Verify a token. Pass `botToken` to check one before saving it; omit it to
 * re-check the token already stored.
 */
export async function testChannel(channelId: string, botToken?: string): Promise<ChannelTestResult> {
  return api<ChannelTestResult>(`/api/channels/${channelId}/test`, {
    method: 'POST',
    body: JSON.stringify(botToken ? { botToken } : {}),
  });
}

/** Verify a token before it is saved (the add dialog's Test button). */
export async function testDraftToken(botToken: string): Promise<ChannelTestResult> {
  return api<ChannelTestResult>('/api/channels/test', {
    method: 'POST',
    body: JSON.stringify({ botToken }),
  });
}

/** Adopt the chat from the bot's most recent message. */
export async function discoverChannel(channelId: string): Promise<ChannelTestResult> {
  return api<ChannelTestResult>(`/api/channels/${channelId}/discover`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function fetchChannelMessages(channelId: string): Promise<ChannelMessage[]> {
  return api<ChannelMessage[]>(`/api/channels/${channelId}/messages`);
}

export async function sendChannelMessage(channelId: string, text: string): Promise<ChannelMessage> {
  return api<ChannelMessage>(`/api/channels/${channelId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export async function fetchApprovals(channelId?: string): Promise<ChannelApproval[]> {
  const query = channelId ? `?channelId=${encodeURIComponent(channelId)}` : '';
  return api<ChannelApproval[]>(`/api/channels/approvals${query}`);
}

/** Approve a held draft; `text` overrides the agent's wording. */
export async function approveChannelReply(approvalId: string, text?: string): Promise<ChannelApproval> {
  return api<ChannelApproval>(`/api/channels/approvals/${approvalId}/approve`, {
    method: 'POST',
    body: JSON.stringify(text ? { text } : {}),
  });
}

export async function rejectChannelReply(approvalId: string): Promise<ChannelApproval> {
  return api<ChannelApproval>(`/api/channels/approvals/${approvalId}/reject`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

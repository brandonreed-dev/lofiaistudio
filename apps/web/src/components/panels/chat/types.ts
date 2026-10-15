import type { ChatMemoryConfig, ProviderId, TextGenerationParams } from '@lofiaistudio/shared';

export type ChatPanelTab = 'chat' | 'group' | 'history' | 'templates' | 'channels';

/**
 * Session summary output formats. Placeholder only — no summarization runs yet;
 * the selected value is stored so it can be captured by a saved template and
 * wired up later.
 */
export type SessionSummaryFormat = 'none' | 'bullets' | 'concise' | 'detailed';

export const SESSION_SUMMARY_FORMATS: { value: SessionSummaryFormat; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'bullets', label: 'Bullet points' },
  { value: 'concise', label: 'Concise paragraph' },
  { value: 'detailed', label: 'Detailed' },
];

/**
 * A user-savable chat configuration: provider + model, generation parameters,
 * system prompt, voice models, session summary format, and memory settings.
 * Persisted to localStorage and applied via the Parameters sidebar.
 */
export interface TextTemplate {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  provider: ProviderId | null;
  model: string | null;
  parameters: TextGenerationParams;
  systemPrompt: string;
  sttModel: string | null;
  ttsModel: string | null;
  sessionSummaryFormat: SessionSummaryFormat;
  memory: ChatMemoryConfig;
}

// ── Channels ──────────────────────────────────────────────────────────────
//
// A "channel" lets you and your agents talk where your team already is. The
// configuration is stored locally; the platform relays (Slack, Teams, …) are
// not enabled in this build, so a channel is a saved intent, not a live bot.

/** Platforms a channel can target. */
export type ChannelPlatform = 'slack' | 'teams' | 'discord' | 'telegram' | 'whatsapp' | 'matrix';

/** How an agent responds on a channel. */
export type ChannelBehavior = 'respond' | 'approval' | 'readonly';

export interface Channel {
  id: string;
  platform: ChannelPlatform;
  /** Channel or room name, e.g. `#ops-alerts`. */
  name: string;
  /** Workspace or bot handle the channel belongs to. */
  workspace: string;
  /** Agent ids allowed to speak on the channel. */
  agentIds: string[];
  behavior: ChannelBehavior;
  /** Whether the user has armed the channel (relays are still deferred). */
  enabled: boolean;
  createdAt: string;
}

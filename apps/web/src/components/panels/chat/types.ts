import type { ChatMemoryConfig, ProviderId, TextGenerationParams } from '@lofiaistudio/shared';
import type { ChannelBehavior, ChannelPlatform } from '@lofiaistudio/shared';

export type ChatPanelTab = 'chat' | 'group' | 'history' | 'templates' | 'tags' | 'channels';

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
// The channel types live in `@lofiaistudio/shared` because the server owns the
// connection and both sides have to agree on the shape. Re-exported here so the
// panel keeps a single import site.
export type {
  Channel,
  ChannelApproval,
  ChannelMessage,
  ChannelRelayStatus,
  ChannelTestResult,
} from '@lofiaistudio/shared';
export type { ChannelBehavior, ChannelPlatform };

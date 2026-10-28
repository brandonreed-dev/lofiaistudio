/**
 * EmailAIService.ts
 *
 * AI-powered email assistance service.
 * Provides summarization, smart reply generation, classification (spam/urgency/tags),
 * writing-style extraction, and translation -- all routed through the existing adapter registry.
 *
 * Ported concepts from Odysseus AI's email AI features.
 */

import type { AdapterRegistry } from '../../adapters/index.js';
import type { TextAdapter } from '../../adapters/base.js';
import type {
  InboxMessage,
  EmailAISummary,
  EmailClassification,
  EmailThreadTurn,
  GenerationTokenUsage,
  SmartReplyOption,
  WritingStyle,
  TextGenerationParams,
} from '@lofiaistudio/shared';
import { defined, needsReply, parseEmailThread as parseThreadBody } from '@lofiaistudio/shared';
import { emailTagRepository, inboxMessageRepository } from '../repositories/index.js';
import { emitJobEvent } from '../jobs/jobEvents.js';
import { measureUsage } from '../usage/usageRecorder.js';

// -- Model selection --

/**
 * The model + sampling parameters a caller chose, when it chose any.
 *
 * Every field is optional: a request that sends nothing keeps the service's own
 * defaults, so the endpoints work exactly as before this existed.
 */
export interface EmailAIOptions {
  modelId?: string;
  params?: Partial<TextGenerationParams>;
}

/** Sampling knobs the email AI honours; anything else in `params` is ignored. */
const PARAM_KEYS = ['temperature', 'topP', 'topK', 'repeatPenalty', 'minP', 'maxTokens', 'seed'] as const;

/**
 * Keeps only the numeric sampling knobs from a request body.
 *
 * These values go straight to an adapter, and the request comes from a client
 * that may send anything — so a string, a `NaN` or an unknown key must never get
 * through.
 */
export function sanitizeTextParams(raw: unknown): Partial<TextGenerationParams> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Partial<TextGenerationParams> = {};
  for (const key of PARAM_KEYS) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
  }
  return out;
}

/** Builds the AI options from a request body (`{ modelId?, params? }`). */
export function emailAIOptionsFromBody(body: unknown): EmailAIOptions {
  const record = (body ?? {}) as Record<string, unknown>;
  const modelId = typeof record.modelId === 'string' && record.modelId ? record.modelId : undefined;
  return { ...defined('modelId', modelId), params: sanitizeTextParams(record.params) };
}

/** The method's own defaults, overridden by whatever the caller chose. */
function mergeParams(defaults: TextGenerationParams, chosen?: Partial<TextGenerationParams>): TextGenerationParams {
  return { ...defaults, ...(chosen ?? {}) };
}

// -- Service --

export class EmailAIService {
  private adapterRegistry: AdapterRegistry | null = null;
  private defaultModelId: string | null = null;

  setAdapterRegistry(registry: AdapterRegistry, defaultModelId?: string): void {
    this.adapterRegistry = registry;
    this.defaultModelId = defaultModelId ?? null;
  }

  /** Resolve a text adapter from the registry, optionally using a preferred modelId. */
  private async resolveTextAdapter(
    modelId?: string,
  ): Promise<{ adapter: TextAdapter; model: { id: string; runtime?: string } } | null> {
    if (!this.adapterRegistry) return null;
    try {
      const match = await this.adapterRegistry.findModel(modelId ?? this.defaultModelId ?? '');
      if (!match || match.model.modality !== 'text') return null;
      if (!match.adapter.isConnected()) return null;
      return { adapter: match.adapter as TextAdapter, model: { id: match.model.id, runtime: match.model.runtime } };
    } catch {
      return null;
    }
  }

  /**
   * One measured completion, so every Inbox AI feature lands in the Dashboard's
   * usage metrics with its own operation name.
   */
  private async completeWithUsage(
    resolved: { adapter: TextAdapter; model: { id: string; runtime?: string } },
    operation: string,
    prompt: string,
    params: TextGenerationParams,
  ): Promise<string> {
    let reported: GenerationTokenUsage | undefined;
    return measureUsage(
      {
        modality: 'text',
        operation,
        source: 'inbox',
        modelId: resolved.model.id,
        ...(resolved.model.runtime ? { runtime: resolved.model.runtime } : {}),
        tokens: () => reported,
      },
      () =>
        resolved.adapter.complete(resolved.model.id, prompt, params, undefined, (usage) => {
          reported = usage;
        }),
    );
  }

  /** Generate an AI summary of an email message. */
  async summarizeMessage(message: InboxMessage, options?: EmailAIOptions): Promise<EmailAISummary> {
    const resolved = await this.resolveTextAdapter(options?.modelId);
    if (!resolved) {
      return {
        messageId: message.id,
        bullets: [],
        actionItems: [],
        deadlines: [],
        generatedAt: new Date().toISOString(),
      };
    }

    const body = message.bodyHtml || message.body || '';
    const prompt = [
      'You are an email assistant. Summarize the following email into concise bullet points.',
      'Also extract any action items (tasks the recipient needs to do) and deadlines (dates/times mentioned that require action).',
      'Return ONLY valid JSON:',
      '{"bullets": ["...", "..."], "actionItems": ["...", "..."], "deadlines": ["...", "..."]}',
      '',
      'Email:',
      'From: ' + message.from,
      'To: ' + (message.to || ''),
      'Subject: ' + (message.subject || ''),
      'Body: ' + body.slice(0, 3000),
    ].join('\n');

    try {
      const raw = await this.completeWithUsage(
        resolved,
        'summarize',
        prompt,
        mergeParams({ temperature: 0.3, maxTokens: 1024 }, options?.params),
      );
      const parsed = JSON.parse(this.cleanJsonResponse(raw)) as {
        bullets: string[];
        actionItems: string[];
        deadlines: string[];
      };
      const result: EmailAISummary = {
        messageId: message.id,
        bullets: parsed.bullets || [],
        actionItems: parsed.actionItems || [],
        deadlines: parsed.deadlines || [],
        generatedAt: new Date().toISOString(),
      };
      this.cacheMessageAIResult(message.id, { aiSummary: JSON.stringify(result) });
      return result;
    } catch {
      return {
        messageId: message.id,
        bullets: [],
        actionItems: [],
        deadlines: [],
        generatedAt: new Date().toISOString(),
      };
    }
  }

  /** Clean up LLM output by stripping markdown code fences. */
  private cleanJsonResponse(raw: string): string {
    return raw
      .trim()
      .replace(/```json\s*/g, '')
      .replace(/```\s*/g, '')
      .trim();
  }

  /** Generate contextual smart-reply suggestions (3 options). */
  async generateSmartReplies(
    message: InboxMessage,
    style?: WritingStyle,
    options?: EmailAIOptions,
  ): Promise<SmartReplyOption[]> {
    const resolved = await this.resolveTextAdapter(options?.modelId);
    if (!resolved) return [];

    const body = message.bodyHtml || message.body || '';
    const styleContext = style
      ? 'The user writes in a ' +
        style.tone +
        ' tone and commonly uses phrases like: ' +
        style.commonPhrases.slice(0, 5).join(', ') +
        '.'
      : 'Use a professional but concise tone.';

    const prompt = [
      'You are an AI assistant that generates email reply suggestions.',
      'The user received the following email and ' + styleContext,
      'Generate exactly 3 reply suggestions. Each should be 1-2 sentences, appropriate for a quick reply.',
      'Return ONLY valid JSON array:',
      '[{"text": "option 1", "tone": "casual"}, {"text": "option 2", "tone": "professional"}, {"text": "option 3", "tone": "friendly"}]',
      '',
      'Email:',
      'From: ' + message.from,
      'Subject: ' + (message.subject || ''),
      'Body: ' + body.slice(0, 2000),
    ].join('\n');

    try {
      const raw = await this.completeWithUsage(
        resolved,
        'smart-replies',
        prompt,
        mergeParams({ temperature: 0.7, maxTokens: 512 }, options?.params),
      );
      const parsed = JSON.parse(this.cleanJsonResponse(raw)) as SmartReplyOption[];
      return parsed.map((opt, i) => ({
        id: 'reply-' + Date.now() + '-' + i,
        text: opt.text,
        tone: (opt.tone as SmartReplyOption['tone']) || 'professional',
      }));
    } catch {
      return [];
    }
  }

  /** Classify an email: spam, urgency, tags. */
  async classifyMessage(message: InboxMessage, options?: EmailAIOptions): Promise<EmailClassification> {
    const resolved = await this.resolveTextAdapter(options?.modelId);
    if (!resolved) return { spam: false, spamScore: 0, urgency: 'low', tags: [] };

    const body = message.bodyHtml || message.body || '';
    const prompt = [
      'You are an email classification assistant. Analyze the email and return ONLY valid JSON:',
      '{"spam": true/false, "spamScore": 0-100, "urgency": "low"|"medium"|"high", "tags": ["tag1", "tag2"]}',
      'Tags should be one or more of: meeting, action, bill, travel, calendar, receipt, newsletter, social, personal, project, deadline, follow-up.',
      '',
      'Email:',
      'From: ' + message.from,
      'Subject: ' + (message.subject || ''),
      'Body: ' + body.slice(0, 3000),
    ].join('\n');

    try {
      const raw = await this.completeWithUsage(
        resolved,
        'classify',
        prompt,
        mergeParams({ temperature: 0.2, maxTokens: 512 }, options?.params),
      );
      const parsed = JSON.parse(this.cleanJsonResponse(raw)) as EmailClassification;
      this.cacheMessageAIResult(message.id, {
        aiTags: parsed.tags,
        aiUrgency: parsed.urgency,
        spamScore: parsed.spamScore,
      });
      // One event per message that wants an answer. This method is the only writer of a
      // classification, so the event costs no extra model call, and the rule is the Inbox's own
      // (shared) — a job can never fire for mail the Priority tab would not show.
      if (needsReply({ ...defined('urgency', parsed.urgency), tags: parsed.tags ?? [] })) {
        void emitJobEvent({
          type: 'email.needs_reply',
          payload: {
            messageId: message.id,
            accountId: message.accountId,
            subject: message.subject,
            from: message.from,
            urgency: parsed.urgency,
            tags: parsed.tags ?? [],
          },
        });
      }
      return parsed;
    } catch {
      return { spam: false, spamScore: 0, urgency: 'low', tags: [] };
    }
  }

  /** Extract writing style from a set of sent emails. */
  async extractWritingStyle(
    accountId: string,
    sentMessages: InboxMessage[],
    options?: EmailAIOptions,
  ): Promise<WritingStyle> {
    const resolved = await this.resolveTextAdapter(options?.modelId);
    if (!resolved || sentMessages.length === 0) {
      return {
        accountId,
        vocabulary: [],
        tone: 'neutral',
        commonPhrases: [],
        avgSentenceLength: 15,
        extractedAt: new Date().toISOString(),
      };
    }

    const combinedBody = sentMessages
      .map((m) => m.body || m.bodyHtml || '')
      .join('\n\n')
      .slice(0, 5000);
    const prompt = [
      'Analyze the writing style of the emails below. Return ONLY valid JSON:',
      '{"vocabulary": ["word1"], "tone": "formal"|"casual"|"neutral", "commonPhrases": ["phrase1"], "avgSentenceLength": 15}',
      '',
      'Emails:',
      combinedBody,
    ].join('\n');

    try {
      const raw = await this.completeWithUsage(
        resolved,
        'writing-style',
        prompt,
        mergeParams({ temperature: 0.3, maxTokens: 512 }, options?.params),
      );
      const parsed = JSON.parse(this.cleanJsonResponse(raw)) as {
        vocabulary: string[];
        tone: 'formal' | 'casual' | 'neutral';
        commonPhrases: string[];
        avgSentenceLength: number;
      };
      const style: WritingStyle = {
        accountId,
        vocabulary: parsed.vocabulary || [],
        tone: parsed.tone || 'neutral',
        commonPhrases: parsed.commonPhrases || [],
        avgSentenceLength: parsed.avgSentenceLength || 15,
        extractedAt: new Date().toISOString(),
      };

      const styles = emailTagRepository.list();
      const existingIdx = styles.findIndex(
        (s: Record<string, unknown>) => s.accountId === accountId && s.type === 'writingStyle',
      );
      if (existingIdx >= 0) {
        styles[existingIdx] = { ...style, type: 'writingStyle' } as unknown as Record<string, unknown>;
      } else {
        styles.push({ ...style, type: 'writingStyle' } as unknown as Record<string, unknown>);
      }
      emailTagRepository.replace(styles);
      return style;
    } catch {
      return {
        accountId,
        vocabulary: [],
        tone: 'neutral',
        commonPhrases: [],
        avgSentenceLength: 15,
        extractedAt: new Date().toISOString(),
      };
    }
  }

  /** Translate an email body to a target language. */
  async translateMessage(message: InboxMessage, targetLanguage: string, options?: EmailAIOptions): Promise<string> {
    const resolved = await this.resolveTextAdapter(options?.modelId);
    if (!resolved) return message.body || '';
    const body = message.bodyHtml || message.body || '';
    const prompt =
      'Translate the following email content to ' +
      targetLanguage +
      '. Return ONLY the translated text.\n\n' +
      body.slice(0, 3000);
    try {
      return await this.completeWithUsage(
        resolved,
        'translate',
        prompt,
        mergeParams({ temperature: 0.3, maxTokens: 2048 }, options?.params),
      );
    } catch {
      return message.body || '';
    }
  }

  /** Parse a thread from message body. */
  parseThread(message: InboxMessage): EmailThreadTurn[] {
    const isHtml = !!message.bodyHtml;
    const body = message.bodyHtml || message.body || '';
    return parseThreadBody(body, isHtml);
  }

  /** Get cached AI summary for a message. */
  getCachedSummary(messageId: string): EmailAISummary | null {
    const messages = inboxMessageRepository.list();
    const msg = messages.find((m) => m.id === messageId);
    if (!msg || !msg.aiSummary) return null;
    try {
      return JSON.parse(msg.aiSummary as string) as EmailAISummary;
    } catch {
      return null;
    }
  }

  /** Cache AI results back onto the message record. */
  private cacheMessageAIResult(messageId: string, updates: Record<string, unknown>): void {
    const messages = inboxMessageRepository.list();
    const idx = messages.findIndex((m) => m.id === messageId);
    if (idx >= 0) {
      const existing = messages[idx];
      if (!existing) return;
      messages[idx] = { ...existing, ...updates };
      inboxMessageRepository.replace(messages);
    }
  }
}

export const emailAIService = new EmailAIService();

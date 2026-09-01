/**
 * EmailSyncService.ts
 *
 * IMAP-based email synchronization service.
 * Connects to IMAP servers, fetches messages, and normalizes them
 * into the LocalAI Studio inbox message format.
 */

import Imap from 'node-imap';
import { simpleParser } from 'mailparser';
import { v4 as uuidv4 } from 'uuid';
import type { EmailAccountConfig, InboxMessage, InboxFolder } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { dbOperations, saveDatabase } from '../../db/index.js';

type CollectionName = 'inboxAccounts' | 'inboxMessages' | 'scheduledEmails' | 'emailTags';

// ── Types ──

interface ImapConnectionConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  tls: boolean;
  tlsOptions?: { rejectUnauthorized: boolean };
}

interface SyncResult {
  added: number;
  updated: number;
  errors: string[];
  lastSyncAt: string;
}

interface RawEmailMessage {
  uid: string;
  messageId: string;
  from: string;
  to: string;
  cc?: string;
  subject: string;
  date: string;
  body: string;
  bodyHtml?: string;
  text: string;
  flags: string[];
  threadId?: string;
  attachments: Array<{
    filename: string;
    size: number;
    mimeType: string;
    contentId?: string;
    inline: boolean;
  }>;
  inReplyTo?: string;
  references: string[];
}

// ── Service ──

export class EmailSyncService {
  private connections: Map<string, Imap> = new Map();
  private syncTimers: Map<string, NodeJS.Timeout> = new Map();
  private adapterRegistry: AdapterRegistry | null = null;
  private defaultModelId: string | null = null;

  /** Set the AI adapter registry for AI-powered sync enhancements (classification, tagging). */
  setAdapterRegistry(registry: AdapterRegistry, defaultModelId?: string): void {
    this.adapterRegistry = registry;
    this.defaultModelId = defaultModelId ?? null;
  }

  getEmailAccounts(): EmailAccountConfig[] {
    const accounts = dbOperations.getCollection<Record<string, unknown>>('inboxAccounts');
    return accounts
      .filter((a: Record<string, unknown>) => this.isEmailProvider(a.provider as string))
      .map((a: Record<string, unknown>) => a as unknown as EmailAccountConfig);
  }

  getEmailAccount(accountId: string): EmailAccountConfig | null {
    const accounts = this.getEmailAccounts();
    return accounts.find((a: EmailAccountConfig) => a.id === accountId) ?? null;
  }

  saveEmailAccount(config: EmailAccountConfig): void {
    const accounts = dbOperations.getCollection<Record<string, unknown>>('inboxAccounts');
    const existingIdx = accounts.findIndex((a: Record<string, unknown>) => a.id === config.id);
    if (existingIdx >= 0) {
      accounts[existingIdx] = config as unknown as Record<string, unknown>;
    } else {
      accounts.push(config as unknown as Record<string, unknown>);
    }
    this.persist('inboxAccounts');
  }

  async testConnection(config: Partial<EmailAccountConfig>): Promise<{ success: boolean; error?: string; folders?: string[] }> {
    return new Promise((resolve) => {
      const imapConfig: ImapConnectionConfig = {
        host: config.imapHost || '',
        port: config.imapPort || 993,
        user: config.imapUsername || config.email || '',
        password: config.imapPassword || '',
        tls: config.imapSecurity === 'ssl',
        tlsOptions: { rejectUnauthorized: false },
      };
      const imap = new Imap(imapConfig);
      const timeout = setTimeout(() => { imap.end(); resolve({ success: false, error: 'Connection timed out' }); }, 15000);
      imap.once('ready', () => {
        const folders: string[] = [];
        imap.getBoxes((err, boxes) => {
          if (err) { clearTimeout(timeout); imap.end(); resolve({ success: false, error: err.message }); return; }
          this.collectBoxes(boxes, folders);
          clearTimeout(timeout); imap.end();
          resolve({ success: true, folders });
        });
      });
      imap.once('error', (err: Error) => { clearTimeout(timeout); resolve({ success: false, error: err.message }); });
      imap.connect();
    });
  }

  private collectBoxes(boxes: Record<string, { delimiter?: string; children?: Record<string, unknown> }> | undefined, result: string[], prefix = ''): void {
    if (!boxes) return;
    for (const [name, box] of Object.entries(boxes)) {
      const fullName = prefix ? `${prefix}${box.delimiter || '/'}${name}` : name;
      result.push(fullName);
      if (box.children) this.collectBoxes(boxes, result, fullName);
    }
  }

  async syncAccount(accountId: string, folder: string = 'INBOX', limit: number = 100): Promise<SyncResult> {
    const account = this.getEmailAccount(accountId);
    if (!account) {
      return { added: 0, updated: 0, errors: ['Account not found'], lastSyncAt: new Date().toISOString() };
    }
    return new Promise((resolve) => {
      const errors: string[] = [];
      let added = 0;
      let updated = 0;
      const imapConfig: ImapConnectionConfig = {
        host: account.imapHost, port: account.imapPort,
        user: account.imapUsername || account.email, password: account.imapPassword || '',
        tls: account.imapSecurity === 'ssl', tlsOptions: { rejectUnauthorized: false },
      };
      const imap = new Imap(imapConfig);
      const timeout = setTimeout(() => { imap.end(); errors.push('Sync timed out'); resolve({ added, updated, errors, lastSyncAt: new Date().toISOString() }); }, 60000);

      imap.once('ready', () => {
        imap.openBox(folder, false, (err) => {
          if (err) { clearTimeout(timeout); imap.end(); errors.push(`Open folder: ${err.message}`); resolve({ added, updated, errors, lastSyncAt: new Date().toISOString() }); return; }
          imap.search(['ALL'], (err, results) => {
            if (err) { clearTimeout(timeout); imap.end(); errors.push(`Search: ${err.message}`); resolve({ added, updated, errors, lastSyncAt: new Date().toISOString() }); return; }
            if (!results || results.length === 0) { clearTimeout(timeout); imap.end(); this.updateLastSync(accountId); resolve({ added: 0, updated: 0, errors: [], lastSyncAt: new Date().toISOString() }); return; }
            const uids = results.slice(-limit);
            const fetch = imap.seq.fetch(uids.join(','), { bodies: '', struct: true, markSeen: false });
            const messages: RawEmailMessage[] = [];
            const pending = new Set<string>();
            fetch.on('message', (msg, seqno) => {
              const uid = seqno.toString();
              pending.add(uid);
              let raw = '';
              msg.on('body', (stream) => { stream.on('data', (chunk) => { raw += chunk.toString('utf8'); }); });
              msg.once('attributes', (attrs) => { (msg as unknown as { _attrs: unknown })._attrs = attrs; });
              msg.once('end', () => {
                simpleParser(raw).then((parsed) => {
                  const attrs = (msg as unknown as { _attrs?: { uid?: number; flags?: string[]; date?: Date } })._attrs || {};
                  messages.push({
                    uid: String(attrs.uid || uid), messageId: parsed.messageId || uuidv4(),
                    from: this.formatAddress(parsed.from), to: this.formatAddress(parsed.to),
                    cc: parsed.cc ? this.formatAddress(parsed.cc) : undefined,
                    subject: parsed.subject || '(no subject)',
                    date: (attrs.date || parsed.date || new Date()).toISOString(),
                    body: parsed.text || '', bodyHtml: parsed.html || undefined, text: parsed.text || '',
                    flags: attrs.flags || [], threadId: parsed.inReplyTo || undefined,
                    attachments: (parsed.attachments || []).map((att) => ({
                      filename: att.filename || 'unnamed', size: att.size, mimeType: att.contentType,
                      contentId: att.contentId, inline: !!att.contentId,
                    })),
                    inReplyTo: Array.isArray(parsed.inReplyTo) ? parsed.inReplyTo[0] : (parsed.inReplyTo || undefined), references: Array.isArray(parsed.references) ? parsed.references : (parsed.references ? [parsed.references] : []),
                  });
                  pending.delete(uid);
                  if (pending.size === 0) {
                    const result = this.processFetchedMessages(accountId, folder, messages);
                    added = result.added; updated = result.updated;
                    clearTimeout(timeout); imap.end(); this.updateLastSync(accountId);
                    resolve({ added, updated, errors, lastSyncAt: new Date().toISOString() });
                  }
                }).catch((parseErr) => {
                  errors.push(`Parse: ${parseErr.message}`); pending.delete(uid);
                  if (pending.size === 0) { clearTimeout(timeout); imap.end(); resolve({ added, updated, errors, lastSyncAt: new Date().toISOString() }); }
                });
              });
            });
            fetch.once('error', (fetchErr) => { errors.push(`Fetch: ${fetchErr.message}`); });
            fetch.once('end', () => { if (messages.length === 0 && pending.size === 0) { clearTimeout(timeout); imap.end(); this.updateLastSync(accountId); resolve({ added: 0, updated: 0, errors, lastSyncAt: new Date().toISOString() }); } });
          });
        });
      });
      imap.once('error', (err: Error) => { clearTimeout(timeout); errors.push(`IMAP: ${err.message}`); this.updateAccountError(accountId, err.message); resolve({ added, updated, errors, lastSyncAt: new Date().toISOString() }); });
      imap.connect();
    });
  }

  async syncAllAccounts(): Promise<Map<string, SyncResult>> {
    const accounts = this.getEmailAccounts().filter((a) => a.syncEnabled);
    const results = new Map<string, SyncResult>();
    for (const account of accounts) {
      const result = await this.syncAccount(account.id);
      results.set(account.id, result);
    }
    return results;
  }

  startPeriodicSync(accountId: string): void {
    const account = this.getEmailAccount(accountId);
    if (!account || !account.syncEnabled) return;
    this.stopPeriodicSync(accountId);
    const intervalMs = (account.syncIntervalMinutes || 5) * 60 * 1000;
    const timer = setInterval(() => { this.syncAccount(accountId).catch(() => {}); }, intervalMs);
    this.syncTimers.set(accountId, timer);
  }

  stopPeriodicSync(accountId: string): void {
    const timer = this.syncTimers.get(accountId);
    if (timer) { clearInterval(timer); this.syncTimers.delete(accountId); }
  }

  stopAllPeriodicSync(): void {
    for (const [, timer] of this.syncTimers) { clearInterval(timer); }
    this.syncTimers.clear();
  }

  // ── Private Helpers ──

  private isEmailProvider(provider: string): boolean {
    return ['email', 'gmail', 'apple-mail'].includes(provider);
  }

  private formatAddress(addr: unknown): string {
    if (!addr) return '';
    if (typeof addr === 'object' && addr !== null && 'text' in addr) return (addr as { text: string }).text;
    if (typeof addr === 'object' && addr !== null && 'value' in addr) {
      const val = (addr as { value: Array<{ name?: string; address?: string }> }).value;
      if (Array.isArray(val)) return val.map((v) => `${v.name ? v.name + ' ' : ''}<${v.address}>`).join(', ');
    }
    return String(addr);
  }

  private processFetchedMessages(accountId: string, folder: string, messages: RawEmailMessage[]): { added: number; updated: number } {
    const existingMessages = dbOperations.getCollection<Record<string, unknown>>('inboxMessages');
    let added = 0;
    let updated = 0;
    for (const raw of messages) {
      const existingIdx = existingMessages.findIndex((m: Record<string, unknown>) => m.providerUid === raw.uid && m.accountId === accountId);
      const inboxMsg: InboxMessage = {
        id: (existingMessages[existingIdx]?.id as string) || uuidv4(),
        accountId, provider: 'email', folder: this.mapImapFolder(folder),
        from: raw.from, to: raw.to, cc: raw.cc,
        subject: raw.subject, snippet: raw.text.slice(0, 200),
        body: raw.text, bodyHtml: raw.bodyHtml, threadId: raw.threadId,
        read: raw.flags.includes('\\Seen'), starred: raw.flags.includes('\\Flagged'),
        flagged: raw.flags.includes('\\Flagged'), answered: raw.flags.includes('\\Answered'),
        attachments: raw.attachments.length > 0 ? raw.attachments : undefined,
        providerMessageId: raw.messageId, providerUid: raw.uid,
        createdAt: raw.date, updatedAt: new Date().toISOString(),
      };
            if (existingIdx >= 0) { existingMessages[existingIdx] = inboxMsg as unknown as Record<string, unknown>; updated++; }
      else { existingMessages.push(inboxMsg as unknown as Record<string, unknown>); added++; }
    }
    this.persist('inboxMessages');

    // Fire-and-forget AI classification for newly added messages
    if (this.adapterRegistry && added > 0) {
      this.classifyNewMessages(accountId, messages).catch((e: unknown) => {
        console.warn('AI classification failed during sync:', e);
      });
    }

    return { added, updated };
  }

  /** Background classify newly synced messages with AI (tags, urgency, spam score). */
  private async classifyNewMessages(accountId: string, rawMessages: RawEmailMessage[]): Promise<void> {
    const { emailAIService } = await import('./EmailAIService.js');
    const messages = dbOperations.getCollection<Record<string, unknown>>('inboxMessages');
    for (const raw of rawMessages) {
      const msg = messages.find(
        (m: Record<string, unknown>) => m.providerUid === raw.uid && m.accountId === accountId
      );
      if (!msg || msg.aiTags) continue; // Skip already classified
      try {
        const classification = await emailAIService.classifyMessage(msg as unknown as InboxMessage);
        // Update the cached message (classifyMessage also caches, but be safe)
        msg.aiTags = JSON.stringify(classification.tags);
        msg.aiUrgency = classification.urgency;
        msg.spamScore = classification.spamScore;
      } catch {
        // Non-critical; continue
      }
    }
    this.persist('inboxMessages');
  }

  private mapImapFolder(imapFolder: string): InboxFolder {
    const lower = imapFolder.toLowerCase();
    if (lower.includes('sent')) return 'sent';
    if (lower.includes('draft')) return 'drafts';
    if (lower.includes('trash') || lower.includes('bin')) return 'trash';
    if (lower.includes('archive') || lower.includes('all mail')) return 'archive';
    if (lower.includes('spam') || lower.includes('junk')) return 'trash';
    if (lower.includes('starred') || lower.includes('flagged')) return 'starred';
    return 'inbox';
  }

  private updateLastSync(accountId: string): void {
    const accounts = dbOperations.getCollection<Record<string, unknown>>('inboxAccounts');
    const account = accounts.find((a: Record<string, unknown>) => a.id === accountId);
    if (account) { account.lastSyncAt = new Date().toISOString(); account.status = 'connected'; account.lastError = undefined; this.persist('inboxAccounts'); }
  }

  private updateAccountError(accountId: string, error: string): void {
    const accounts = dbOperations.getCollection<Record<string, unknown>>('inboxAccounts');
    const account = accounts.find((a: Record<string, unknown>) => a.id === accountId);
    if (account) { account.lastError = error; account.status = 'disconnected'; this.persist('inboxAccounts'); }
  }

  private persist(collectionName: CollectionName): void {
    // Re-set the collection to trigger saveDatabase internally
    const collection = dbOperations.getCollection(collectionName);
    dbOperations.setCollection(collectionName, collection);
  }
}

export const emailSyncService = new EmailSyncService();

/**
 * EmailSendService.ts
 *
 * SMTP-based email sending service.
 * Composes and sends emails via SMTP with SSL/STARTTLS support.
 */

import nodemailer from 'nodemailer';
import type { EmailAccountConfig, ComposeEmailRequest, ScheduledEmail } from '@lofiaistudio/shared';
import { dbOperations } from '../../db/index.js';
import { v4 as uuidv4 } from 'uuid';

type CollectionName = 'inboxAccounts' | 'inboxMessages' | 'scheduledEmails' | 'emailTags';

// ── Types ──

interface SendResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

// ── Service ──

class EmailSendService {
  /**
   * Send an email using the account's SMTP configuration.
   */
  async sendEmail(account: EmailAccountConfig, request: ComposeEmailRequest): Promise<SendResult> {
    try {
      const transporter = nodemailer.createTransport({
        host: account.smtpHost,
        port: account.smtpPort,
        secure: account.smtpSecurity === 'ssl',
        auth: {
          user: account.smtpUsername || account.email,
          pass: account.smtpPassword || '',
        },
        tls: account.smtpSecurity === 'none' ? { rejectUnauthorized: false } : undefined,
      });

      const info = await transporter.sendMail({
        from: account.email,
        to: request.to.join(', '),
        cc: request.cc?.join(', '),
        bcc: request.bcc?.join(', '),
        subject: request.subject,
        text: request.body,
        html: request.bodyHtml,
        attachments: request.attachments?.map((att: { filename: string; content: string; mimeType: string }) => ({
          filename: att.filename,
          content: Buffer.from(att.content, 'base64'),
          contentType: att.mimeType,
        })),
        inReplyTo: request.replyToMessageId,
        references: request.replyToMessageId ? [request.replyToMessageId] : undefined,
      });

      return { success: true, messageId: info.messageId };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  }

  /**
   * Schedule an email to be sent at a future time.
   */
  async scheduleEmail(accountId: string, request: ComposeEmailRequest, scheduledAt: string): Promise<ScheduledEmail> {
    const scheduled: ScheduledEmail = {
      id: uuidv4(),
      accountId,
      composeRequest: request,
      scheduledAt,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    const scheduledEmails = dbOperations.getCollection<Record<string, unknown>>('scheduledEmails');
    scheduledEmails.push(scheduled as unknown as Record<string, unknown>);
    dbOperations.setCollection('scheduledEmails' as CollectionName, dbOperations.getCollection('scheduledEmails' as CollectionName));

    return scheduled;
  }

  /**
   * Get all scheduled emails.
   */
  getScheduledEmails(): ScheduledEmail[] {
    return dbOperations.getCollection<Record<string, unknown>>('scheduledEmails') as unknown as ScheduledEmail[];
  }

  /**
   * Cancel a scheduled email.
   */
  cancelScheduledEmail(scheduledId: string): boolean {
    const scheduledEmails = dbOperations.getCollection<Record<string, unknown>>('scheduledEmails' as CollectionName);
    const filtered = scheduledEmails.filter((e: Record<string, unknown>) => e.id !== scheduledId);
    if (filtered.length !== scheduledEmails.length) {
      dbOperations.setCollection('scheduledEmails' as CollectionName, filtered);
      return true;
    }
    return false;
  }

  /**
   * Process due scheduled emails. Called by the scheduler.
   */
  async processDueScheduledEmails(accountResolver: (accountId: string) => EmailAccountConfig | null): Promise<number> {
    const now = new Date();
    const scheduledEmails = this.getScheduledEmails();
    let sent = 0;

    for (const scheduled of scheduledEmails) {
      if (scheduled.status !== 'pending') continue;
      if (new Date(scheduled.scheduledAt) > now) continue;

      const account = accountResolver(scheduled.accountId);
      if (!account) {
        scheduled.status = 'failed';
        scheduled.error = 'Account not found';
        continue;
      }

      const result = await this.sendEmail(account, scheduled.composeRequest);
      if (result.success) {
        scheduled.status = 'sent';
        scheduled.sentAt = new Date().toISOString();
        sent++;
      } else {
        scheduled.status = 'failed';
        scheduled.error = result.error;
      }
    }

    // Persist status updates
    const allScheduled = dbOperations.getCollection<Record<string, unknown>>('scheduledEmails');
    dbOperations.setCollection('scheduledEmails', allScheduled);

    return sent;
  }

  /**
   * Verify SMTP connection for an account.
   */
  async verifySmtpConnection(account: EmailAccountConfig): Promise<{ success: boolean; error?: string }> {
    try {
      const transporter = nodemailer.createTransport({
        host: account.smtpHost,
        port: account.smtpPort,
        secure: account.smtpSecurity === 'ssl',
        auth: {
          user: account.smtpUsername || account.email,
          pass: account.smtpPassword || '',
        },
        tls: account.smtpSecurity === 'none' ? { rejectUnauthorized: false } : undefined,
      });

      await transporter.verify();
      return { success: true };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  }
}

export const emailSendService = new EmailSendService();

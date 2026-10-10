/**
 * emailThreadParser.ts
 *
 * Parses an email body into a tree of reply turns.
 * Ported from Odysseus AI's email_thread_parser.py.
 */

import type { EmailThreadTurn } from './types/inbox.js';

// ── Regex Patterns ──

const WROTE =
  '(?:wrote|écrit|escribió|scrisse|schrieb|skrev|schreef|napisał|написал|napsal|написа|έγραψε|katselivat|napisao|написав|napisała|napisali|hat geschrieben|kirjoitti|написала|escreveu)';
const FROM = '(?:From|Från|Von|De|Da|От|Od|Van|差出人|发件人|寄件人|Lähettäjä|Avsender|Pošiljatelj|Frá)';
const SENT =
  '(?:Sent|Skickat|Gesendet|Envoy[ée]|Inviato|Enviado|Verzonden|Отправлено|Wysłane|Date|送信日時|发送时间|寄件日期|Sendt|Lähetetty|Tarih|Datum|Data)';
const SUBJ = '(?:Subject|Ämne|Betreff|Objet|Oggetto|Asunto|Onderwerp|Тема|Temat|件名|主题|主旨|Emne|Aihe|Konu)';
const TO = '(?:To|Till|An|À|A|Voor|Para|Naar|Кому|Do|宛先|收件人|Komu)';
const ORIG_MSG_RE = new RegExp(
  "(?:^|\\n)[\\s>]*[-_=]{3,}\\s*(?:Original\\s+Message|Forwarded\\s+message|Ursprüngliche\\s+Nachricht|Mensaje\\s+original|Messaggio\\s+originale|Message\\s+d'origine|Oorspronkelijk\\s+bericht|Original\\s+meddelande|原文|原始邮件|転送)\\s*[-_=]{3,}",
  'gi',
);
const WROTE_LINE_RE = new RegExp(`^\\s*On\\s.+?\\s${WROTE}\\s*:\\s*$`, 'gim');
const OUTLOOK_HDR_RE = new RegExp(`${FROM}\\s*:\\s*[^\\n]+\\s*\\n\\s*(?:.+\\n)?${SENT}\\s*:\\s*[^\\n]+\\s*\\n`, 'gi');

// ── Helpers ──

function stripHtmlTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ── Main Parser ──

export function parseEmailThread(body: string | undefined | null, isHtml: boolean = false): EmailThreadTurn[] {
  if (!body || !body.trim()) {
    return [{ level: 0, bodyHtml: '', bodyText: '', meta: null }];
  }
  const text = isHtml ? stripHtmlTags(body) : body;
  const html = isHtml ? body : text.replace(/\n/g, '<br>');
  const turns = splitByAttribution(text, html);
  if (turns.length <= 1 && isHtml) {
    const bqTurns = splitByBlockquotes(body);
    if (bqTurns.length > 1) return bqTurns;
  }
  if (turns.length <= 1 && !isHtml) {
    const qtTurns = splitByQuotePrefix(text);
    if (qtTurns.length > 1) return qtTurns;
  }
  return turns.length > 0 ? turns : [{ level: 0, bodyHtml: html, bodyText: text, meta: null }];
}

function splitByAttribution(text: string, html: string): EmailThreadTurn[] {
  const turns: EmailThreadTurn[] = [];
  const ranges: Array<{ start: number; end: number; meta: string }> = [];
  const lines = text.split('\n');
  let pos = 0;
  for (const line of lines) {
    const match = new RegExp(`^\\s*On\\s(.+?)\\s${WROTE}\\s*:\\s*$`, 'im').exec(line);
    if (match) {
      // Extract the meta portion (e.g., "John Doe <john@x.com>, Jun 5, 2024 at 10:30 AM")
      const raw = (match[1] ?? '').trim();
      const cleaned = cleanAttributionMeta(raw);
      ranges.push({ start: pos, end: pos + line.length, meta: cleaned || line.trim() });
    }
    pos += line.length + 1;
  }
  let omMatch;
  while ((omMatch = ORIG_MSG_RE.exec(text)) !== null) {
    ranges.push({ start: omMatch.index, end: omMatch.index + omMatch[0].length, meta: 'Original message' });
  }
  let ohMatch;
  while ((ohMatch = OUTLOOK_HDR_RE.exec(text)) !== null) {
    // Extract sender/date from Outlook headers
    const outlookMeta = extractOutlookMeta(ohMatch[0]);
    ranges.push({ start: ohMatch.index, end: ohMatch.index + ohMatch[0].length, meta: outlookMeta });
  }
  ranges.sort((a, b) => a.start - b.start);
  if (ranges.length === 0) return [{ level: 0, bodyHtml: html, bodyText: text, meta: null }];
  let level = 0;
  let lastEnd = 0;
  for (const range of ranges) {
    const turnText = text.slice(lastEnd, range.start).trim();
    if (turnText) turns.push({ level, bodyHtml: turnText.replace(/\n/g, '<br>'), bodyText: turnText, meta: null });
    level++;
    lastEnd = range.end;
  }
  const finalText = text.slice(lastEnd).trim();
  if (finalText) turns.push({ level, bodyHtml: finalText.replace(/\n/g, '<br>'), bodyText: finalText, meta: null });
  return turns.length > 0 ? turns : [{ level: 0, bodyHtml: html, bodyText: text, meta: null }];
}

/**
 * Clean up "On John Doe <john@example.com>, Jun 5, 2024 at 10:30 AM wrote:"
 * into a human-friendly meta like "John Doe · Jun 5, 2024"
 */
function cleanAttributionMeta(raw: string): string | null {
  // Remove the email address portion to get just the name and date
  const withAddr = raw.match(/^(.*?)\s*<[^>]+>,\s*(.+)$/);
  if (withAddr) {
    return `${(withAddr[1] ?? '').trim()} · ${(withAddr[2] ?? '').trim()}`;
  }
  // Just return the raw text trimmed if it looks meaningful
  return raw.split(',')[0]?.trim() && raw.length > 10 ? raw.trim() : null;
}

/**
 * Extract sender and date from Outlook-style forwarded message headers.
 */
function extractOutlookMeta(headerBlock: string): string {
  const fromMatch = headerBlock.match(new RegExp(`${FROM}\\s*:\\s*([^\\n]+)`, 'i'));
  const sentMatch = headerBlock.match(new RegExp(`${SENT}\\s*:\\s*([^\\n]+)`, 'i'));
  const from = fromMatch ? (fromMatch[1] ?? '').trim() : '';
  const sent = sentMatch ? (sentMatch[1] ?? '').trim() : '';
  if (from && sent) return `${from} · ${sent}`;
  if (from) return from;
  if (sent) return sent;
  return 'Original message';
}

function splitByBlockquotes(html: string): EmailThreadTurn[] {
  const turns: EmailThreadTurn[] = [];
  const bqRegex = /<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi;
  let match;
  let lastIndex = 0;
  let level = 0;

  while ((match = bqRegex.exec(html)) !== null) {
    const beforeBq = html.slice(lastIndex, match.index).trim();
    if (beforeBq) {
      turns.push({ level, bodyHtml: beforeBq, bodyText: stripHtmlTags(beforeBq), meta: null });
      level++;
    }
    const bqContent = (match[1] ?? '').trim();
    if (bqContent) {
      turns.push({ level, bodyHtml: bqContent, bodyText: stripHtmlTags(bqContent), meta: 'Quote level ' + level });
    }
    lastIndex = bqRegex.lastIndex;
  }

  const remaining = html.slice(lastIndex).trim();
  if (remaining) {
    turns.push({ level, bodyHtml: remaining, bodyText: stripHtmlTags(remaining), meta: null });
  }
  return turns;
}

function splitByQuotePrefix(text: string): EmailThreadTurn[] {
  const turns: EmailThreadTurn[] = [];
  const lines = text.split('\n');
  const levelLines = new Map<number, string[]>();
  let currentLevel = 0;
  let currentLines: string[] = [];

  for (const line of lines) {
    const quoteMatch = line.match(/^(>{0,})\s?(.*)/);
    const quoteLevel = quoteMatch ? quoteMatch[1]?.length || 0 : 0;
    const content = quoteMatch ? (quoteMatch[2] ?? line) : line;

    if (quoteLevel !== currentLevel) {
      if (currentLines.length > 0) {
        if (!levelLines.has(currentLevel)) levelLines.set(currentLevel, []);
        levelLines.get(currentLevel)!.push(...currentLines);
        currentLines = [];
      }
      currentLevel = quoteLevel;
    }
    currentLines.push(content);
  }

  if (currentLines.length > 0) {
    if (!levelLines.has(currentLevel)) levelLines.set(currentLevel, []);
    levelLines.get(currentLevel)!.push(...currentLines);
  }

  if (levelLines.size <= 1) {
    return [{ level: 0, bodyHtml: text.replace(/\n/g, '<br>'), bodyText: text, meta: null }];
  }

  const sortedLevels = Array.from(levelLines.keys()).sort((a, b) => a - b);
  for (const lvl of sortedLevels) {
    const lvlLines = levelLines.get(lvl)!;
    const turnText = lvlLines.join('\n').trim();
    if (turnText) {
      turns.push({
        level: lvl,
        bodyHtml: turnText.replace(/\n/g, '<br>'),
        bodyText: turnText,
        meta: lvl > 0 ? 'Quote level ' + lvl : null,
      });
    }
  }
  return turns.length > 0 ? turns : [{ level: 0, bodyHtml: text.replace(/\n/g, '<br>'), bodyText: text, meta: null }];
}

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FOLDER_LIMIT,
  DEFAULT_INBOX_LIMIT,
  INBOX_PATH,
  folderForMailbox,
  isMirrorMailbox,
  isSyncableFolder,
  mapImapFolder,
  planSyncFolders,
  preferredPathFor,
} from './imapFolders.js';

/**
 * Folder mapping is what decides whether a fetched message appears under
 * Inbox, Sent, Drafts, Archive or Trash — including for providers whose names
 * for those folders share no words with ours.
 */
describe('mapImapFolder', () => {
  it('maps the names the big providers actually use', () => {
    expect(mapImapFolder('INBOX')).toBe('inbox');
    // Exchange / Outlook
    expect(mapImapFolder('Sent Items')).toBe('sent');
    expect(mapImapFolder('Deleted Items')).toBe('trash');
    expect(mapImapFolder('Junk Email')).toBe('trash');
    expect(mapImapFolder('Archive')).toBe('archive');
    // Gmail
    expect(mapImapFolder('[Gmail]/Sent Mail')).toBe('sent');
    expect(mapImapFolder('[Gmail]/All Mail')).toBe('archive');
    expect(mapImapFolder('[Gmail]/Drafts')).toBe('drafts');
    expect(mapImapFolder('[Gmail]/Starred')).toBe('starred');
    expect(mapImapFolder('[Gmail]/Trash')).toBe('trash');
    // Generic / self-hosted
    expect(mapImapFolder('Drafts')).toBe('drafts');
    expect(mapImapFolder('INBOX.Sent')).toBe('sent');
    expect(mapImapFolder('INBOX.Trash')).toBe('trash');
    expect(mapImapFolder('Spam')).toBe('trash');
  });

  it('falls back to inbox instead of inventing a folder', () => {
    expect(mapImapFolder('Work')).toBe('inbox');
    expect(mapImapFolder('Notes')).toBe('inbox');
    expect(mapImapFolder('')).toBe('inbox');
  });
});

describe('folderForMailbox / isMirrorMailbox', () => {
  it('trusts an advertised SPECIAL-USE role over the folder name', () => {
    // A localized name we could never match by string.
    expect(folderForMailbox({ path: 'Gesendet', specialUse: '\\Sent' })).toBe('sent');
    expect(folderForMailbox({ path: 'Spamverdacht', specialUse: '\\Junk' })).toBe('trash');
    // The name is still the fallback when nothing is advertised.
    expect(folderForMailbox({ path: 'Gesendet' })).toBe('inbox');
  });

  it('recognises the all-mail mirror by attribute or by name', () => {
    expect(isMirrorMailbox({ path: '[Gmail]/All Mail' })).toBe(true);
    expect(isMirrorMailbox({ path: 'Alle Nachrichten', specialUse: '\\All' })).toBe(true);
    expect(isMirrorMailbox({ path: 'Archive' })).toBe(false);
  });

  it('never offers a mirror as something to sync', () => {
    expect(isSyncableFolder({ path: '[Gmail]/All Mail', specialUse: '\\All' })).toBe(false);
    expect(isSyncableFolder({ path: 'Archive', specialUse: '\\Archive' })).toBe(true);
    expect(isSyncableFolder({ path: 'Work/Invoices' })).toBe(false);
  });
});

describe('isSyncableFolder', () => {
  it('accepts the inbox and real special folders, and rejects the rest', () => {
    expect(isSyncableFolder({ path: 'INBOX' })).toBe(true);
    expect(isSyncableFolder({ path: 'Sent Items' })).toBe(true);
    expect(isSyncableFolder({ path: 'Drafts' })).toBe(true);
    // A subfolder that maps to inbox is not a second inbox.
    expect(isSyncableFolder({ path: 'Work/Invoices' })).toBe(false);
    expect(isSyncableFolder({ path: 'Conversation History' })).toBe(false);
  });
});

describe('planSyncFolders', () => {
  it('always starts at the inbox and pulls each special folder once', () => {
    const targets = planSyncFolders([
      'INBOX',
      'Drafts',
      'Sent Items',
      'Archive',
      'Deleted Items',
      'Conversation History',
    ]);

    expect(targets).toEqual([
      { path: 'INBOX', folder: 'inbox', limit: DEFAULT_INBOX_LIMIT },
      { path: 'Sent Items', folder: 'sent', limit: DEFAULT_FOLDER_LIMIT },
      { path: 'Drafts', folder: 'drafts', limit: DEFAULT_FOLDER_LIMIT },
      { path: 'Archive', folder: 'archive', limit: DEFAULT_FOLDER_LIMIT },
      { path: 'Deleted Items', folder: 'trash', limit: DEFAULT_FOLDER_LIMIT },
    ]);
  });

  it('never treats a starred folder as a sync target', () => {
    const targets = planSyncFolders([
      'INBOX',
      { path: '[Gmail]/Starred', specialUse: '\\Flagged' },
      { path: '[Gmail]/Sent Mail', specialUse: '\\Sent' },
    ]);

    expect(targets.map((target) => target.folder)).toEqual(['inbox', 'sent']);
  });

  it('skips the all-mail mirror instead of storing every message twice', () => {
    const targets = planSyncFolders([
      'INBOX',
      { path: '[Gmail]/All Mail', specialUse: '\\All' },
      { path: '[Gmail]/Trash', specialUse: '\\Trash' },
    ]);

    expect(targets.map((target) => target.path)).toEqual(['INBOX', '[Gmail]/Trash']);
  });

  it('keeps only the first mailbox for a folder, and the inbox even when unlisted', () => {
    const targets = planSyncFolders(['Sent', 'Sent Items', 'INBOX.Sent']);

    expect(targets.map((target) => target.path)).toEqual(['INBOX', 'Sent']);
  });

  it('syncs the inbox alone when nothing else is discoverable', () => {
    expect(planSyncFolders([])).toEqual([{ path: INBOX_PATH, folder: 'inbox', limit: DEFAULT_INBOX_LIMIT }]);
  });

  it('honours per-pass limits', () => {
    const targets = planSyncFolders(['INBOX', 'Drafts'], { inbox: 5, other: 2 });

    expect(targets).toEqual([
      { path: 'INBOX', folder: 'inbox', limit: 5 },
      { path: 'Drafts', folder: 'drafts', limit: 2 },
    ]);
  });
});

describe('preferredPathFor', () => {
  it('resolves a folder action to the mailbox the server actually exposes', () => {
    const paths = ['INBOX', '[Gmail]/Sent Mail', '[Gmail]/Trash'];

    expect(preferredPathFor('inbox', paths)).toBe('INBOX');
    expect(preferredPathFor('sent', paths)).toBe('[Gmail]/Sent Mail');
    expect(preferredPathFor('trash', paths)).toBe('[Gmail]/Trash');
    expect(preferredPathFor('archive', paths)).toBeUndefined();
  });

  it('treats starred as a flag rather than a destination', () => {
    expect(preferredPathFor('starred', ['INBOX', '[Gmail]/Starred'])).toBe('[Gmail]/Starred');
    expect(preferredPathFor('starred', ['INBOX'])).toBeUndefined();
  });
});

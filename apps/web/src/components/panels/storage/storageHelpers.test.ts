import { describe, expect, it } from 'vitest';
import type { StorageFileInfo } from '@lofiaistudio/shared';
import {
  breadcrumbsFor,
  bytesCaption,
  capabilitiesFor,
  categoryLabel,
  fileTypeLabel,
  folderCaption,
  folderStats,
  formatFileDate,
  matchesSearch,
  sourcesCaption,
  statsBySource,
  storageFileUrl,
  visibleFiles,
} from './storageHelpers';

/** A file entry with the fields the helpers read; overrides set what a case is about. */
function file(overrides: Partial<StorageFileInfo> & { name: string }): StorageFileInfo {
  return {
    path: `/root/${overrides.name}`,
    relativePath: overrides.name,
    size: 1024,
    modifiedAt: '2026-05-01T10:00:00.000Z',
    type: 'file',
    extension: overrides.name.includes('.') ? `.${overrides.name.split('.').pop()}` : '',
    mimeCategory: 'other',
    ...overrides,
  };
}

const folder = (name: string): StorageFileInfo =>
  file({ name, type: 'directory', extension: '', size: 0, path: `/root/${name}`, relativePath: name });

describe('breadcrumbsFor', () => {
  it('builds one crumb per segment, each with the path that reaches it', () => {
    expect(breadcrumbsFor('images/2026/may')).toEqual([
      { label: 'images', path: 'images' },
      { label: '2026', path: 'images/2026' },
      { label: 'may', path: 'images/2026/may' },
    ]);
  });

  it('is empty at the root', () => {
    expect(breadcrumbsFor('')).toEqual([]);
  });
});

describe('matchesSearch', () => {
  it('matches on the name, case-insensitively', () => {
    expect(matchesSearch(file({ name: 'Flux_Output.PNG' }), 'flux')).toBe(true);
  });

  it('matches on the extension', () => {
    expect(matchesSearch(file({ name: 'render.glb', extension: '.glb' }), '.glb')).toBe(true);
  });

  it('treats an empty term as "match everything"', () => {
    expect(matchesSearch(file({ name: 'anything' }), '   ')).toBe(true);
  });

  it('does not match a term the name and extension do not contain', () => {
    expect(matchesSearch(file({ name: 'render.glb', extension: '.glb' }), 'zzz')).toBe(false);
  });
});

describe('visibleFiles', () => {
  const files = [
    folder('images'),
    file({ name: 'a.png', extension: '.png', mimeCategory: 'image', modifiedAt: '2026-01-01T00:00:00.000Z' }),
    file({ name: 'b.glb', extension: '.glb', mimeCategory: 'model3d', modifiedAt: '2026-03-01T00:00:00.000Z' }),
    file({ name: 'c.bin', extension: '.bin', mimeCategory: 'other', modifiedAt: '2026-02-01T00:00:00.000Z' }),
  ];

  it('keeps directories whatever the category pill says', () => {
    const result = visibleFiles(files, 'image', '', 'name-asc');
    expect(result.map((entry) => entry.name)).toEqual(['images', 'a.png']);
  });

  it('filters to a real category, including other', () => {
    expect(visibleFiles(files, 'other', '', 'name-asc').map((entry) => entry.name)).toEqual(['images', 'c.bin']);
  });

  it('sorts by modified date, newest first by default', () => {
    expect(visibleFiles(files, 'all', '', 'date-desc').map((entry) => entry.name)).toEqual([
      'images',
      'b.glb',
      'c.bin',
      'a.png',
    ]);
  });

  it('sorts by size', () => {
    const sized = [file({ name: 'small.txt', size: 10 }), file({ name: 'big.txt', size: 900 })];
    expect(visibleFiles(sized, 'all', '', 'size-desc').map((entry) => entry.name)).toEqual(['big.txt', 'small.txt']);
  });

  it('sorts oldest first when asked', () => {
    expect(visibleFiles(files, 'all', '', 'date-asc').map((entry) => entry.name)).toEqual([
      'images',
      'a.png',
      'c.bin',
      'b.glb',
    ]);
  });

  it('keeps directories first even when sorting by size', () => {
    const result = visibleFiles(
      [file({ name: 'big.bin', size: 5_000_000 }), folder('z-folder')],
      'all',
      '',
      'size-desc',
    );
    expect(result[0]?.name).toBe('z-folder');
  });

  it('applies the search on top of the category filter', () => {
    expect(visibleFiles(files, 'all', 'glb', 'name-asc').map((entry) => entry.name)).toEqual(['b.glb']);
  });
});

describe('folderStats', () => {
  it('counts files, directories and file bytes only', () => {
    const stats = folderStats([
      folder('images'),
      file({ name: 'a.png', size: 100 }),
      file({ name: 'b.png', size: 200 }),
    ]);
    expect(stats).toEqual({ files: 2, directories: 1, bytes: 300 });
  });

  it('is all zeros for an empty folder', () => {
    expect(folderStats([])).toEqual({ files: 0, directories: 0, bytes: 0 });
  });
});

describe('storageFileUrl', () => {
  it('returns the server-provided URL when there is one', () => {
    expect(storageFileUrl(file({ name: 'a.png', mediaUrl: '/api/files/lofiaistudio/a.png' }))).toBe(
      '/api/files/lofiaistudio/a.png',
    );
  });

  it('returns an empty string when the server did not offer one', () => {
    expect(storageFileUrl(file({ name: 'a.png' }))).toBe('');
  });
});

describe('capabilitiesFor', () => {
  it('lets a folder be opened and nothing else', () => {
    expect(capabilitiesFor(folder('images'))).toEqual({ openFolder: true, inspect: false, download: false });
  });

  it('offers the panel that owns the media type', () => {
    expect(capabilitiesFor(file({ name: 'a.png', mimeCategory: 'image' })).handoff).toEqual({
      view: 'image',
      label: 'Image Studio',
    });
    expect(capabilitiesFor(file({ name: 'a.glb', mimeCategory: 'model3d' })).handoff?.view).toBe('3d');
    expect(capabilitiesFor(file({ name: 'a.mp4', mimeCategory: 'video' })).handoff?.view).toBe('video');
  });

  it('offers no handoff for audio, which has no router-state contract', () => {
    const capabilities = capabilitiesFor(file({ name: 'a.wav', mimeCategory: 'audio' }));
    expect(capabilities.handoff).toBeUndefined();
    expect(capabilities.download).toBe(true);
  });
});

describe('labels and captions', () => {
  it('labels a file with its extension and size', () => {
    expect(fileTypeLabel(file({ name: 'a.png', extension: '.png' }), '4.6 MB')).toBe('PNG · 4.6 MB');
  });

  it('labels a folder as DIR', () => {
    expect(fileTypeLabel(folder('images'), '0 B')).toBe('DIR');
  });

  it('falls back to the size when a file has no extension', () => {
    expect(fileTypeLabel(file({ name: 'LICENSE', extension: '' }), '1 KB')).toBe('1 KB');
  });

  it('lower-cases the category label for prose', () => {
    expect(categoryLabel('model3d')).toBe('3d');
  });

  it('formats a date, and says so when the timestamp is unparseable', () => {
    expect(formatFileDate('not-a-date')).toBe('—');
    expect(formatFileDate('2026-05-01T10:00:00.000Z')).not.toBe('—');
  });

  it('reports an unreadable folder and a truncated walk differently', () => {
    expect(bytesCaption(undefined, '1 GB')).toBe('Reading…');
    expect(
      bytesCaption(
        { id: 'a', label: 'A', path: '/a', exists: false, files: 0, directories: 0, bytes: 0, truncated: false },
        '1 GB',
      ),
    ).toBe('Directory not found');
    expect(
      bytesCaption(
        { id: 'a', label: 'A', path: '/a', exists: true, files: 3, directories: 0, bytes: 10, truncated: true },
        '1 GB',
      ),
    ).toContain('stopped at its cap');
  });

  it('names the sources whose directory is missing', () => {
    expect(
      sourcesCaption([
        { id: 'a', label: 'Outputs', path: '/a', exists: true },
        { id: 'b', label: 'ComfyUI Outputs', path: '/b', exists: false },
      ]),
    ).toContain('ComfyUI Outputs');
    expect(sourcesCaption([{ id: 'a', label: 'Outputs', path: '/a', exists: true }])).toContain('Every configured');
  });

  it('summarises a folder, and says "no items" for an empty one', () => {
    expect(folderCaption({ files: 2, directories: 1, bytes: 0 })).toBe('2 files · 1 folder');
    expect(folderCaption({ files: 0, directories: 0, bytes: 0 })).toBe('no items');
  });
});

describe('statsBySource', () => {
  it('indexes the totals by id, and tolerates an absent read', () => {
    const entry = {
      id: 'a',
      label: 'A',
      path: '/a',
      exists: true,
      files: 1,
      directories: 0,
      bytes: 5,
      truncated: false,
    };
    expect(statsBySource([entry]).a?.files).toBe(1);
    expect(statsBySource(undefined)).toEqual({});
  });
});

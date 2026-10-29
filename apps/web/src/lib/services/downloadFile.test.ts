import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadBlob } from './downloadFile';

/**
 * The one download helper.
 *
 * Both the Activity export and the Dashboard's CSV go through it, so what is pinned is the browser
 * lifecycle rather than the caller: a Blob of the right type, an object URL that is revoked, and an
 * anchor that is attached before it clicks (Safari ignores a detached one) and removed after.
 */
let revoked: string[];
let clicked: Array<{ href: string; download: string; attached: boolean }>;

beforeEach(() => {
  revoked = [];
  clicked = [];
  URL.createObjectURL = vi.fn(() => 'blob:download-1') as never;
  URL.revokeObjectURL = vi.fn((url: string) => void revoked.push(url)) as never;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({
      href: this.href,
      download: this.download,
      attached: this.isConnected,
    });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('downloadBlob', () => {
  it('clicks an attached anchor and revokes the URL afterwards', () => {
    downloadBlob('a,b\n1,2', 'text/csv', 'usage.csv');

    expect(clicked).toEqual([{ href: 'blob:download-1', download: 'usage.csv', attached: true }]);
    expect(revoked).toEqual(['blob:download-1']);
  });

  it('leaves no anchor behind in the document', () => {
    downloadBlob('{}', 'application/json', 'meta.json');

    expect(document.querySelectorAll('a')).toHaveLength(0);
  });
});

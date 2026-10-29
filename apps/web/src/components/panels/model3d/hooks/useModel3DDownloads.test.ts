import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { batchDownloadModel3Ds, downloadModel3D } from './useModel3DDownloads';

/**
 * The 3D panel's downloads.
 *
 * The extension follows the mesh's own format — a GLB saved as `.glb` is what a slicer or a viewer
 * will open, and naming every export `.obj` was the sort of thing only noticed after a download.
 */
let clicked: Array<{ href: string; download: string }>;

beforeEach(() => {
  clicked = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.href, download: this.download });
  });
});

afterEach(() => vi.restoreAllMocks());

describe('downloadModel3D', () => {
  it('downloads the URL under the given name', () => {
    downloadModel3D('blob:mesh-1', 'thing.glb');

    expect(clicked).toEqual([{ href: 'blob:mesh-1', download: 'thing.glb' }]);
  });
});

describe('batchDownloadModel3Ds', () => {
  it('follows each mesh\u2019s format and skips a mesh with no URL', () => {
    batchDownloadModel3Ds([
      { id: 'abcdef12345', prompt: 'A brass lantern', url: 'blob:1', params: { format: 'glb' } },
      { id: 'ffffffff999', prompt: 'A stone urn', url: 'blob:2', params: { format: 'obj' } },
      { id: 'eeeeeeee111', prompt: 'Not ready', url: '', params: {} },
    ]);

    expect(clicked).toEqual([
      { href: 'blob:1', download: 'a-brass-lantern-abcdef12.glb' },
      { href: 'blob:2', download: 'a-stone-urn-ffffffff.obj' },
    ]);
  });

  it('defaults to glb when the params carry no format', async () => {
    await batchDownloadModel3Ds([{ id: 'abcdef12345', prompt: 'Plain', url: 'blob:1' }]);

    expect(clicked[0]?.download).toBe('plain-abcdef12.glb');
  });

  it('reports the batch size with the singular spelled right', async () => {
    const pushToast = vi.fn();

    await batchDownloadModel3Ds([{ id: 'a1', prompt: 'x', url: 'blob:1' }], pushToast);
    expect(pushToast).toHaveBeenCalledWith('Downloading 1 model');

    await batchDownloadModel3Ds(
      [
        { id: 'a1', prompt: 'x', url: 'blob:1' },
        { id: 'a2', prompt: 'y', url: 'blob:2' },
      ],
      pushToast,
    );
    expect(pushToast).toHaveBeenLastCalledWith('Downloading 2 models');
  });

  it('does nothing at all for an empty selection', async () => {
    const pushToast = vi.fn();

    await batchDownloadModel3Ds([], pushToast);

    expect(clicked).toEqual([]);
    expect(pushToast).not.toHaveBeenCalled();
  });
});

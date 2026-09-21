import { describe, expect, it } from 'vitest';
import { classifyComfyOutputs, isVideoAsset, VIDEO_ASSET_EXTENSIONS } from './comfyOutputs.js';

const asset = (filename: string) => ({ filename, subfolder: '', type: 'output' });

/**
 * ComfyUI's core `SaveVideo`/`SaveWEBM` nodes report through `ui.PreviewVideo`,
 * which serializes as `{ images: [...], animated: (True,) }` — the clip is an
 * "image" asset, so classification has to key off the extension.
 */
describe('classifyComfyOutputs', () => {
  it('routes core SaveVideo output (PreviewVideo → images) into videos', () => {
    const { images, videos } = classifyComfyOutputs([
      { images: [asset('LoFi_AI_Studio_00001_.mp4')], animated: [true] },
    ]);

    expect(videos.map((v) => v.filename)).toEqual(['LoFi_AI_Studio_00001_.mp4']);
    expect(images).toEqual([]);
  });

  it('keeps still images in the image bucket', () => {
    const { images, videos } = classifyComfyOutputs([
      { images: [asset('LoFi_AI_Studio_00007_.png')], animated: [false] },
    ]);

    expect(images.map((i) => i.filename)).toEqual(['LoFi_AI_Studio_00007_.png']);
    expect(videos).toEqual([]);
  });

  it('splits a mixed batch without reordering either bucket', () => {
    const { images, videos } = classifyComfyOutputs([
      { images: [asset('frame_00001.png'), asset('clip_00002.webm'), asset('frame_00003.png')] },
    ]);

    expect(images.map((i) => i.filename)).toEqual(['frame_00001.png', 'frame_00003.png']);
    expect(videos.map((v) => v.filename)).toEqual(['clip_00002.webm']);
  });

  it('collects dedicated videos/gifs keys used by custom video packs', () => {
    const { videos } = classifyComfyOutputs([
      { gifs: [asset('LoFi_AI_Studio_00009.gif')] },
      { videos: [asset('render_00010.mp4')] },
    ]);

    expect(videos.map((v) => v.filename)).toEqual([
      'LoFi_AI_Studio_00009.gif',
      'render_00010.mp4',
    ]);
  });

  it('collects 3D assets from meshes, glbs, and the newer 3d key', () => {
    const { models, images, videos } = classifyComfyOutputs([
      { meshes: [asset('mesh_00001.glb')] },
      { glbs: [asset('mesh_00002.glb')] },
      { '3d': [asset('mesh_00003.glb')] },
    ]);

    expect(models.map((m) => m.filename)).toEqual([
      'mesh_00001.glb',
      'mesh_00002.glb',
      'mesh_00003.glb',
    ]);
    expect(images).toEqual([]);
    expect(videos).toEqual([]);
  });

  it('ignores nodes that produced nothing consumable', () => {
    const { images, videos, models } = classifyComfyOutputs([{ text: 'hello' }, {}, { audio: {} }]);

    expect(images).toEqual([]);
    expect(videos).toEqual([]);
    expect(models).toEqual([]);
  });
});

describe('isVideoAsset', () => {
  it('recognises every declared video extension, case-insensitively', () => {
    for (const ext of VIDEO_ASSET_EXTENSIONS) {
      expect(isVideoAsset({ filename: `clip${ext.toUpperCase()}` })).toBe(true);
    }
  });

  it('treats stills and extension-less names as images', () => {
    expect(isVideoAsset({ filename: 'still.png' })).toBe(false);
    expect(isVideoAsset({ filename: 'noextension' })).toBe(false);
  });
});

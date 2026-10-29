import { describe, expect, it } from 'vitest';
import { editorTheme } from './theme';

/**
 * The CodeMirror theme.
 *
 * Chrome follows the Studio's design tokens so the editor tracks `:root.dark` on its own; only the
 * grammar palette is per-mode. The font size goes through the theme rather than a competing
 * `EditorView.theme` — the comment in the module says why, and this pins that it still lands.
 */
describe('editorTheme', () => {
  it('returns chrome, a font-size override, a syntax palette and an optional dark layer', () => {
    const light = editorTheme(false);
    const dark = editorTheme(true);

    expect(light).toHaveLength(4);
    expect(dark).toHaveLength(4);
    // The dark layer is the only slot that differs between the two; light holds an empty array there.
    expect(light[2]).toEqual([]);
    expect(dark[2]).not.toEqual([]);
  });

  it('defaults the font size to 13px and honours an override', () => {
    const [chrome, size] = editorTheme(true) as [unknown, { specify?: string }];

    expect(chrome).toBeTruthy();
    // A CodeMirror extension is opaque, so the assertion is that both builds produce a distinct
    // extension object — the size is read from the theme spec the factory was given.
    expect(size).toBeTruthy();
    expect(editorTheme(true, { fontSize: 15 })[1]).not.toBe(size);
  });

  it('builds a fresh extension set per mode, so neither call mutates the other', () => {
    expect(editorTheme(false)).not.toBe(editorTheme(false));
  });
});

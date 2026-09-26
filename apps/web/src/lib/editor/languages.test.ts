import { describe, expect, it } from 'vitest';
import { languageIdForPath, languageLabelForPath } from './languages';

describe('languageIdForPath', () => {
  it('maps workspace extensions onto the shared language ids', () => {
    expect(languageIdForPath('src/main.ts')).toBe('typescript');
    expect(languageIdForPath('src/App.tsx')).toBe('typescript');
    expect(languageIdForPath('src/index.js')).toBe('javascript');
    expect(languageIdForPath('src/index.jsx')).toBe('javascript');
    expect(languageIdForPath('package.json')).toBe('json');
    expect(languageIdForPath('styles/site.css')).toBe('css');
    expect(languageIdForPath('public/index.html')).toBe('html');
    expect(languageIdForPath('scripts/train.py')).toBe('python');
    expect(languageIdForPath('README.md')).toBe('markdown');
    expect(languageIdForPath('config.yml')).toBe('yaml');
  });

  it('falls back to plain text for extension-less and unknown files', () => {
    expect(languageIdForPath('Dockerfile')).toBeNull();
    expect(languageIdForPath('notes.unknownext')).toBeNull();
  });

  it('reports plain text for grammars the editor does not bundle', () => {
    // `langForPath` knows these, but there is no CodeMirror loader for them yet.
    expect(languageIdForPath('src/main.rs')).toBeNull();
    expect(languageLabelForPath('scripts/deploy.sh')).toBe('plain text');
  });

  it('exposes a readable label for the status bar', () => {
    expect(languageLabelForPath('src/main.ts')).toBe('typescript');
    expect(languageLabelForPath('Dockerfile')).toBe('plain text');
  });
});

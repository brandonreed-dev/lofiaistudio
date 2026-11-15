import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundleDir, DEFAULT_PORT, licenseFile, portFrom, serverEntry, webDir } from './paths';

describe('portFrom', () => {
  it('defaults when PORT is unset or blank', () => {
    expect(portFrom({})).toBe(DEFAULT_PORT);
    expect(portFrom({ PORT: '   ' })).toBe(DEFAULT_PORT);
  });

  it('parses a valid PORT', () => {
    expect(portFrom({ PORT: '4567' })).toBe(4567);
  });

  it('falls back for a non-numeric or out-of-range PORT', () => {
    expect(portFrom({ PORT: 'abc' })).toBe(DEFAULT_PORT);
    expect(portFrom({ PORT: '0' })).toBe(DEFAULT_PORT);
    expect(portFrom({ PORT: '99999' })).toBe(DEFAULT_PORT);
    expect(portFrom({ PORT: '12.5' })).toBe(DEFAULT_PORT);
  });
});

describe('serverEntry', () => {
  it('resolves the monorepo server from the desktop module directory', () => {
    const entry = serverEntry(join('repo', 'apps', 'desktop', 'dist'));
    // Two hops up from apps/desktop/dist reaches apps/, then server/dist/index.js.
    expect(entry.endsWith(join('repo', 'apps', 'server', 'dist', 'index.js'))).toBe(true);
  });

  it('resolves the packaged layout from the resources path', () => {
    expect(serverEntry('/x', '/resources')).toBe(join('/resources', 'server', 'dist', 'index.js'));
  });
});

describe('webDir / bundleDir / licenseFile', () => {
  it('are undefined in dev (the server resolves them itself)', () => {
    expect(webDir()).toBeUndefined();
    expect(bundleDir()).toBeUndefined();
    expect(licenseFile()).toBeUndefined();
  });

  it('point into the resources path when packaged', () => {
    expect(webDir('/resources')).toBe(join('/resources', 'web', 'dist'));
    expect(bundleDir('/resources')).toBe(join('/resources', 'defaults'));
    expect(licenseFile('/resources')).toBe(join('/resources', 'LICENSE'));
  });
});

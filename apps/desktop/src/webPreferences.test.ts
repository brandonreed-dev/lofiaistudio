import { describe, expect, it } from 'vitest';
import { webPreferences } from './webPreferences';

describe('webPreferences', () => {
  it('hardens the renderer: isolated, sandboxed, no Node integration', () => {
    expect(webPreferences()).toMatchObject({
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
    });
  });

  it('passes the preload path through when given one', () => {
    expect(webPreferences('/app/preload.js')).toMatchObject({ preload: '/app/preload.js' });
  });

  it('omits the preload key when none is given', () => {
    expect(webPreferences()).not.toHaveProperty('preload');
  });
});

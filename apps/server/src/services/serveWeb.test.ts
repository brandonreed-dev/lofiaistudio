import express from 'express';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WEB_CSP, WEB_DIR_ENV, serveWeb, webDistDir } from './serveWeb.js';

describe('serveWeb', () => {
  const tempDirs: string[] = [];
  let webDir: string;

  beforeAll(() => {
    webDir = mkdtempSync(join(tmpdir(), 'lofi-web-serve-'));
    tempDirs.push(webDir);
    mkdirSync(join(webDir, 'assets'));
    writeFileSync(join(webDir, 'index.html'), '<!doctype html><html><body>Studio</body></html>');
    writeFileSync(join(webDir, 'assets', 'app.js'), 'console.log("built");');
    process.env[WEB_DIR_ENV] = webDir;
  });

  afterAll(() => {
    delete process.env[WEB_DIR_ENV];
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
  });

  function buildApp(): express.Express {
    const app = express();
    app.get('/health', (_req, res) => res.json({ status: 'ok' }));
    app.use('/api', (_req, res) => res.status(404).json({ success: false, error: 'api 404' }));
    serveWeb(app);
    return app;
  }

  it('resolves the configured web dir lazily', () => {
    expect(webDistDir()).toBe(webDir);
  });

  it('serves the document at / with the strict CSP header', async () => {
    const res = await request(buildApp()).get('/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.headers['content-security-policy']).toBe(WEB_CSP);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.text).toContain('Studio');
  });

  it('serves the document for a client route (SPA fallback)', async () => {
    const res = await request(buildApp()).get('/dashboard');
    expect(res.status).toBe(200);
    expect(res.headers['content-security-policy']).toBe(WEB_CSP);
  });

  it('serves built assets without a CSP header', async () => {
    const res = await request(buildApp()).get('/assets/app.js');
    expect(res.status).toBe(200);
    expect(res.text).toContain('console.log');
    expect(res.headers['content-security-policy']).toBeUndefined();
  });

  it('does not shadow the API router', async () => {
    const res = await request(buildApp()).get('/api/unknown');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('api 404');
  });

  it('does not answer a missing asset (extensioned path) with the document', async () => {
    const res = await request(buildApp()).get('/missing.png');
    expect(res.status).toBe(404);
  });

  it('leaves /health alone', async () => {
    const res = await request(buildApp()).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});

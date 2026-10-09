import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLogger, createRootLogger, httpLogger, REDACTED } from './logger.js';

/**
 * Structured logging.
 *
 * The properties worth pinning are the ones that are easy to lose later: every line
 * is JSON with a component field, credentials are censored wherever they appear in a
 * logged object, and request logs never carry a header or a query string (the launch
 * token and the session bearer travel in both).
 */
const ORIGINAL_ENV = { ...process.env };

let captured: string[] = [];

/** Root logger writing into `captured`; explicit level because tests default to silent. */
function captureLogger(level: 'info' | 'debug' | 'trace' = 'info') {
  return createRootLogger({ level, destination: { write: (line: string) => void captured.push(line) } });
}

/** Parsed captured lines. */
function entries(): Record<string, unknown>[] {
  return captured.map((line) => JSON.parse(line) as Record<string, unknown>);
}

beforeEach(() => {
  captured = [];
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe('logger', () => {
  it('writes JSON with a component field instead of a message prefix', () => {
    // `createLogger` binds the component onto the shared root logger; its output is
    // silent under test, so the binding is what there is to assert.
    expect(createLogger('llama-cpp').bindings()).toMatchObject({ component: 'llama-cpp' });

    const log = captureLogger();
    log.info('engine ready');

    const [entry] = entries();
    expect(entry.msg).toBe('engine ready');
    expect(entry.level).toBe(30);
    expect(typeof entry.time).toBe('string');
  });

  it('censors credentials at the top level and one or two levels down', () => {
    const log = captureLogger();
    log.info(
      {
        password: 'hunter2',
        passwordHash: 'scrypt$abc',
        apiKey: 'sk-live-123',
        launchToken: 'launch-abc',
        nested: { token: 'session-abc', authorization: 'Bearer xyz' },
      },
      'sign-in',
    );

    const [entry] = entries();
    expect(entry.password).toBe(REDACTED);
    expect(entry.passwordHash).toBe(REDACTED);
    expect(entry.apiKey).toBe(REDACTED);
    expect(entry.launchToken).toBe(REDACTED);
    expect(entry.nested).toEqual({ token: REDACTED, authorization: REDACTED });

    // The point of the exercise: none of the values survive anywhere in the line.
    const raw = captured.join('');
    for (const secret of ['hunter2', 'scrypt$abc', 'sk-live-123', 'launch-abc', 'session-abc', 'Bearer xyz']) {
      expect(raw).not.toContain(secret);
    }
  });

  it('is silent under the test runner unless a level is given', () => {
    expect(createRootLogger().level).toBe('silent');
    expect(captureLogger('debug').level).toBe('debug');
  });

  it('honours LOG_LEVEL, and ignores a nonsense value', () => {
    process.env.LOG_LEVEL = 'debug';
    expect(createRootLogger().level).toBe('debug');

    process.env.LOG_LEVEL = 'loud';
    expect(createRootLogger().level).toBe('silent');
  });
});

describe('httpLogger', () => {
  /** App with one route, logging into `captured`. */
  function loggedApp(level: 'info' | 'warn' = 'info') {
    const app = express();
    app.use(httpLogger(captureLogger(level)));
    app.get('/health', (_req, res) => res.json({ ok: true }));
    app.get('/api/settings', (_req, res) => res.json({ ok: true }));
    app.get('/api/missing', (_req, res) => res.status(404).json({ ok: false }));
    return app;
  }

  it('logs the method, path and status — and drops the query string', async () => {
    await request(loggedApp()).get('/api/settings?launchToken=secret-launch-token').expect(200);

    const [entry] = entries();
    expect(entry.msg).toBe('GET /api/settings → 200');
    expect(entry.req).toMatchObject({ method: 'GET', path: '/api/settings' });
    expect(captured.join('')).not.toContain('secret-launch-token');
  });

  it('leaves /health out so a supervisor cannot flood the log', async () => {
    await request(loggedApp()).get('/health').expect(200);
    expect(captured).toEqual([]);
  });

  it('records a failed request at warn level', async () => {
    await request(loggedApp()).get('/api/missing').expect(404);
    const [entry] = entries();
    expect(entry.level).toBe(40);
    expect(entry.msg).toBe('GET /api/missing → 404');
  });
});

import { describe, expect, it } from 'vitest';
import { DEFAULT_FRONTEND_URL, DEFAULT_PORT, config, loadEnv } from './config.js';

/**
 * `config.ts` is the single validated entry point for process configuration.
 * The interesting behavior is what happens with *bad* input: it must fail loudly
 * at startup, while an empty variable must keep behaving like an unset one (the
 * old `|| default` semantics).
 */
describe('config', () => {
  describe('loadEnv', () => {
    it('accepts an empty environment and applies defaults', () => {
      const env = loadEnv({});

      expect(env.PORT).toBeUndefined();
      expect(env.OLLAMA_ENDPOINT).toBeUndefined();
    });

    it('coerces PORT to a number', () => {
      expect(loadEnv({ PORT: '4000' }).PORT).toBe(4000);
    });

    it('treats empty and whitespace-only values as unset', () => {
      const env = loadEnv({ PORT: '', FRONTEND_URL: '   ', OLLAMA_ENDPOINT: '' });

      expect(env.PORT).toBeUndefined();
      expect(env.FRONTEND_URL).toBeUndefined();
      expect(env.OLLAMA_ENDPOINT).toBeUndefined();
    });

    it('trims surrounding whitespace from values', () => {
      expect(loadEnv({ OLLAMA_ENDPOINT: '  http://localhost:11434  ' }).OLLAMA_ENDPOINT).toBe('http://localhost:11434');
    });

    it('rejects a non-numeric port', () => {
      expect(() => loadEnv({ PORT: 'not-a-port' })).toThrow(/Invalid server configuration/);
    });

    it('rejects an out-of-range port', () => {
      expect(() => loadEnv({ PORT: '0' })).toThrow(/Invalid server configuration/);
      expect(() => loadEnv({ PORT: '70000' })).toThrow(/Invalid server configuration/);
    });

    it('ignores unrelated variables', () => {
      const env = loadEnv({ SOMETHING_ELSE: 'x' });
      expect(env).not.toHaveProperty('SOMETHING_ELSE');
    });
  });

  describe('resolved config', () => {
    it('exposes a numeric port with a 3001 fallback', () => {
      expect(typeof config.port).toBe('number');
      if (process.env.PORT === undefined || process.env.PORT.trim() === '') {
        expect(config.port).toBe(DEFAULT_PORT);
      }
    });

    it('exposes the frontend URL used for CORS, with a fallback', () => {
      expect(typeof config.frontendUrl).toBe('string');
      if (!process.env.FRONTEND_URL) {
        expect(config.frontendUrl).toBe(DEFAULT_FRONTEND_URL);
      }
    });

    it('keeps unset runtime endpoints undefined so adapters keep their defaults', () => {
      for (const [name, value] of Object.entries(config.runtimeEndpoints)) {
        const fromEnv =
          process.env[
            {
              ollama: 'OLLAMA_ENDPOINT',
              comfyui: 'COMFYUI_ENDPOINT',
              unsloth: 'UNSLOTH_ENDPOINT',
              unslothApiKey: 'UNSLOTH_API_KEY',
              qwen3Audio: 'QWEN3_AUDIO_ENDPOINT',
              a1111: 'A1111_ENDPOINT',
            }[name] as keyof NodeJS.ProcessEnv
          ];
        expect(value).toBe(fromEnv ? fromEnv.trim() : undefined);
      }
    });
  });
});

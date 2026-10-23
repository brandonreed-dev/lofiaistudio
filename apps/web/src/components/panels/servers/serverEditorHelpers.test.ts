import { describe, expect, it } from 'vitest';
import type { AppSettings } from '@lofiaistudio/shared';
import {
  clampHealthInterval,
  isAbsolutePath,
  serverDraftFrom,
  serverDraftDirty,
  serverDraftProblem,
  serverPatchFromDraft,
  startBlockedReason,
  type ServerDraft,
} from './serverEditorHelpers';

/**
 * The Configure tab's conversions.
 *
 * These tests guard the one thing that can silently destroy data here: `PUT /api/settings`
 * **replaces** the `runtimes` and `runtimeProcesses` objects rather than merging into them,
 * so a patch that named only the field being edited would drop every other endpoint and
 * every other service's process config.
 */

function settings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    runtimes: { ollama: 'http://localhost:11434', comfyui: 'http://localhost:8188' },
    runtimeProcesses: { comfyui: { command: 'python main.py', healthIntervalSec: 10 } },
    ...overrides,
  } as AppSettings;
}

function draft(overrides: Partial<ServerDraft> = {}): ServerDraft {
  return {
    endpoint: 'http://localhost:11434',
    command: '',
    cwd: '',
    autoStart: false,
    restartOnCrash: false,
    healthIntervalSec: 5,
    apiKey: '',
    ...overrides,
  };
}

describe('serverDraftFrom', () => {
  it('reads the stored endpoint and process config', () => {
    expect(serverDraftFrom('comfyui', settings())).toMatchObject({
      endpoint: 'http://localhost:8188',
      command: 'python main.py',
      healthIntervalSec: 10,
    });
  });

  it('never prefills the key, and has no endpoint for a built-in', () => {
    const stored = settings({ runtimes: { ...settings().runtimes, unslothApiKey: 'sk-stored' } });

    // Write-only: the API does not return the key, so there is nothing to prefill — and a
    // prefilled field would be re-sent as if it were the stored value.
    expect(serverDraftFrom('unsloth', stored).apiKey).toBe('');
    expect(serverDraftFrom('llama-cpp', stored).endpoint).toBe('');
  });

  it('survives a missing settings payload', () => {
    expect(serverDraftFrom('ollama', undefined)).toMatchObject({ endpoint: '', healthIntervalSec: 5 });
  });
});

describe('serverPatchFromDraft', () => {
  it('sends nothing when nothing changed', () => {
    expect(serverPatchFromDraft('ollama', draft(), settings())).toEqual({});
    expect(serverDraftDirty('ollama', draft(), settings())).toBe(false);
  });

  it('carries the whole runtimes object, so other endpoints survive', () => {
    const patch = serverPatchFromDraft('ollama', draft({ endpoint: 'http://192.168.1.5:11434' }), settings());

    expect(patch).toEqual({
      runtimes: { ollama: 'http://192.168.1.5:11434', comfyui: 'http://localhost:8188' },
    });
    expect(serverDraftDirty('ollama', draft({ endpoint: 'http://192.168.1.5:11434' }), settings())).toBe(true);
  });

  it('clears the key when the endpoint is emptied', () => {
    // Un-pointing a service is a real operation: the adapter then reports itself as *not
    // configured* instead of probing a stale address.
    expect(serverPatchFromDraft('ollama', draft({ endpoint: '  ' }), settings())).toEqual({
      runtimes: { comfyui: 'http://localhost:8188' },
    });
  });

  it('never sends a blank key, and sends a typed one', () => {
    expect(serverPatchFromDraft('unsloth', draft({ endpoint: 'http://localhost:8888' }), settings()).runtimes).toEqual({
      ollama: 'http://localhost:11434',
      comfyui: 'http://localhost:8188',
      unsloth: 'http://localhost:8888',
    });

    expect(serverPatchFromDraft('unsloth', draft({ apiKey: 'sk-new' }), settings()).runtimes).toMatchObject({
      unslothApiKey: 'sk-new',
    });
  });

  it('carries the whole runtimeProcesses object, for this service only', () => {
    const patch = serverPatchFromDraft('ollama', draft({ command: 'ollama serve' }), settings());

    expect(patch.runtimeProcesses).toEqual({
      comfyui: { command: 'python main.py', healthIntervalSec: 10 },
      ollama: { command: 'ollama serve', autoStart: false, restartOnCrash: false, healthIntervalSec: 5 },
    });
    // The endpoint did not change, so it is not named at all.
    expect(patch.runtimes).toBeUndefined();
  });

  it('drops an emptied command and cwd rather than storing empty strings', () => {
    const stored = settings({ runtimeProcesses: { ollama: { command: 'ollama serve', cwd: 'C:\\ollama' } } });
    const patch = serverPatchFromDraft('ollama', draft({ command: '   ', cwd: '' }), stored);

    expect(patch.runtimeProcesses?.ollama).toEqual({ autoStart: false, restartOnCrash: false, healthIntervalSec: 5 });
  });

  it('clamps the health interval to the stored bounds', () => {
    expect(clampHealthInterval(1)).toBe(5);
    expect(clampHealthInterval(9999)).toBe(600);
    expect(clampHealthInterval(Number.NaN)).toBe(5);
    expect(clampHealthInterval(12.6)).toBe(13);

    // A stored value below the floor is normalised on the next save rather than written
    // back as-is — which is why a draft equal to a *stale* value still produces a patch.
    const stale = settings({ runtimeProcesses: { ollama: { command: 'ollama serve', healthIntervalSec: 1 } } });
    const patch = serverPatchFromDraft('ollama', draft({ command: 'ollama serve', healthIntervalSec: 1 }), stale);
    expect(patch.runtimeProcesses?.ollama).toMatchObject({ healthIntervalSec: 5 });
  });
});

describe('serverDraftProblem', () => {
  it('reports only what the validator would refuse', () => {
    expect(serverDraftProblem(draft())).toBeUndefined();
    expect(serverDraftProblem(draft({ cwd: 'relative/path' }))).toMatch(/absolute path/);
    expect(serverDraftProblem(draft({ command: 'x'.repeat(501) }))).toMatch(/longer than 500/);
    expect(serverDraftProblem(draft({ cwd: `C:\\${'a'.repeat(400)}` }))).toMatch(/longer than 400/);
    // An endpoint's shape is deliberately not checked: `Test` reports a scheme-less address,
    // and the server does not enforce one either.
    expect(serverDraftProblem(draft({ endpoint: 'localhost:11434' }))).toBeUndefined();
  });

  it('knows an absolute path on either platform', () => {
    expect(isAbsolutePath('C:\\Servers\\comfy')).toBe(true);
    expect(isAbsolutePath('c:/servers/comfy')).toBe(true);
    expect(isAbsolutePath('\\\\server\\share')).toBe(true);
    expect(isAbsolutePath('/usr/local/bin')).toBe(true);
    expect(isAbsolutePath('servers/comfy')).toBe(false);
  });
});

describe('startBlockedReason', () => {
  it('explains each reason Start is unavailable', () => {
    expect(startBlockedReason('llama-cpp', 'anything', true)).toMatch(/runs inside LoFi AI Studio/);
    expect(startBlockedReason('ollama', 'ollama serve', false)).toMatch(/supervision is off/i);
    expect(startBlockedReason('ollama', '  ', true)).toMatch(/No launch command/);
    expect(startBlockedReason('ollama', 'ollama serve', true)).toBeUndefined();
  });
});

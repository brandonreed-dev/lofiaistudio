import { PageHeader } from '@/components/ui/feedback';
import { defined } from '@lofiaistudio/shared';
import { useEffect, useState } from 'react';
import { HardDrive, KeyRound, Server } from 'lucide-react';
import { useSettingsStore, useAppStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { CloudProvidersPanel } from '@/components/panels/integrations/CloudProvidersPanel';

export function SettingsPanel() {
  const { settings, storagePaths, isLoading, fetchSettings, fetchStoragePaths, updateSettings } = useSettingsStore();
  const { pushToast } = useOrchestrationStore();
  const { setTheme: setAppTheme } = useAppStore();

  const [runtimes, setRuntimes] = useState({
    ollama: '',
    comfyui: '',
    unsloth: '',
    unslothApiKey: '',
    qwen3Audio: '',
    a1111: '',
  });
  const [theme, setLocalTheme] = useState<'light' | 'dark' | 'system'>('system');
  const [textParams, setTextParams] = useState({
    temperature: 0.7,
    topP: 0.9,
    topK: 40,
    repeatPenalty: 1.1,
    maxTokens: 2048,
  });
  const [imageParams, setImageParams] = useState({
    steps: 20,
    cfgScale: 7.5,
    sampler: 'euler',
    scheduler: 'normal',
    width: 512,
    height: 512,
    batchSize: 1,
  });
  const [audioParams, setAudioParams] = useState<{
    language: string;
    speed: number;
    pitch: number;
    outputFormat: 'mp3' | 'wav' | 'ogg';
  }>({ language: 'auto', speed: 1.0, pitch: 1.0, outputFormat: 'wav' });
  const [videoParams, setVideoParams] = useState({
    steps: 15,
    cfgScale: 5,
    sampler: 'uni_pc',
    scheduler: 'simple',
    width: 768,
    height: 512,
    frames: 16,
    fps: 20,
  });
  const [modelsDir, setModelsDir] = useState('');
  const [saving, setSaving] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, boolean | null>>({});

  useEffect(() => {
    fetchSettings();
    fetchStoragePaths();
  }, [fetchSettings, fetchStoragePaths]);

  useEffect(() => {
    if (settings) {
      setRuntimes({
        ollama: settings.runtimes?.ollama ?? 'http://localhost:11434',
        comfyui: settings.runtimes?.comfyui ?? 'http://localhost:8188',
        unsloth: settings.runtimes?.unsloth ?? 'http://localhost:8888',
        unslothApiKey: settings.runtimes?.unslothApiKey ?? '',
        qwen3Audio: settings.runtimes?.qwen3Audio ?? 'http://localhost:8001',
        a1111: settings.runtimes?.a1111 ?? 'http://localhost:7860',
      });
      setLocalTheme(settings.theme ?? 'system');
      setModelsDir(settings.modelsDir ?? '');
      if (settings.defaultParams?.text) {
        setTextParams({
          temperature: settings.defaultParams.text.temperature ?? 0.7,
          topP: settings.defaultParams.text.topP ?? 0.9,
          topK: settings.defaultParams.text.topK ?? 40,
          repeatPenalty: settings.defaultParams.text.repeatPenalty ?? 1.1,
          maxTokens: settings.defaultParams.text.maxTokens ?? 2048,
        });
      }
      if (settings.defaultParams?.image) {
        setImageParams({
          steps: settings.defaultParams.image.steps ?? 20,
          cfgScale: settings.defaultParams.image.cfgScale ?? 7.5,
          sampler: settings.defaultParams.image.sampler ?? 'euler',
          scheduler: settings.defaultParams.image.scheduler ?? 'normal',
          width: settings.defaultParams.image.width ?? 512,
          height: settings.defaultParams.image.height ?? 512,
          batchSize: settings.defaultParams.image.batchSize ?? 1,
        });
      }
      if (settings.defaultParams?.audio) {
        setAudioParams({
          language: settings.defaultParams.audio.language ?? 'auto',
          speed: settings.defaultParams.audio.speed ?? 1.0,
          pitch: settings.defaultParams.audio.pitch ?? 1.0,
          outputFormat: settings.defaultParams.audio.outputFormat ?? 'wav',
        });
      }
      if (settings.defaultParams?.video) {
        setVideoParams({
          steps: settings.defaultParams.video.steps ?? 15,
          cfgScale: settings.defaultParams.video.cfgScale ?? 5,
          sampler: settings.defaultParams.video.sampler ?? 'uni_pc',
          scheduler: settings.defaultParams.video.scheduler ?? 'simple',
          width: settings.defaultParams.video.width ?? 768,
          height: settings.defaultParams.video.height ?? 512,
          frames: settings.defaultParams.video.frames ?? 16,
          fps: settings.defaultParams.video.fps ?? 20,
        });
      }
    }
  }, [settings]);

  /**
   * Persist the models directory. Weights are large, so this is the one storage
   * location a user is expected to move (onto a bigger drive). Downloads follow
   * the change immediately; the built-in engines read it when they start.
   */
  const saveModelsDir = async () => {
    setSaving('modelsDir');
    try {
      await updateSettings({ modelsDir: modelsDir.trim() });
      await fetchStoragePaths();
      pushToast(
        modelsDir.trim()
          ? 'Models directory saved — restart the server so the built-in engines use it.'
          : 'Models directory reset to the default.',
      );
    } finally {
      setSaving(null);
    }
  };

  const saveRuntimes = async () => {
    setSaving('runtimes');
    await updateSettings({ runtimes });
    setSaving(null);
    pushToast('Runtime endpoints saved');
  };

  const saveTheme = async () => {
    setSaving('theme');
    await updateSettings({ theme });
    setAppTheme(theme);
    setSaving(null);
    pushToast('Theme saved');
  };

  const saveTextDefaults = async () => {
    setSaving('text');
    const current = settings?.defaultParams ?? {};
    await updateSettings({ defaultParams: { ...current, text: textParams } });
    setSaving(null);
    pushToast('Text defaults saved');
  };

  const saveImageDefaults = async () => {
    setSaving('image');
    const current = settings?.defaultParams ?? {};
    await updateSettings({ defaultParams: { ...current, image: imageParams } });
    setSaving(null);
    pushToast('Image defaults saved');
  };

  const saveAudioDefaults = async () => {
    setSaving('audio');
    const current = settings?.defaultParams ?? {};
    await updateSettings({ defaultParams: { ...current, audio: audioParams } });
    setSaving(null);
    pushToast('Audio defaults saved');
  };

  const saveVideoDefaults = async () => {
    setSaving('video');
    const current = settings?.defaultParams ?? {};
    await updateSettings({ defaultParams: { ...current, video: videoParams } });
    setSaving(null);
    pushToast('Video defaults saved');
  };

  const testConnection = async (runtime: string, url: string) => {
    setTesting(runtime);
    setTestResults((prev) => ({ ...prev, [runtime]: null }));
    try {
      // Unsloth has no probe path at its root and requires its bearer key:
      // hit the OpenAI-compatible model list instead.
      const target = runtime === 'unsloth' ? `${url.replace(/\/+$/, '')}/v1/models` : url;
      const headers =
        runtime === 'unsloth' && runtimes.unslothApiKey
          ? { Authorization: `Bearer ${runtimes.unslothApiKey}` }
          : undefined;
      // Deliberately a raw `fetch`, not `lib/api`: `target` is a runtime URL the
      // user typed, which is frequently a different origin (Ollama on another box,
      // a hosted endpoint). `api()` would attach this app's session and launch
      // tokens to it — a credential leak to a third party. The only header sent is
      // the runtime's own bearer key, and only for Unsloth.
      const res = await fetch(target, {
        method: 'GET',
        ...defined('headers', headers),
        signal: AbortSignal.timeout(5000),
      });
      setTestResults((prev) => ({ ...prev, [runtime]: res.ok }));
    } catch {
      setTestResults((prev) => ({ ...prev, [runtime]: false }));
    }
    setTesting(null);
  };

  if (isLoading && !settings) {
    return (
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-8 text-center text-[var(--text-2)]">
        Loading settings...
      </div>
    );
  }

  const inputStyle =
    'w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-1)] outline-none transition-colors';

  const labelStyle = 'block text-xs text-[var(--text-2)]';

  const smallInput = `${inputStyle} w-20`;

  const hintStyle = 'mt-1.5 text-xs text-[var(--text-3)]';

  const codeStyle = 'rounded-[3px] bg-[var(--bg-3)] px-1';

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <PageHeader title="Settings" subtitle="Configure runtimes, defaults, and preferences" />
      <div className="flex flex-col gap-5">
        {/* ─── RUNTIME ENDPOINTS ─────────────────────── */}
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
              <Server size={16} /> Runtime Endpoints
            </div>
          </div>
          <div className="flex flex-col gap-3 p-4">
            {(['ollama', 'comfyui', 'unsloth', 'qwen3Audio', 'a1111'] as const).map((rt) => (
              <div key={rt} className="flex items-center gap-2.5">
                <label className={`${labelStyle} w-[100px] capitalize`}>
                  {rt === 'qwen3Audio' ? 'Qwen3 Audio' : rt === 'a1111' ? 'A1111' : rt === 'unsloth' ? 'Unsloth' : rt}
                </label>
                <input
                  className={`${inputStyle} flex-1`}
                  value={runtimes[rt]}
                  onChange={(e) => setRuntimes((prev) => ({ ...prev, [rt]: e.target.value }))}
                />
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors min-w-[100px]"
                  onClick={() => testConnection(rt, runtimes[rt])}
                  disabled={testing === rt}
                >
                  {testing === rt ? 'Testing...' : 'Test'}
                </button>
                {testResults[rt] === true && <span className="text-lg text-[var(--green)]">✓</span>}
                {testResults[rt] === false && <span className="text-lg text-[var(--red)]">✗</span>}
              </div>
            ))}
            <div className="flex items-center gap-2.5">
              <label className={`${labelStyle} w-[100px]`}>Unsloth key</label>
              <input
                className={`${inputStyle} flex-1`}
                type="password"
                placeholder="sk-unsloth-… (blank on keyless installs)"
                value={runtimes.unslothApiKey}
                onChange={(e) => setRuntimes((prev) => ({ ...prev, unslothApiKey: e.target.value }))}
              />
            </div>
            <div className="mt-2">
              <button
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                onClick={saveRuntimes}
                disabled={saving === 'runtimes'}
              >
                {saving === 'runtimes' ? 'Saving...' : 'Save Endpoints'}
              </button>
            </div>
          </div>
        </div>

        {/* ─── STORAGE LOCATIONS ─────────────────────── */}
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
              <HardDrive size={16} /> Storage Locations
            </div>
          </div>
          <div className="flex flex-col gap-3.5 p-4">
            <div>
              <label className={`${labelStyle} mb-1`}>Media — models, outputs, uploads, workflows</label>
              <input
                className={`${inputStyle} opacity-70`}
                value={storagePaths?.dataDir ?? '~/.lofiaistudio'}
                readOnly
              />
              <p className={hintStyle}>
                Defaults to <code className={codeStyle}>{storagePaths?.defaultDataDir ?? '~/.lofiaistudio'}</code>. Set{' '}
                <code className={codeStyle}>{storagePaths?.envVars.data ?? 'LOFIAISTUDIO_DATA_DIR'}</code> to keep model
                weights on a larger drive.
              </p>
            </div>

            <div>
              <label className={`${labelStyle} mb-1`}>Database &amp; encryption key</label>
              <input className={`${inputStyle} opacity-70`} value={storagePaths?.databaseDir ?? ''} readOnly />
              <p className={hintStyle}>
                Kept outside <code className={codeStyle}>~/.lofiaistudio</code> so the store can be backed up without
                the weights. Set{' '}
                <code className={codeStyle}>{storagePaths?.envVars.database ?? 'LOFIAISTUDIO_DB_DIR'}</code> to move it.
              </p>
            </div>

            <div>
              <label className={`${labelStyle} mb-1`}>Generated media</label>
              <input
                className={`${inputStyle} opacity-70`}
                value={storagePaths?.outputsDir ?? settings?.outputDir ?? ''}
                readOnly
              />
            </div>

            <div>
              <label className={`${labelStyle} mb-1`}>Models directory</label>
              <div className="flex gap-2">
                <input
                  className={inputStyle}
                  value={modelsDir}
                  placeholder={storagePaths?.defaultModelsDir ?? '~/.lofiaistudio/models'}
                  onChange={(event) => setModelsDir(event.target.value)}
                />
                <button
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                  onClick={saveModelsDir}
                  disabled={saving === 'modelsDir'}
                >
                  Save
                </button>
              </div>
              <p className={hintStyle}>
                Where downloaded weights live — currently{' '}
                <code className={codeStyle}>{storagePaths?.modelsDir ?? '…'}</code>. Leave empty for the default.
                Downloads use a new path immediately; the built-in engines pick it up after a server restart.
              </p>
            </div>

            <p className={hintStyle}>
              These come from the server's environment and need a restart to change. Setting{' '}
              <code className={codeStyle}>{storagePaths?.envVars.master ?? 'LOFIAISTUDIO_CONFIG_DIR'}</code> pins both
              roots at once.
              {storagePaths?.overridden ? ' A location override is currently active.' : ''}
            </p>
          </div>
        </div>

        {/* ─── THEME ─────────────────────────────────── */}
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="mr-2"
              >
                <circle cx="12" cy="12" r="5" />
                <line x1="12" y1="1" x2="12" y2="3" />
                <line x1="12" y1="21" x2="12" y2="23" />
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                <line x1="1" y1="12" x2="3" y2="12" />
                <line x1="21" y1="12" x2="23" y2="12" />
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
              </svg>
              Theme
            </div>
          </div>
          <div className="p-4">
            <div className="inline-flex rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5">
              {(['light', 'dark', 'system'] as const).map((t) => (
                <button
                  key={t}
                  className={`cursor-pointer rounded border-0 px-3 py-[5px] text-[12.5px] font-medium transition-colors capitalize ${theme === t ? 'bg-[var(--bg-4)] text-[var(--text-0)]' : 'text-[var(--text-2)]'}`}
                  onClick={() => {
                    setLocalTheme(t);
                    setAppTheme(t);
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="mt-3">
              <button
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                onClick={saveTheme}
                disabled={saving === 'theme'}
              >
                {saving === 'theme' ? 'Saving...' : 'Save Theme'}
              </button>
            </div>
          </div>
        </div>

        {/* ─── DEFAULT GENERATION PARAMETERS ─────────── */}
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="mr-2"
              >
                <line x1="4" y1="21" x2="4" y2="14" />
                <line x1="4" y1="10" x2="4" y2="3" />
                <line x1="12" y1="21" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12" y2="3" />
                <line x1="20" y1="21" x2="20" y2="16" />
                <line x1="20" y1="12" x2="20" y2="3" />
                <line x1="1" y1="14" x2="7" y2="14" />
                <line x1="9" y1="8" x2="15" y2="8" />
                <line x1="17" y1="16" x2="23" y2="16" />
              </svg>
              Default Generation Parameters
            </div>
          </div>
          <div className="flex flex-col gap-5 p-4">
            <div>
              <div className="mb-2.5 text-[13px] font-semibold text-[var(--accent-2)]">Text</div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2.5">
                {(['temperature', 'topP', 'topK', 'repeatPenalty', 'maxTokens'] as const).map((key) => (
                  <div key={key}>
                    <label className={`${labelStyle} mb-1`}>
                      {key === 'topP'
                        ? 'Top P'
                        : key === 'topK'
                          ? 'Top K'
                          : key === 'repeatPenalty'
                            ? 'Repeat Penalty'
                            : key === 'maxTokens'
                              ? 'Max Tokens'
                              : 'Temperature'}
                    </label>
                    <input
                      className={smallInput}
                      type="number"
                      step={key === 'topK' || key === 'maxTokens' ? 1 : 0.05}
                      value={textParams[key]}
                      onChange={(e) => setTextParams((prev) => ({ ...prev, [key]: parseFloat(e.target.value) || 0 }))}
                    />
                  </div>
                ))}
              </div>
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] mt-2.5"
                onClick={saveTextDefaults}
                disabled={saving === 'text'}
              >
                {saving === 'text' ? 'Saving...' : 'Save Text Defaults'}
              </button>
            </div>

            <div className="border-t border-[var(--border-c)] pt-4">
              <div className="mb-2.5 text-[13px] font-semibold text-[var(--accent-2)]">Image</div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2.5">
                {(['steps', 'cfgScale', 'width', 'height', 'batchSize'] as const).map((key) => (
                  <div key={key}>
                    <label className={`${labelStyle} mb-1`}>
                      {key === 'cfgScale' ? 'CFG Scale' : key === 'batchSize' ? 'Batch Size' : key}
                    </label>
                    <input
                      className={smallInput}
                      type="number"
                      step={key === 'cfgScale' ? 0.5 : 1}
                      value={imageParams[key]}
                      onChange={(e) => setImageParams((prev) => ({ ...prev, [key]: parseFloat(e.target.value) || 0 }))}
                    />
                  </div>
                ))}
                <div>
                  <label className={`${labelStyle} mb-1`}>Sampler</label>
                  <select
                    className={inputStyle}
                    value={imageParams.sampler}
                    onChange={(e) => setImageParams((prev) => ({ ...prev, sampler: e.target.value }))}
                  >
                    {['euler', 'euler_a', 'dpm++_2m', 'dpm++_2s_a', 'uni_pc', 'lcm'].map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={`${labelStyle} mb-1`}>Scheduler</label>
                  <select
                    className={inputStyle}
                    value={imageParams.scheduler}
                    onChange={(e) => setImageParams((prev) => ({ ...prev, scheduler: e.target.value }))}
                  >
                    {['normal', 'karras', 'exponential', 'sgm_uniform', 'simple'].map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] mt-2.5"
                onClick={saveImageDefaults}
                disabled={saving === 'image'}
              >
                {saving === 'image' ? 'Saving...' : 'Save Image Defaults'}
              </button>
            </div>

            <div className="border-t border-[var(--border-c)] pt-4">
              <div className="mb-2.5 text-[13px] font-semibold text-[var(--accent-2)]">Audio</div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2.5">
                <div>
                  <label className={`${labelStyle} mb-1`}>Language</label>
                  <input
                    className={smallInput}
                    value={audioParams.language}
                    onChange={(e) => setAudioParams((prev) => ({ ...prev, language: e.target.value }))}
                  />
                </div>
                <div>
                  <label className={`${labelStyle} mb-1`}>Speed</label>
                  <input
                    className={smallInput}
                    type="number"
                    step={0.1}
                    value={audioParams.speed}
                    onChange={(e) => setAudioParams((prev) => ({ ...prev, speed: parseFloat(e.target.value) || 1 }))}
                  />
                </div>
                <div>
                  <label className={`${labelStyle} mb-1`}>Pitch</label>
                  <input
                    className={smallInput}
                    type="number"
                    step={0.1}
                    value={audioParams.pitch}
                    onChange={(e) => setAudioParams((prev) => ({ ...prev, pitch: parseFloat(e.target.value) || 1 }))}
                  />
                </div>
                <div>
                  <label className={`${labelStyle} mb-1`}>Output Format</label>
                  <select
                    className={inputStyle}
                    value={audioParams.outputFormat}
                    onChange={(e) =>
                      setAudioParams((prev) => ({ ...prev, outputFormat: e.target.value as 'mp3' | 'wav' | 'ogg' }))
                    }
                  >
                    {['wav', 'mp3', 'ogg'].map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] mt-2.5"
                onClick={saveAudioDefaults}
                disabled={saving === 'audio'}
              >
                {saving === 'audio' ? 'Saving...' : 'Save Audio Defaults'}
              </button>
            </div>

            <div className="border-t border-[var(--border-c)] pt-4">
              <div className="mb-2.5 text-[13px] font-semibold text-[var(--accent-2)]">Video</div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2.5">
                {(['steps', 'cfgScale', 'width', 'height', 'frames', 'fps'] as const).map((key) => (
                  <div key={key}>
                    <label className={`${labelStyle} mb-1`}>{key === 'cfgScale' ? 'CFG Scale' : key}</label>
                    <input
                      className={smallInput}
                      type="number"
                      step={key === 'cfgScale' ? 0.5 : 1}
                      value={videoParams[key]}
                      onChange={(e) => setVideoParams((prev) => ({ ...prev, [key]: parseFloat(e.target.value) || 0 }))}
                    />
                  </div>
                ))}
                <div>
                  <label className={`${labelStyle} mb-1`}>Sampler</label>
                  <select
                    className={inputStyle}
                    value={videoParams.sampler}
                    onChange={(e) => setVideoParams((prev) => ({ ...prev, sampler: e.target.value }))}
                  >
                    {['uni_pc', 'euler', 'dpm++_2m', 'lcm'].map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={`${labelStyle} mb-1`}>Scheduler</label>
                  <select
                    className={inputStyle}
                    value={videoParams.scheduler}
                    onChange={(e) => setVideoParams((prev) => ({ ...prev, scheduler: e.target.value }))}
                  >
                    {['simple', 'normal', 'karras'].map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] mt-2.5"
                onClick={saveVideoDefaults}
                disabled={saving === 'video'}
              >
                {saving === 'video' ? 'Saving...' : 'Save Video Defaults'}
              </button>
            </div>
          </div>
        </div>

        {/* ─── CLOUD PROVIDERS ───────────────────────── */}
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
              <KeyRound size={16} /> Cloud Providers
            </div>
          </div>
          <div className="p-4">
            <CloudProvidersPanel />
          </div>
        </div>

        {/* ─── ABOUT ─────────────────────────────────── */}
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="mr-2"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
              About
            </div>
          </div>
          <div className="p-4 text-[13px] leading-[1.8]">
            <div>
              <strong>LoFi AI Studio</strong> — Local First AI orchestration platform
            </div>
            <div>
              <strong>License:</strong> MIT
            </div>
            <div>
              <strong>Database:</strong>{' '}
              <code className={codeStyle}>{storagePaths?.storePath ?? 'SQLite (see Storage Locations)'}</code>
            </div>
            <div className="mt-2">
              <a
                href="https://github.com/brandonreed-dev/lofiaistudio"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors no-underline"
              >
                View on GitHub
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

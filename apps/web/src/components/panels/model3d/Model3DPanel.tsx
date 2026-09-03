import { EmptyState } from '@/components/ui/feedback';
import { Field, SubTab } from '@/components/ui/field';
import { useEffect, useRef, useState } from 'react';
import { useModel3DStore, MODEL3D_PRESET_CONFIGS, type Model3DDensity } from '@/stores/model3dStore';
import { useModelStore, useAppStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import {
  Box, Sparkles, RefreshCw, Settings, Upload, Download, Trash2, Save, X, Star,
  SlidersHorizontal, Grid3X3, ZoomIn, FileDown,
} from 'lucide-react';
import { Model3DViewer, isViewable3DFormat } from './Model3DViewer';

type Tab = 'generator' | 'history';

const DENSITY_COLS: Record<Model3DDensity, string> = {
  compact: 'repeat(4, 1fr)',
  comfortable: 'repeat(3, 1fr)',
  spacious: 'repeat(2, 1fr)',
};

const DEFAULT_STEPS = 25;
const formatFor = (m: { params?: { format?: string } }) => m.params?.format ?? 'glb';
const isViewable = (m: { params?: { format?: string } }) => isViewable3DFormat(formatFor(m));

export function Model3DPanel() {
  const {
    params, setParams, prompt, setPrompt, negativePrompt, setNegativePrompt,
    mode, setMode, referenceImage, setReferenceImage, referenceImageFile,
    setReferenceImageFile, isGenerating, setIsGenerating, models, addModels,
    removeModel, clearModels, selectedModel, setSelectedModel, viewMode,
    setViewMode, density, setDensity, savedConfigs, saveConfig, deleteConfig,
    loadConfigIntoGenerator, toggleStar, isStarred,
  } = useModel3DStore();

  const { models: availableModels, fetchModels } = useModelStore();
  const { executionMode } = useAppStore();
  const { pushToast } = useOrchestrationStore();

  const [tab, setTab] = useState<Tab>('generator');
  const [showParams, setShowParams] = useState(false);
  const [showSaveConfig, setShowSaveConfig] = useState(false);

  // Fetch available 3D models for this workspace
  // (moved here from the old App.tsx activeView effect)
  useEffect(() => {
    void fetchModels('3d');
  }, [fetchModels]);
  const [configName, setConfigName] = useState('');
  const [showDensity, setShowDensity] = useState(false);
  const [selectedModelId, setSelectedModelId] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const model3DList = availableModels['3d'] ?? [];

  useEffect(() => {
    if (!selectedModelId && model3DList.length > 0) setSelectedModelId(model3DList[0].id);
  }, [selectedModelId, model3DList]);

  const handleGenerate = async () => {
    if (!prompt.trim() || isGenerating) return;
    if (!selectedModelId) {
      pushToast('Please select a 3D model first.');
      return;
    }
    setIsGenerating(true);
    try {
      const endpoint = mode === 'image-to-3d' ? '/api/3d/image-to-3d' : '/api/3d/text-to-3d';
      const body: Record<string, unknown> = {
        modelId: selectedModelId,
        prompt,
        negativePrompt: negativePrompt || null,
        params,
      };
      if (mode === 'image-to-3d' && referenceImage) body.referenceImage = referenceImage;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Generation failed');

      const result = json.data as { modelFiles: string[]; seeds: number[] };
      const newModels = result.modelFiles.map((url, i) => ({
        id: crypto.randomUUID(),
        url,
        prompt,
        negativePrompt: negativePrompt || undefined,
        params: { ...params },
        modelId: selectedModelId,
        timestamp: new Date(),
        seed: result.seeds[i],
      }));
      addModels(newModels);
      setSelectedModel(newModels[0] ?? null);
      setViewMode('grid');
      pushToast(`Generated ${newModels.length} 3D model${newModels.length === 1 ? '' : 's'}.`);
    } catch (err) {
      console.error('3D generation failed:', err);
      pushToast(err instanceof Error ? err.message : '3D generation failed');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setReferenceImage(reader.result as string);
      setReferenceImageFile(file);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveConfig = () => {
    if (!configName.trim()) return;
    saveConfig(configName, prompt, negativePrompt, mode, params);
    setConfigName('');
    setShowSaveConfig(false);
    pushToast('Config saved');
  };

  const handleRemoveModel = (id: string) => {
    removeModel(id);
    pushToast('Model removed');
  };

  const loadModelConfig = (model: Model3DItem) => {
    loadConfigIntoGenerator({
      id: model.id,
      name: model.prompt,
      prompt: model.prompt,
      negativePrompt: model.negativePrompt ?? '',
      mode: 'text-to-3d',
      params: { ...model.params },
      createdAt: model.timestamp.toISOString(),
    });
    setTab('generator');
    setShowParams(true);
    pushToast('Loaded model config into generator');
  };
return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">3D Models</h1>
          <p className="orch-view-subtitle">
            Generate 3D models with local runtimes. Browse history, save configs, and download models.
          </p>
        </div>
        <div className="orch-view-actions">
          {tab === 'generator' && (
            <>
              {models.length > 0 && (
                <button className="orch-btn" onClick={() => setShowSaveConfig(!showSaveConfig)}>
                  <Save size={14} />Save Config
                </button>
              )}
              <button className="orch-btn" onClick={() => setShowParams(!showParams)}>
                <Settings size={14} />Parameters
              </button>
            </>
          )}
        </div>
      </div>

      <div className="orch-subtabs">
        <SubTab active={tab === 'generator'} onClick={() => setTab('generator')}>Generator</SubTab>
        <SubTab active={tab === 'history'} onClick={() => setTab('history')}>
          History <span className="count">{models.length}</span>
        </SubTab>
      </div>

      {tab === 'generator' ? (
        <div className="orch-grid" style={{ gridTemplateColumns: showParams ? '1fr 300px' : '1fr', gap: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Mode toggle */}
            <div className="orch-card" style={{ padding: '10px 14px' }}>
              <div style={{ display: 'flex', gap: 1, background: 'var(--bg-3)', borderRadius: 8, padding: 2 }}>
                <button
                  className={`orch-btn sm${mode === 'text-to-3d' ? '' : ' ghost'}`}
                  onClick={() => setMode('text-to-3d')}
                  style={mode === 'text-to-3d' ? { background: 'var(--accent)', color: '#fff' } : undefined}
                >
                  <Sparkles size={14} />Text to 3D
                </button>
                <button
                  className={`orch-btn sm${mode === 'image-to-3d' ? '' : ' ghost'}`}
                  onClick={() => setMode('image-to-3d')}
                  style={mode === 'image-to-3d' ? { background: 'var(--accent)', color: '#fff' } : undefined}
                >
                  <Box size={14} />Image to 3D
                </button>
              </div>
            </div>
{/* Model + prompt */}
            <div className="orch-card" style={{ padding: 14 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <Field label="3D Model">
                  <select className="orch-input" value={selectedModelId} onChange={(e) => setSelectedModelId(e.target.value)}>
                    <option value="">Select a 3D model...</option>
                    {model3DList.map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>
                  {model3DList.length === 0 && (
                    <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
                      No 3D models detected. Install a 3D generation custom node pack (e.g. Trellis, Hunyuan3D) in ComfyUI.
                    </span>
                  )}
                </Field>

                <Field label="Prompt">
                  <textarea
                    className="orch-textarea"
                    rows={3}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Describe the 3D object you want to generate..."
                  />
                </Field>

                <Field label="Negative Prompt">
                  <textarea
                    className="orch-textarea"
                    rows={2}
                    value={negativePrompt}
                    onChange={(e) => setNegativePrompt(e.target.value)}
                    placeholder="What to avoid..."
                  />
                </Field>

                {mode === 'image-to-3d' && (
                  <Field label="Reference Image">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {referenceImage ? (
                        <>
                          <img
                            src={referenceImage}
                            alt="Reference"
                            style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border-c)' }}
                          />
                          <button className="orch-btn" onClick={() => { setReferenceImage(null); setReferenceImageFile(null); }}>
                            <X size={14} />Remove
                          </button>
                        </>
                      ) : (
                        <button className="orch-btn" onClick={() => fileInputRef.current?.click()}>
                          <Upload size={14} />Upload Image
                        </button>
                      )}
                      <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileUpload} hidden />
                    </div>
                  </Field>
                )}

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
                    {selectedModelId ? (model3DList.find((m) => m.id === selectedModelId)?.name ?? selectedModelId) : 'No model selected'} &middot; {executionMode}
                  </span>
                  <button
                    className="orch-btn primary"
                    onClick={handleGenerate}
                    disabled={!prompt.trim() || isGenerating || !selectedModelId}
                  >
                    {isGenerating ? <><RefreshCw size={16} className="animate-spin" /> Generating...</> : <><Sparkles size={16} /> Generate</>}
                  </button>
                </div>
              </div>
            </div>
{/* Gallery */}
            <div className="orch-card">
              <div className="orch-card-header">
                <div className="orch-card-title">Generated Models ({models.length})</div>
                <div className="orch-card-actions">
                  {models.length > 0 && (
                    <div style={{ position: 'relative' }}>
                      <button
                        className={`orch-icon-btn${showDensity ? ' active' : ''}`}
                        title="Gallery density"
                        onClick={() => setShowDensity(!showDensity)}
                      >
                        <Grid3X3 size={14} />
                      </button>
                      {showDensity && (
                        <div style={{
                          position: 'absolute', top: '100%', right: 0, zIndex: 10, minWidth: 140,
                          background: 'var(--bg-1)', border: '1px solid var(--border-c)', borderRadius: 8,
                          boxShadow: '0 4px 12px rgba(0,0,0,0.2)', padding: 4,
                        }}>
                          {(['compact', 'comfortable', 'spacious'] as Model3DDensity[]).map((d) => (
                            <button
                              key={d}
                              className={`orch-btn xs${density === d ? '' : ' ghost'}`}
                              onClick={() => { setDensity(d); setShowDensity(false); }}
                              style={density === d ? { background: 'var(--accent)', color: '#fff' } : undefined}
                            >
                              {d === 'compact' ? 'Small' : d === 'spacious' ? 'Large' : 'Medium'}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {models.length > 0 && (
                    <>
                      <button
                        className={`orch-icon-btn${viewMode === 'single' ? ' active' : ''}`}
                        title="Single view"
                        onClick={() => setViewMode('single')}
                      >
                        <ZoomIn size={14} />
                      </button>
                      <button className="orch-icon-btn" title="Clear all" onClick={clearModels}>
                        <Trash2 size={14} />
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div className="orch-card-body">
{models.length === 0 ? (
                  <EmptyState title="No 3D models generated yet" subtitle="Run a generation to populate the gallery." />
                ) : viewMode === 'grid' ? (
                  <div className="orch-grid" style={{ gridTemplateColumns: DENSITY_COLS[density], gap: 12 }}>
                    {models.map((model) => {
                      const viewable = isViewable(model);
                      return (
                        <div key={model.id} style={{ border: '1px solid var(--border-c)', borderRadius: 8, overflow: 'hidden', background: 'var(--bg-3)' }}>
                          <div
                            style={{ aspectRatio: '1', cursor: 'pointer', position: 'relative' }}
                            onClick={() => { setSelectedModel(model); setViewMode('single'); }}
                          >
                            {viewable ? (
                              <Model3DViewer src={model.url} className="w-full h-full" />
                            ) : (
                              <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <Box size={40} />
                              </div>
                            )}
                            <div
                              style={{
                                position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.5)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                                opacity: 0, transition: 'opacity 0.15s',
                              }}
                              onMouseEnter={(e) => { (e.currentTarget as HTMLDivElement).style.opacity = '1'; }}
                              onMouseLeave={(e) => { (e.currentTarget as HTMLDivElement).style.opacity = '0'; }}
                            >
                              <button className="orch-icon-btn" style={{ background: 'rgba(255,255,255,0.2)', width: 30, height: 30 }} onClick={(e) => { e.stopPropagation(); toggleStar(model.id); }}>
                                <Star size={14} fill={isStarred(model.id) ? 'currentColor' : 'none'} />
                              </button>
                              <button className="orch-icon-btn" style={{ background: 'rgba(255,255,255,0.2)', width: 30, height: 30 }} onClick={(e) => { e.stopPropagation(); setSelectedModel(model); setViewMode('single'); }}>
                                <ZoomIn size={14} />
                              </button>
                              <a
                                href={model.url}
                                download
                                target="_blank"
                                rel="noreferrer"
                                className="orch-icon-btn"
                                style={{ background: 'rgba(255,255,255,0.2)', width: 30, height: 30 }}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Download size={14} />
                              </a>
                            </div>
                          </div>
                          <div style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <span style={{ fontSize: 12, color: 'var(--text-1)' }}>{model.prompt}</span>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span className="orch-chip">{formatFor(model)}</span>
                              {isStarred(model.id) && <span className="orch-chip amber">★</span>}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  selectedModel ? (
                    <ModelDetail
                      model={selectedModel}
                      isStarred={isStarred(selectedModel.id)}
                      onStar={() => toggleStar(selectedModel.id)}
                      onRemove={() => handleRemoveModel(selectedModel.id)}
                      onLoadConfig={() => loadModelConfig(selectedModel)}
                      onClose={() => setViewMode('grid')}
                    />
                  ) : (
                    <EmptyState title="Select a model to view" />
                  )
                )}
              </div>
            </div>
{/* Saved configs */}
            {(showSaveConfig || savedConfigs.length > 0) && (
              <div className="orch-card">
                <div className="orch-card-header">
                  <div className="orch-card-title">Saved Configs</div>
                  {showSaveConfig && (
                    <button className="orch-btn xs ghost" onClick={() => { setConfigName(''); setShowSaveConfig(false); }}>
                      <X size={12} />Close
                    </button>
                  )}
                </div>
                <div className="orch-card-body">
                  {showSaveConfig && (
                    <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                      <input
                        className="orch-input"
                        value={configName}
                        onChange={(e) => setConfigName(e.target.value)}
                        placeholder="Config name"
                        onKeyDown={(e) => { if (e.key === 'Enter') handleSaveConfig(); }}
                      />
                      <button className="orch-btn primary" onClick={handleSaveConfig}>
                        <Save size={14} />Save
                      </button>
                    </div>
                  )}
                  {savedConfigs.length === 0 ? (
                    <EmptyState title="No saved configs" subtitle="Save the current prompt and parameters for reuse." />
                  ) : (
                    <div className="orch-list">
                      {savedConfigs.map((config) => (
                        <div key={config.id} className="orch-row" onClick={() => { loadConfigIntoGenerator(config); setTab('generator'); }}>
                          <div className="orch-row-main">
                            <div className="orch-row-title">
                              {config.name}
                              <span className="orch-chip blue">{config.mode}</span>
                            </div>
                            <div className="orch-row-sub">{config.prompt}</div>
                          </div>
                          <div className="orch-row-actions">
                            <button
                              className="orch-btn xs ghost"
                              onClick={(e) => { e.stopPropagation(); deleteConfig(config.id); }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
{showParams && (
            <div className="orch-card" style={{ height: 'fit-content' }}>
              <div className="orch-card-header">
                <div className="orch-card-title"><SlidersHorizontal size={14} />Parameters</div>
                <button className="orch-btn xs ghost" onClick={() => setShowParams(false)}><X size={12} />Close</button>
              </div>
              <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {MODEL3D_PRESET_CONFIGS.map((preset) => {
                    const active = params.steps === preset.params.steps && params.cfgScale === preset.params.cfgScale;
                    return (
                      <button
                        key={preset.id}
                        className={`orch-btn xs${active ? '' : ' ghost'}`}
                        onClick={() => setParams(preset.params)}
                        style={active ? { background: 'var(--accent)', color: '#fff' } : undefined}
                        title={preset.name}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <Field label="Steps">
                  <input
                    className="orch-input"
                    type="number"
                    min={1}
                    max={100}
                    value={params.steps ?? DEFAULT_STEPS}
                    onChange={(e) => setParams({ steps: Number(e.target.value) })}
                  />
                </Field>
                <Field label="CFG Scale">
                  <input
                    className="orch-input"
                    type="number"
                    step="0.5"
                    min={1}
                    max={20}
                    value={params.cfgScale ?? 7.5}
                    onChange={(e) => setParams({ cfgScale: Number(e.target.value) })}
                  />
                </Field>
                <Field label="Format">
                  <select
                    className="orch-select"
                    value={params.format ?? 'glb'}
                    onChange={(e) => setParams({ format: e.target.value as Model3DFormat })}
                  >
                    <option value="glb">GLB</option>
                    <option value="obj">OBJ</option>
                    <option value="ply">PLY</option>
                    <option value="splat">Splat</option>
                  </select>
                </Field>
                <Field label="Texture Resolution">
                  <select
                    className="orch-select"
                    value={params.textureResolution ?? 1024}
                    onChange={(e) => setParams({ textureResolution: Number(e.target.value) })}
                  >
                    <option value={512}>512</option>
                    <option value={1024}>1024</option>
                    <option value={2048}>2048</option>
                  </select>
                </Field>
                <Field label="Seed">
                  <input
                    className="orch-input"
                    type="number"
                    value={params.seed ?? ''}
                    onChange={(e) => setParams({ seed: e.target.value === '' ? undefined : Number(e.target.value) })}
                    placeholder="Random"
                  />
                </Field>
              </div>
            </div>
          )}
        </div>
      ) : (
<div className="orch-grid" style={{ gridTemplateColumns: selectedModel ? '1fr 340px' : '1fr', gap: 14 }}>
          <div className="orch-card">
            <div className="orch-card-header">
              <div className="orch-card-title">Generation History</div>
              {models.length > 0 && <button className="orch-btn xs ghost" onClick={clearModels}><Trash2 size={12} />Clear</button>}
            </div>
            <div className="orch-card-body">
              {models.length === 0 ? (
                <EmptyState title="No generation history" subtitle="Generated models will appear here." />
              ) : (
                <div className="orch-list">
                  {models.map((model) => (
                    <div key={model.id} className="orch-row" onClick={() => setSelectedModel(model)}>
                      <div className="orch-row-icon"><Box size={16} /></div>
                      <div className="orch-row-main">
                        <div className="orch-row-title">
                          {model.prompt}
                          <span className="orch-chip">{formatFor(model)}</span>
                          {model.seed != null && <span className="orch-chip blue">seed {model.seed}</span>}
                        </div>
                        <div className="orch-row-sub">{model.timestamp.toLocaleString()} &middot; {model.modelId}</div>
                      </div>
                      <div className="orch-row-actions">
                        <button className="orch-icon-btn" onClick={(e) => { e.stopPropagation(); toggleStar(model.id); }}>
                          <Star size={14} fill={isStarred(model.id) ? 'currentColor' : 'none'} />
                        </button>
                        <a href={model.url} download target="_blank" rel="noreferrer" className="orch-icon-btn ghost" onClick={(e) => e.stopPropagation()}>
                          <Download size={14} />
                        </a>
                        <button className="orch-icon-btn ghost" onClick={(e) => { e.stopPropagation(); handleRemoveModel(model.id); }}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          {selectedModel && (
            <ModelDetail
              model={selectedModel}
              isStarred={isStarred(selectedModel.id)}
              onStar={() => toggleStar(selectedModel.id)}
              onRemove={() => handleRemoveModel(selectedModel.id)}
              onLoadConfig={() => loadModelConfig(selectedModel)}
              onClose={() => setSelectedModel(null)}
            />
          )}
        </div>
      )}
    </div>
  );
}
type Model3DFormat = 'glb' | 'obj' | 'ply' | 'splat';

interface Model3DItem {
  id: string;
  url: string;
  prompt: string;
  negativePrompt?: string;
  params: { format?: Model3DFormat; steps?: number; cfgScale?: number; textureResolution?: number; seed?: number };
  modelId: string;
  timestamp: Date;
  seed?: number;
}

interface ModelDetailProps {
  model: {
    id: string;
    url: string;
    prompt: string;
    negativePrompt?: string;
    params: { format?: string; steps?: number; cfgScale?: number; textureResolution?: number };
    modelId: string;
    timestamp: Date;
    seed?: number;
  };
  isStarred: boolean;
  onStar: () => void;
  onRemove?: () => void;
  onLoadConfig?: () => void;
  onClose?: () => void;
}

function ModelDetail({ model, isStarred, onStar, onRemove, onLoadConfig, onClose }: ModelDetailProps) {
  const format = model.params.format ?? 'glb';
  const viewable = isViewable3DFormat(format);
  return (
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div className="orch-card-header">
        <div className="orch-card-title">Model Detail</div>
        {onClose && <button className="orch-btn xs ghost" onClick={onClose}><X size={12} />Close</button>}
      </div>
      <div style={{ padding: 12 }}>
        {viewable ? (
          <Model3DViewer
            src={model.url}
            alt={model.prompt}
            style={{ width: '100%', height: 280, borderRadius: 8, background: 'var(--bg-3)' }}
          />
        ) : (
          <div style={{ height: 280, borderRadius: 8, background: 'var(--bg-3)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--text-2)' }}>
            <Box size={48} />
            <span style={{ fontSize: 12 }}>Preview unavailable for {format.toUpperCase()} — download to view</span>
          </div>
        )}
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Field label="Prompt">
          <textarea className="orch-textarea" rows={2} value={model.prompt} readOnly />
        </Field>
        {model.negativePrompt && (
          <Field label="Negative Prompt">
            <textarea className="orch-textarea" rows={2} value={model.negativePrompt} readOnly />
          </Field>
        )}
        <div className="orch-grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <Field label="Format">
            <input className="orch-input" value={format.toUpperCase()} readOnly />
          </Field>
          <Field label="Model">
            <input className="orch-input" value={model.modelId} readOnly />
          </Field>
          {model.seed != null && (
            <Field label="Seed">
              <input className="orch-input" value={model.seed} readOnly />
            </Field>
          )}
          {model.params.steps != null && (
            <Field label="Steps">
              <input className="orch-input" value={model.params.steps} readOnly />
            </Field>
          )}
        </div>
        <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{model.timestamp.toLocaleString()}</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <a
            href={model.url}
            download
            target="_blank"
            rel="noreferrer"
            className="orch-btn primary"
            style={{ flex: 1 }}
          >
            <FileDown size={14} />Download
          </a>
          <button className="orch-btn" onClick={onStar} style={isStarred ? { color: 'var(--amber)' } : undefined}>
            <Star size={14} fill={isStarred ? 'currentColor' : 'none'} />
          </button>
          {onLoadConfig && (
            <button className="orch-btn" onClick={onLoadConfig} title="Load config into generator">
              <SlidersHorizontal size={14} />
            </button>
          )}
          {onRemove && (
            <button className="orch-btn ghost" onClick={onRemove} style={{ color: 'var(--red)' }}>
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
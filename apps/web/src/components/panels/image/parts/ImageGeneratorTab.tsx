import { Field, SubTab } from '@/components/ui/field';
import { ASPECT_RATIO_PRESETS } from '@/stores/imageStore';
import {
  Image as ImageIcon, Sparkles, Settings, Upload, Download, ZoomIn, Grid3X3,
  Trash2, RefreshCw, Save, Copy, Play, X, Workflow, FileText, FolderOpen, Star,
  SlidersHorizontal, Search, ArrowUpDown, Tag as TagIcon, FileDown, Move,
} from 'lucide-react';
import type { ImageGeneratorTabProps } from '../types';

export function ImageGeneratorTab({
  tab, showParams, setShowParams, params, setParams, prompt, setPrompt,
  negativePrompt, setNegativePrompt, mode, setMode, referenceImage, referenceImageFile,
  isGenerating, images, selectedImage, setSelectedImage, viewMode, density, setDensity,
  showStarsOnly, setShowStarsOnly, savedConfigs, showSaveConfig, setShowSaveConfig,
  configName, setConfigName, showTemplateMenu, setShowTemplateMenu, showSaveTemplate, setShowSaveTemplate,
  templateName, setTemplateName, promptTemplates, selectedWorkflowId, setSelectedWorkflowId,
  showWorkflowSelector, setShowWorkflowSelector, imageWorkflows, workflows,
  showAdvancedParams, setShowAdvancedParams, showDensityMenu, setShowDensityMenu,
  lightboxZoom, lightboxPan, handleLightboxWheel, handleLightboxMouseDown, handleLightboxMouseMove, handleLightboxMouseUp,
  fileInputRef, executionMode, handleGenerate, downloadImage, handleReferenceImageUpload,
  handleReferenceImageDrop, removeReferenceImage, handleAspectRatioSelect, handleSelectTemplate,
  handleSaveAsTemplate, handleBatchDownload, handleSaveConfig, handleLoadConfig, getGridTemplateColumns,
  pushToast, handleExportMetadata, toggleStar, isStarred, selectedHistoryImage, setSelectedHistoryImage,
}: ImageGeneratorTabProps) {
  return (
    <div className="orch-grid" style={{ gridTemplateColumns: showParams ? '1fr 280px' : '1fr', gap: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Workflow Selector */}
        <div className="orch-card" style={{ padding: '8px 14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500 }}>Workflow:</span>
            <div style={{ position: 'relative' }}>
              <button className="orch-btn xs" onClick={() => setShowWorkflowSelector(!showWorkflowSelector)} style={{ minWidth: 140, justifyContent: 'space-between' }}>
                <span>{selectedWorkflowId ? (workflows.find((w: any) => w.id === selectedWorkflowId)?.name ?? 'Unknown') : 'Default (Direct)'}</span>
                <span style={{ fontSize: 10, marginLeft: 6 }}>▼</span>
              </button>
              {showWorkflowSelector && (
                <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 20, minWidth: 240, background: 'var(--bg-1)', border: '1px solid var(--border-c)', borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.2)', padding: 4, marginTop: 4 }}>
                  <div className="orch-row" style={{ padding: '6px 8px', fontSize: 13, cursor: 'pointer', borderRadius: 4 }} onClick={() => { setSelectedWorkflowId(null); setShowWorkflowSelector(false); }}>
                    <Workflow size={14} /><span style={{ marginLeft: 6 }}>Default (Direct)</span>
                  </div>
                  {imageWorkflows.map((wf: any) => (
                    <div key={wf.id} className="orch-row" style={{ padding: '6px 8px', fontSize: 13, cursor: 'pointer', borderRadius: 4 }} onClick={() => { setSelectedWorkflowId(wf.id); setShowWorkflowSelector(false); }}>
                      <Workflow size={14} /><div style={{ marginLeft: 6, flex: 1 }}><div>{wf.name}</div><div style={{ fontSize: 11, color: 'var(--text-2)' }}>{wf.description.slice(0, 50)}</div></div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Aspect Ratio Presets */}
        <div className="orch-card" style={{ padding: '8px 14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500 }}>Aspect Ratio:</span>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {ASPECT_RATIO_PRESETS.map((preset: any) => {
                const isActive = params.width === preset.width && params.height === preset.height;
                return (
                  <button key={preset.label} className={'orch-btn xs' + (isActive ? '' : ' ghost')} onClick={() => handleAspectRatioSelect(preset)} title={preset.width + 'x' + preset.height} style={isActive ? { background: 'var(--accent)', color: '#fff' } : undefined}>
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Mode Toggle */}
        <div className="orch-card" style={{ padding: '8px 14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ display: 'flex', gap: 1, background: 'var(--bg-3)', borderRadius: 8, padding: 2 }}>
              <button className={'orch-btn sm' + (mode === 'text-to-image' ? '' : ' ghost')} onClick={() => setMode('text-to-image')} style={mode === 'text-to-image' ? { background: 'var(--accent)', color: '#fff' } : undefined}><Sparkles size={14} />Text to Image</button>
              <button className={'orch-btn sm' + (mode === 'image-to-image' ? '' : ' ghost')} onClick={() => setMode('image-to-image')} style={mode === 'image-to-image' ? { background: 'var(--accent)', color: '#fff' } : undefined}><ImageIcon size={14} />Image to Image</button>
            </div>
          </div>
        </div>

        {/* Prompt & Negative Prompt */}
        <div className="orch-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Field label="Prompt">
              <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Describe the image you want to generate..." style={{ width: '100%', resize: 'none', borderRadius: 8, border: '1px solid var(--border-c)', background: 'var(--bg-2)', padding: '8px 12px', fontSize: 13.5, color: 'var(--text-1)', outline: 'none', minHeight: 60, lineHeight: 1.5 }} rows={3} disabled={isGenerating} />
            </Field>
            <Field label="Negative Prompt">
              <textarea value={negativePrompt} onChange={(e) => setNegativePrompt(e.target.value)} placeholder="What to avoid in the image..." style={{ width: '100%', resize: 'none', borderRadius: 8, border: '1px solid var(--border-c)', background: 'var(--bg-2)', padding: '8px 12px', fontSize: 13.5, color: 'var(--text-1)', outline: 'none', minHeight: 40, lineHeight: 1.5 }} rows={2} disabled={isGenerating} />
            </Field>
          </div>
        </div>

        {/* Action Button */}
        <div className="orch-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12, color: 'var(--text-2)' }}>Mode: {executionMode}</span>
            <button className="orch-btn primary" onClick={handleGenerate} disabled={isGenerating || !prompt.trim()} style={{ minWidth: 140 }}>
              {isGenerating ? <><RefreshCw size={16} className="animate-spin" />Generating...</> : <><Sparkles size={16} />Generate</>}
            </button>
          </div>
        </div>

        {/* Image Gallery */}
        <div className="orch-card" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <div className="orch-card-header">
            <div className="orch-card-title"><ImageIcon size={14} />Results</div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              {images.some((img: any) => isStarred(img.id)) && (
                <button className={'orch-btn xs' + (showStarsOnly ? '' : ' ghost')} onClick={() => setShowStarsOnly(!showStarsOnly)}><Star size={12} />Starred</button>
              )}
              {images.length > 0 && (
                <>
                  <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{images.length} image{images.length !== 1 ? 's' : ''}</span>
                  <button className="orch-btn xs ghost" onClick={handleBatchDownload}><Download size={12} />Batch</button>
                </>
              )}
            </div>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
            {images.length === 0 ? (
              <div style={{ textAlign: 'center', color: 'var(--text-2)', padding: 40 }}>
                <ImageIcon size={40} style={{ opacity: 0.3, marginBottom: 12 }} />
                <p style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>No images generated yet</p>
                <p style={{ fontSize: 13 }}>Enter a prompt and click Generate</p>
              </div>
            ) : viewMode === 'grid' ? (
              <div style={{ display: 'grid', gridTemplateColumns: getGridTemplateColumns(), gap: density === 'compact' ? 6 : density === 'spacious' ? 14 : 10 }}>
                {(showStarsOnly ? images.filter((img: any) => isStarred(img.id)) : images).map((image: any) => (
                  <div key={image.id} style={{ aspectRatio: '1', borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border-c)', background: 'var(--bg-3)', cursor: 'pointer', position: 'relative' }} onClick={() => setSelectedImage(image)}>
                    <img src={image.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ textAlign: 'center' }}>
                {selectedImage ? (
                  <div>
                    <img src={selectedImage.url} alt="" style={{ maxWidth: '100%', maxHeight: '50vh', borderRadius: 8 }} />
                    <div style={{ marginTop: 10, fontSize: 13, color: 'var(--text-2)' }}>
                      <p>{selectedImage.prompt}</p>
                      <p style={{ fontSize: 12, marginTop: 4 }}>Seed: {selectedImage.seed ?? '-'} * Steps: {selectedImage.params.steps} * CFG: {selectedImage.params.cfgScale}</p>
                    </div>
                  </div>
                ) : (
                  <p style={{ color: 'var(--text-2)', padding: 32 }}>Select an image to view</p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Config Save Dialog */}
      {showSaveConfig && (
        <div className="orch-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>Save Configuration</span>
            <input className="orch-input" placeholder="Config name..." value={configName} onChange={(e) => setConfigName(e.target.value)} />
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="orch-btn primary" onClick={handleSaveConfig}>Save</button>
              <button className="orch-btn" onClick={() => setShowSaveConfig(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Template Save Dialog */}
      {showSaveTemplate && (
        <div className="orch-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>Save as Template</span>
            <input className="orch-input" placeholder="Template name..." value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="orch-btn primary" onClick={handleSaveAsTemplate}>Save</button>
              <button className="orch-btn" onClick={() => setShowSaveTemplate(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Parameters Panel */}
      {showParams && (
        <div className="orch-card" style={{ height: 'fit-content' }}>
          <div className="orch-card-header">
            <div className="orch-card-title">Parameters</div>
            <button className="orch-btn xs ghost" onClick={() => setShowParams(false)}><X size={12} />Close</button>
          </div>
          <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Field label="Width">
              <input className="orch-input" type="number" min={64} max={2048} step={64} value={params.width || 512} onChange={(e) => setParams({ ...params, width: parseInt(e.target.value, 10) || 512 })} />
            </Field>
            <Field label="Height">
              <input className="orch-input" type="number" min={64} max={2048} step={64} value={params.height || 512} onChange={(e) => setParams({ ...params, height: parseInt(e.target.value, 10) || 512 })} />
            </Field>
            <Field label={'Steps: ' + (params.steps || 20)}>
              <input type="range" min={1} max={50} value={params.steps || 20} onChange={(e) => setParams({ ...params, steps: parseInt(e.target.value) })} style={{ width: '100%' }} />
            </Field>
            <Field label={'CFG Scale: ' + (params.cfgScale || 7.5)}>
              <input type="range" min={1} max={20} step={0.5} value={params.cfgScale || 7.5} onChange={(e) => setParams({ ...params, cfgScale: parseFloat(e.target.value) })} style={{ width: '100%' }} />
            </Field>
            <Field label="Sampler">
              <select className="orch-select" value={params.sampler || 'euler'} onChange={(e) => setParams({ ...params, sampler: e.target.value })}>
                <option value="euler">Euler</option>
                <option value="euler_a">Euler Ancestral</option>
                <option value="dpmpp_2m">DPM++ 2M</option>
                <option value="ddim">DDIM</option>
              </select>
            </Field>
            <Field label="Seed">
              <div style={{ display: 'flex', gap: 6 }}>
                <input className="orch-input" type="number" value={params.seed ?? ''} onChange={(e) => setParams({ ...params, seed: e.target.value ? parseInt(e.target.value) : undefined })} placeholder="Random" />
                <button className="orch-btn xs ghost" onClick={() => setParams({ ...params, seed: Math.floor(Math.random() * 2147483647) })}>Random</button>
              </div>
            </Field>
          </div>
        </div>
      )}
    </div>
  );
}
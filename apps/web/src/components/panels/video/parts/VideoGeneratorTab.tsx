import { Field } from '@/components/ui/field';
import { Film, RefreshCw, Sparkles } from 'lucide-react';
import type { VideoGeneratorTabProps } from '../types';

export function VideoGeneratorTab({
  prompt, setPrompt, negativePrompt, setNegativePrompt, params, setParams, isGenerating,
  videos, selectedVideo, setSelectedVideo,
  savedConfigs, showSaveConfig, setShowSaveConfig,
  configName, setConfigName, showTemplateMenu, setShowTemplateMenu, showSaveTemplate, setShowSaveTemplate,
  templateName, setTemplateName, promptTemplates, executionMode, showParams, setShowParams,
  selectedResult, handleGenerate, downloadVideo,
  handleSaveAsTemplate, handleSaveConfig, handleLoadConfig, getGridTemplateColumns, handleSelectTemplate,
}: VideoGeneratorTabProps) {
  // Props reserved for future use (workflow integration, detail panel)
  void selectedResult; void downloadVideo; void handleSaveAsTemplate;
  void handleSaveConfig; void handleLoadConfig; void handleSelectTemplate;

  return (
    <div className="orch-grid" style={{ gridTemplateColumns: showParams ? '1fr 280px' : '1fr', gap: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="orch-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Field label="Prompt"><textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Describe the video..." style={{ width: '100%', resize: 'none', borderRadius: 8, border: '1px solid var(--border-c)', background: 'var(--bg-2)', padding: '8px 12px', fontSize: 13.5, color: 'var(--text-1)', outline: 'none', minHeight: 60, lineHeight: 1.5 }} rows={3} disabled={isGenerating} /></Field>
            <Field label="Negative Prompt"><textarea value={negativePrompt} onChange={(e) => setNegativePrompt(e.target.value)} placeholder="What to avoid..." style={{ width: '100%', resize: 'none', borderRadius: 8, border: '1px solid var(--border-c)', background: 'var(--bg-2)', padding: '8px 12px', fontSize: 13.5, color: 'var(--text-1)', outline: 'none', minHeight: 40, lineHeight: 1.5 }} rows={2} disabled={isGenerating} /></Field>
          </div>
        </div>
        <div className="orch-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12, color: 'var(--text-2)' }}>Mode: {executionMode}</span>
            <button className="orch-btn primary" onClick={handleGenerate} disabled={isGenerating || !prompt.trim()}>{isGenerating ? <><RefreshCw size={16} className="animate-spin" />Generating...</> : <><Sparkles size={16} />Generate</>}</button>
          </div>
        </div>
        <div className="orch-card" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <div className="orch-card-header"><div className="orch-card-title"><Film size={14} />Results</div></div>
          <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
            {videos.length === 0 ? (
              <div style={{ textAlign: 'center', color: 'var(--text-2)', padding: 40 }}><Film size={40} style={{ opacity: 0.3, marginBottom: 12 }} /><p style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>No videos generated yet</p></div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: getGridTemplateColumns(), gap: 10 }}>
                {videos.map((video) => (
                  <div key={video.id} style={{ borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border-c)', cursor: 'pointer' }} onClick={() => setSelectedVideo(video)}>
                    <video src={video.url} style={{ width: '100%', aspectRatio: '16/9', objectFit: 'cover' }} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

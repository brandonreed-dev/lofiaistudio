import type { Density } from '@/stores/audioStore';
import type { AudioModel } from '@lofiaistudio/shared';
import { Field } from '@/components/ui/field';
import {
  Mic, MicOff, Upload, Play, Pause, Trash2, Settings, Volume2,
  RefreshCw, Copy, Check, Save, FileText, FolderOpen, X, Grid3X3, Star,
} from 'lucide-react';
import type { ChangeEvent } from 'react';

interface AudioGeneratorTabProps {
  mode: string;
  setMode: (mode: 'stt' | 'tts') => void;
  isProcessing: boolean;
  showParams: boolean;
  setShowParams: (show: boolean) => void;
  audioFile: File | null;
  audioDataUrl: string | null;
  isRecording: boolean;
  text: string;
  setText: (text: string) => void;
  params: Record<string, unknown>;
  setParams: (params: Record<string, unknown>) => void;
  selectedSttModel: string | null;
  setSelectedSttModel: (id: string | null) => void;
  selectedTtsModel: string | null;
  setSelectedTtsModel: (id: string | null) => void;
  sttModels: AudioModel[];
  ttsModels: AudioModel[];
  activeSttModel: AudioModel | null;
  activeTtsModel: AudioModel | null;
  savedConfigs: Array<{ id: string; name: string; mode: string; params: Record<string, unknown>; sttModelId: string | null; ttsModelId: string | null; text?: string }>;
  showSaveConfig: boolean;
  setShowSaveConfig: (show: boolean) => void;
  configName: string;
  setConfigName: (name: string) => void;
  showTemplateMenu: boolean;
  setShowTemplateMenu: (show: boolean) => void;
  showSaveTemplate: boolean;
  setShowSaveTemplate: (show: boolean) => void;
  templateName: string;
  setTemplateName: (name: string) => void;
  promptTemplates: Array<{ id: string; name: string; text: string }>;
  errorMessage: string | null;
  transcriptions: Array<{ id: string; text: string; duration: number; audioFileName?: string; language?: string }>;
  clearTranscriptions: () => void;
  syntheses: Array<{ id: string; text: string; duration: number; audioUrl?: string; voice?: string }>;
  clearSyntheses: () => void;
  executionMode: string;
  fileInputRef: React.RefObject<HTMLInputElement>;
  density: Density;
  setDensity: (d: Density) => void;
  showDensityMenu: boolean;
  setShowDensityMenu: (show: boolean) => void;
  viewMode: 'grid' | 'list';
  currentlyPlaying: string | null;
  copiedId: string | null;
  handleFileUpload: (e: ChangeEvent<HTMLInputElement>) => void;
  startRecording: () => void;
  stopRecording: () => void;
  handleTranscribe: () => void;
  handleSynthesize: () => void;
  copyToClipboard: (text: string, id: string) => void;
  toggleStar: (id: string) => void;
  isStarred: (id: string) => boolean;
  togglePlayback: (url: string, id: string) => void;
  handleSaveConfig: () => void;
  handleLoadConfig: (config: { id: string; name: string; mode: string; params: Record<string, unknown>; sttModelId: string | null; ttsModelId: string | null; text?: string }) => void;
  handleSaveTemplate: () => void;
  handleInsertTemplate: (text: string) => void;
  getGridTemplateColumns: () => string;
  setSelectedResult: (result: unknown) => void;
  deleteConfig: (name: string) => void;
  deletePromptTemplate: (id: string) => void;
}

export function AudioGeneratorTab(props: AudioGeneratorTabProps) {
  const {
    mode, setMode, isProcessing, showParams, setShowParams,
    audioFile, audioDataUrl, isRecording, text, setText,
    params, setParams, selectedSttModel, setSelectedSttModel,
    selectedTtsModel, setSelectedTtsModel, sttModels, ttsModels,
    activeSttModel, activeTtsModel, savedConfigs,
    showSaveConfig, setShowSaveConfig, configName, setConfigName,
    showTemplateMenu, setShowTemplateMenu, showSaveTemplate, setShowSaveTemplate,
    templateName, setTemplateName, promptTemplates, errorMessage,
    transcriptions, clearTranscriptions, syntheses, clearSyntheses,
    executionMode, fileInputRef, density, setDensity, showDensityMenu, setShowDensityMenu,
    viewMode, currentlyPlaying, copiedId,
    handleFileUpload, startRecording, stopRecording, handleTranscribe, handleSynthesize,
    copyToClipboard, toggleStar, isStarred, togglePlayback, handleSaveConfig, handleLoadConfig,
    handleSaveTemplate, handleInsertTemplate, getGridTemplateColumns, setSelectedResult,
    deleteConfig, deletePromptTemplate,
  } = props;

  return (
    <div className="orch-grid" style={{ gridTemplateColumns: showParams ? '1fr 280px' : '1fr', gap: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Mode Toggle */}
        <div className="orch-card" style={{ padding: '8px 14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ display: 'flex', gap: 1, background: 'var(--bg-3)', borderRadius: 8, padding: 2 }}>
              <button
                className={`orch-btn sm${mode === 'stt' ? '' : ' ghost'}`}
                onClick={() => setMode('stt')}
                style={mode === 'stt' ? { background: 'var(--accent)', color: '#fff' } : undefined}
              >
                <Mic size={14} />Speech to Text
              </button>
              <button
                className={`orch-btn sm${mode === 'tts' ? '' : ' ghost'}`}
                onClick={() => setMode('tts')}
                style={mode === 'tts' ? { background: 'var(--accent)', color: '#fff' } : undefined}
              >
                <Volume2 size={14} />Text to Speech
              </button>
            </div>
          </div>
        </div>

        {/* STT Mode: Audio Input */}
        {mode === 'stt' && (
          <div className="orch-card" style={{ padding: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <span style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500 }}>Audio Input</span>
              <div style={{
                border: '2px dashed var(--border-c)', borderRadius: 8,
                padding: '24px 16px', textAlign: 'center',
                background: audioDataUrl ? 'var(--bg-2)' : 'transparent',
              }}>
                {audioDataUrl ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
                    <button
                      className={`orch-btn sm ${isRecording ? '' : 'ghost'}`}
                      onClick={isRecording ? stopRecording : startRecording}
                      style={isRecording ? { background: 'var(--red)', color: '#fff' } : undefined}
                    >
                      {isRecording ? <><MicOff size={14} />Stop Recording</> : <><Mic size={14} />Record</>}
                    </button>
                    <audio src={audioDataUrl} controls style={{ width: '100%', height: 36 }} />
                    {audioFile && <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{audioFile.name}</span>}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
                    {isRecording ? (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--red)' }}>
                          <div style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--red)', animation: 'pulse 1s infinite' }} />
                          <span style={{ fontSize: 13, fontWeight: 600 }}>Recording...</span>
                        </div>
                        <button className="orch-btn sm" onClick={stopRecording} style={{ background: 'var(--red)', color: '#fff' }}>
                          <MicOff size={14} />Stop Recording
                        </button>
                      </>
                    ) : (
                      <>
                        <Upload size={24} style={{ color: 'var(--text-3)' }} />
                        <span style={{ fontSize: 13, color: 'var(--text-2)' }}>Drop an audio file here or</span>
                        <label style={{ cursor: 'pointer' }}>
                          <input ref={fileInputRef} type="file" accept="audio/*" style={{ display: 'none' }} onChange={handleFileUpload} />
                          <span className="orch-btn sm"><Upload size={14} />Choose File</span>
                        </label>
                        <span style={{ fontSize: 11, color: 'var(--text-3)' }}>or click Record to capture microphone</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TTS Mode: Text Input */}
        {mode === 'tts' && (
          <div className="orch-card" style={{ padding: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500 }}>Text to Synthesize</span>
                <div style={{ display: 'flex', gap: 4 }}>
                  {promptTemplates.length > 0 && (
                    <div style={{ position: 'relative' }}>
                      <button className="orch-btn xs ghost" onClick={() => setShowTemplateMenu(!showTemplateMenu)}>
                        <FolderOpen size={12} />Templates
                      </button>
                      {showTemplateMenu && (
                        <div style={{
                          position: 'absolute', top: '100%', right: 0, zIndex: 10, minWidth: 200,
                          background: 'var(--bg-1)', border: '1px solid var(--border-c)', borderRadius: 8,
                          boxShadow: '0 4px 12px rgba(0,0,0,0.2)', padding: 4,
                        }}>
                          {promptTemplates.map((t) => (
                            <div
                              key={t.id}
                              className="orch-row"
                              style={{ padding: '6px 8px', fontSize: 13, cursor: 'pointer', borderRadius: 4 }}
                              onClick={() => handleInsertTemplate(t.text)}
                            >
                              <span style={{ flex: 1 }}>{t.name}</span>
                              <button
                                className="orch-icon-btn"
                                style={{ color: 'var(--text-3)', width: 20, height: 20 }}
                                onClick={(e) => { e.stopPropagation(); deletePromptTemplate(t.id); }}
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  <button className="orch-btn xs ghost" onClick={() => setShowSaveTemplate(true)} title="Save as template">
                    <FileText size={12} />Save
                  </button>
                </div>
              </div>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Enter text to convert to speech..."
                style={{
                  width: '100%', resize: 'none', borderRadius: 8,
                  border: '1px solid var(--border-c)', background: 'var(--bg-2)',
                  padding: '8px 12px', fontSize: 13.5, color: 'var(--text-1)',
                  outline: 'none', minHeight: 60, lineHeight: 1.5,
                }}
                rows={4}
                disabled={isProcessing}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
                  {text.length} characters · Model: {activeTtsModel?.name || 'None'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Action Button */}
        <div className="orch-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12, color: 'var(--text-2)' }}>Mode: {executionMode}</span>
            <button
              className="orch-btn primary"
              onClick={mode === 'stt' ? handleTranscribe : handleSynthesize}
              disabled={isProcessing || (mode === 'stt' ? !audioDataUrl || !activeSttModel : !text.trim() || !activeTtsModel)}
            >
              {isProcessing ? (
                <><RefreshCw size={16} className="animate-spin" /> {mode === 'stt' ? 'Transcribing...' : 'Synthesizing...'}</>
              ) : (
                <>{mode === 'stt' ? <Mic size={16} /> : <Volume2 size={16} />} {mode === 'stt' ? 'Transcribe' : 'Synthesize Speech'}</>
              )}
            </button>
          </div>
        </div>

        {/* Error Banner */}
        {errorMessage && (
          <div className="orch-card" style={{ padding: 12, border: '1px solid var(--red, #e74c3c)' }}>
            <p style={{ fontSize: 13, color: 'var(--red, #e74c3c)' }}><strong>Error:</strong> {errorMessage}</p>
            <p style={{ fontSize: 11, color: 'var(--text-2)', marginTop: 4 }}>Make sure the Qwen3 audio service is running on port 8001.</p>
          </div>
        )}

        {/* Results Gallery */}
        <div className="orch-card" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <div className="orch-card-header">
            <div className="orch-card-title">{mode === 'stt' ? <Mic size={14} /> : <Volume2 size={14} />}{mode === 'stt' ? 'Transcriptions' : 'Generated Audio'}</div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{mode === 'stt' ? transcriptions.length : syntheses.length} result{(mode === 'stt' ? transcriptions.length : syntheses.length) !== 1 ? 's' : ''}</span>
              <button className="orch-btn xs ghost" onClick={mode === 'stt' ? clearTranscriptions : clearSyntheses} style={{ color: 'var(--red)' }}><Trash2 size={12} />Clear</button>
            </div>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
            {mode === 'stt' && transcriptions.length === 0 && (
              <div style={{ textAlign: 'center', color: 'var(--text-2)', padding: 40 }}>
                <Mic size={40} style={{ opacity: 0.3, marginBottom: 12 }} />
                <p style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>No transcriptions yet</p>
                <p style={{ fontSize: 13 }}>Upload or record audio and click Transcribe</p>
              </div>
            )}
            {mode === 'tts' && syntheses.length === 0 && (
              <div style={{ textAlign: 'center', color: 'var(--text-2)', padding: 40 }}>
                <Volume2 size={40} style={{ opacity: 0.3, marginBottom: 12 }} />
                <p style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>No audio generated yet</p>
                <p style={{ fontSize: 13 }}>Enter text and click Synthesize Speech</p>
              </div>
            )}
            {viewMode === 'grid' && (
              <div style={{ display: 'grid', gridTemplateColumns: getGridTemplateColumns(), gap: density === 'compact' ? 6 : density === 'spacious' ? 14 : 10 }}>
                {(mode === 'stt' ? transcriptions : syntheses).map((result: any) => (
                  <div key={result.id} className="orch-row" style={{ cursor: 'pointer', flexDirection: 'column', alignItems: 'stretch', padding: 12, borderRadius: 8, border: '1px solid var(--border-c)' }} onClick={() => setSelectedResult(mode === 'stt' ? { type: 'transcription', data: result } : { type: 'synthesis', data: result })}>
                    <p style={{ fontSize: 13, lineHeight: 1.4, marginBottom: 8, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{result.text}</p>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-2)' }}>
                      <span>{result.duration.toFixed(1)}s</span>
                      {mode === 'tts' && result.audioUrl && <button className="orch-icon-btn" style={{ width: 24, height: 24, marginLeft: 'auto' }} onClick={(e) => { e.stopPropagation(); togglePlayback(result.audioUrl, result.id); }}>{currentlyPlaying === result.id ? <Pause size={12} /> : <Play size={12} />}</button>}
                      <button className="orch-icon-btn" onClick={(e) => { e.stopPropagation(); toggleStar(result.id); }}><Star size={12} fill={isStarred(result.id) ? 'currentColor' : 'none'} /></button>
                      <button className="orch-icon-btn" onClick={(e) => { e.stopPropagation(); copyToClipboard(result.text, result.id); }}>{copiedId === result.id ? <Check size={12} style={{ color: 'var(--green)' }} /> : <Copy size={12} />}</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {viewMode === 'list' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {(mode === 'stt' ? transcriptions : syntheses).map((result: any) => (
                  <div key={result.id} className="orch-row" style={{ cursor: 'pointer' }} onClick={() => setSelectedResult(mode === 'stt' ? { type: 'transcription', data: result } : { type: 'synthesis', data: result })}>
                    <div className="orch-row-icon">{mode === 'stt' ? <Mic size={14} /> : <Volume2 size={14} />}</div>
                    <div className="orch-row-main">
                      <div className="orch-row-title" style={{ fontSize: 13 }}>{result.text.slice(0, 80)}{result.text.length > 80 ? '...' : ''}</div>
                      <div className="orch-row-sub">{result.duration.toFixed(1)}s · {mode === 'stt' ? result.audioFileName : result.voice}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                      {mode === 'tts' && result.audioUrl && <button className="orch-icon-btn" onClick={(e) => { e.stopPropagation(); togglePlayback(result.audioUrl, result.id); }}>{currentlyPlaying === result.id ? <Pause size={12} /> : <Play size={12} />}</button>}
                      <button className="orch-icon-btn" onClick={(e) => { e.stopPropagation(); toggleStar(result.id); }}><Star size={12} fill={isStarred(result.id) ? 'currentColor' : 'none'} /></button>
                      <button className="orch-icon-btn" onClick={(e) => { e.stopPropagation(); copyToClipboard(result.text, result.id); }}>{copiedId === result.id ? <Check size={12} style={{ color: 'var(--green)' }} /> : <Copy size={12} />}</button>
                    </div>
                  </div>
                ))}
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
              <button className="orch-btn primary" onClick={handleSaveTemplate}>Save</button>
              <button className="orch-btn" onClick={() => setShowSaveTemplate(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Config Load Menu */}
      {savedConfigs.length > 0 && (
        <div className="orch-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>Saved Configs</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {savedConfigs.map((c) => (
                <div key={c.name} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <button className="orch-btn xs" onClick={() => handleLoadConfig(c)}>{c.name}</button>
                  <button className="orch-icon-btn" onClick={() => deleteConfig(c.name)}><Trash2 size={12} /></button>
                </div>
              ))}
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
            {mode === 'stt' ? (
              <Field label="STT Model">
                <select className="orch-select" value={selectedSttModel || ''} onChange={(e) => setSelectedSttModel(e.target.value || null)} disabled={sttModels.length === 0}>
                  {sttModels.length === 0 ? <option value="">No STT models available</option> : sttModels.map((model) => (
                    <option key={`${model.runtime}:${model.id}`} value={model.id}>{model.name} ({model.runtime})</option>
                  ))}
                </select>
              </Field>
            ) : (
              <Field label="TTS Model">
                <select className="orch-select" value={selectedTtsModel || ''} onChange={(e) => setSelectedTtsModel(e.target.value || null)} disabled={ttsModels.length === 0}>
                  {ttsModels.length === 0 ? <option value="">No TTS models available</option> : ttsModels.map((model) => (
                    <option key={`${model.runtime}:${model.id}`} value={model.id}>{model.name} ({model.runtime})</option>
                  ))}
                </select>
              </Field>
            )}
            {mode === 'stt' ? (
              <>
                <Field label="Language">
                  <select className="orch-select" value={(params as any).language || 'auto'} onChange={(e) => setParams({ ...params, language: e.target.value })}>
                    <option value="auto">Auto Detect</option>
                    <option value="en">English</option>
                    <option value="es">Spanish</option>
                    <option value="fr">French</option>
                    <option value="de">German</option>
                    <option value="it">Italian</option>
                    <option value="pt">Portuguese</option>
                    <option value="ru">Russian</option>
                    <option value="ja">Japanese</option>
                    <option value="ko">Korean</option>
                    <option value="zh">Chinese</option>
                  </select>
                </Field>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" id="translate" checked={(params as any).translate || false} onChange={(e) => setParams({ ...params, translate: e.target.checked })} />
                  <label htmlFor="translate" style={{ fontSize: 12, color: 'var(--text-1)' }}>Translate to English</label>
                </div>
              </>
            ) : (
              <>
                <Field label={`Speed: ${(params as any).speed || 1.0}x`}>
                  <input type="range" min="0.5" max="2" step="0.1" value={(params as any).speed || 1.0} onChange={(e) => setParams({ ...params, speed: parseFloat(e.target.value) })} style={{ width: '100%' }} />
                </Field>
                <Field label={`Pitch: ${(params as any).pitch || 1.0}x`}>
                  <input type="range" min="0.5" max="2" step="0.1" value={(params as any).pitch || 1.0} onChange={(e) => setParams({ ...params, pitch: parseFloat(e.target.value) })} style={{ width: '100%' }} />
                </Field>
                <Field label="Output Format">
                  <select className="orch-select" value={(params as any).outputFormat || 'wav'} onChange={(e) => setParams({ ...params, outputFormat: e.target.value as 'mp3' | 'wav' | 'ogg' })}>
                    <option value="wav">WAV</option>
                    <option value="mp3">MP3</option>
                    <option value="ogg">OGG</option>
                  </select>
                </Field>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
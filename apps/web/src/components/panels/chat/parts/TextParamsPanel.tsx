import { useCallback, useState } from 'react';
import { Field } from '../../../ui/field.js';
import { useChatStore } from '@/stores/chatStore';
import { useModelStore } from '@/stores';
import { summarizeChatSession } from '@/lib/services/chatService';

/**
 * Parameters sidebar for the chat tab. Owns the (session-local) summary
 * state; everything else comes from the stores. Zero props.
 */
export function TextParamsPanel() {
  const parameters = useChatStore((s) => s.parameters);
  const setParameters = useChatStore((s) => s.setParameters);
  const systemPrompt = useChatStore((s) => s.systemPrompt);
  const setSystemPrompt = useChatStore((s) => s.setSystemPrompt);
  const memory = useChatStore((s) => s.memory);
  const setMemory = useChatStore((s) => s.setMemory);
  const sttModel = useChatStore((s) => s.sttModel);
  const setSttModel = useChatStore((s) => s.setSttModel);
  const ttsModel = useChatStore((s) => s.ttsModel);
  const setTtsModel = useChatStore((s) => s.setTtsModel);
  const currentSessionId = useChatStore((s) => s.currentSessionId);
  const selectedTextModel = useModelStore((s) => s.selectedModel.text);
  const setSelectedModel = useModelStore((s) => s.setSelectedModel );
  const audioModels = useModelStore((s) => s.models.audio);
  const textModels = useModelStore((s) => s.models.text);

  const [summary, setSummary] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState(false);

  const handleSummarize = useCallback(async () => {
    if (!currentSessionId || summarizing) return;
    setSummarizing(true);
    setSummary(null);
    try {
      setSummary(await summarizeChatSession(currentSessionId));
    } catch {
      // ignore — the summary simply stays empty
    }
    setSummarizing(false);
  }, [currentSessionId, summarizing]);

  const sttModels = audioModels.filter((m) => m.type === 'stt');
  const ttsModels = audioModels.filter((m) => m.type === 'tts');

  return (
    <div className="orch-card orch-params-panel">
      <div className="orch-card-header">
        <div className="orch-card-title">Parameters</div>
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Field label="Model">
          {/* <div style={{ fontSize: 12, color: 'var(--text-2)', padding: '4px 0' }}>
            {selectedTextModel || 'No model selected'}
          </div> */}
          <select className="orch-select" value={selectedTextModel || ''} onChange={(e) => setSelectedModel("text", e.target.value || null)}>
            <option value="">Default STT Model</option>
            {textModels.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </Field>

        <Field label="Temperature">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="range" min="0" max="2" step="0.1" value={parameters.temperature || 0.7}
              onChange={(e) => setParameters({ temperature: parseFloat(e.target.value) })}
              style={{ flex: 1 }} />
            <span style={{ fontSize: 12, minWidth: 26 }}>{(parameters.temperature || 0.7).toFixed(1)}</span>
          </div>
        </Field>

        <Field label="Max Tokens">
          <input className="orch-input" type="number" value={parameters.maxTokens || 2048}
            onChange={(e) => setParameters({ maxTokens: parseInt(e.target.value) || 2048 })} />
        </Field>

        <Field label="Top P">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="range" min="0" max="1" step="0.05" value={parameters.topP || 0.9}
              onChange={(e) => setParameters({ topP: parseFloat(e.target.value) })}
              style={{ flex: 1 }} />
            <span style={{ fontSize: 12, minWidth: 26 }}>{(parameters.topP || 0.9).toFixed(2)}</span>
          </div>
        </Field>

        <Field label="System Prompt">
          <textarea className="orch-textarea" rows={4} value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)} placeholder="Optional system prompt..." />
        </Field>

        <Field label="STT Model (Voice Input)">
          <select className="orch-select" value={sttModel || ''} onChange={(e) => setSttModel(e.target.value || null)}>
            <option value="">Default STT Model</option>
            {sttModels.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </Field>

        <Field label="TTS Model (Voice Output)">
          <select className="orch-select" value={ttsModel || ''} onChange={(e) => setTtsModel(e.target.value || null)}>
            <option value="">Default TTS Model</option>
            {ttsModels.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </Field>

        {/* Summarization */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>Session Summary</span>
            <button className="orch-btn xs" onClick={handleSummarize}>
              {summarizing ? 'Summarizing...' : 'Summarize'}
            </button>
          </div>
          {summary && (
            <div style={{
              fontSize: 11, color: 'var(--text-2)', background: 'var(--bg-2)',
              border: '1px solid var(--border-c)', borderRadius: 6, padding: '6px 8px',
              lineHeight: 1.4,
            }}>{summary}</div>
          )}
        </div>        <div className="orch-memory-section">
          <div className="orch-memory-section-title">Chat Memory</div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>Enable Memory</span>
            <button
              className={`orch-toggle${memory.enabled ? ' on' : ''}`}
              onClick={() => setMemory({ enabled: !memory.enabled })}
            />
          </div>

          {memory.enabled && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Field label="Memory Mode">
                <select
                  className="orch-select"
                  value={memory.mode}
                  onChange={(e) => setMemory({ mode: e.target.value as 'summary' | 'window' | 'hybrid' })}
                >
                  <option value="window">Window (last N messages)</option>
                  <option value="summary">Summary (compressed)</option>
                  <option value="hybrid">Hybrid (summary + window)</option>
                </select>
              </Field>

              <Field label="Window Size">
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="range"
                    min="10"
                    max="200"
                    step="10"
                    value={memory.windowSize}
                    onChange={(e) => setMemory({ windowSize: parseInt(e.target.value) })}
                    style={{ flex: 1 }}
                  />
                  <span style={{ fontSize: 12, minWidth: 30 }}>{memory.windowSize}</span>
                </div>
              </Field>

              {memory.mode !== 'window' && (
                <Field label="Summary Frequency">
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input
                      type="range"
                      min="5"
                      max="100"
                      step="5"
                      value={memory.summaryFrequency}
                      onChange={(e) => setMemory({ summaryFrequency: parseInt(e.target.value) })}
                      style={{ flex: 1 }}
                    />
                    <span style={{ fontSize: 12, minWidth: 30 }}>Every {memory.summaryFrequency}</span>
                  </div>
                </Field>
              )}

              <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>
                {memory.mode === 'window' && `Only the last ${memory.windowSize} messages are included in context.`}
                {memory.mode === 'summary' && `Messages are periodically summarized and injected into the system prompt.`}
                {memory.mode === 'hybrid' && `Both a summary and the last ${memory.windowSize} messages are used.`}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

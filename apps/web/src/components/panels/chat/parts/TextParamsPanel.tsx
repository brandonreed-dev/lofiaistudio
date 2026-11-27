import { useState } from 'react';
import { useModels } from '@/lib/queries/models';
import { Save } from 'lucide-react';
import { Field } from '../../../ui/field';
import { Select, Textarea } from '@/components/ui/input';
import { useChatStore } from '@/stores/chatStore';
import { RUNTIME_LABELS } from '@lofiaistudio/shared';
import { TextModelParams } from '../../shared/params/TextModelParams';
import { SESSION_SUMMARY_FORMATS, type SessionSummaryFormat } from '../types';
import { TextTemplateSaveDialog } from './TextTemplateSaveDialog';

/**
 * Parameters sidebar for the chat tab.
 *
 * The provider → model → sampling controls live in the shared
 * {@link TextModelParams} (the same component the Inbox and Calendar panels open
 * from their model pill); this panel adds the chat-only extras — templates, the
 * system prompt, voice models, the session-summary format and chat memory.
 */
export function TextParamsPanel() {
  const systemPrompt = useChatStore((s) => s.systemPrompt);
  const setSystemPrompt = useChatStore((s) => s.setSystemPrompt);
  const memory = useChatStore((s) => s.memory);
  const setMemory = useChatStore((s) => s.setMemory);
  const sttModel = useChatStore((s) => s.sttModel);
  const setSttModel = useChatStore((s) => s.setSttModel);
  const ttsModel = useChatStore((s) => s.ttsModel);
  const setTtsModel = useChatStore((s) => s.setTtsModel);
  const sessionSummaryFormat = useChatStore((s) => s.sessionSummaryFormat);
  const setSessionSummaryFormat = useChatStore((s) => s.setSessionSummaryFormat);
  const templates = useChatStore((s) => s.templates);
  const applyTemplate = useChatStore((s) => s.applyTemplate);
  const { data: audioModels = [] } = useModels('audio');

  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  const handleTemplateChange = (id: string) => {
    if (!id) return;
    const template = templates.find((t) => t.id === id);
    if (template) applyTemplate(template);
    setSelectedTemplateId('');
  };

  const sttModels = audioModels.filter((m) => m.type === 'stt');
  const ttsModels = audioModels.filter((m) => m.type === 'tts');

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit overflow-y-auto">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">Parameters</div>
      </div>
      <div className="flex flex-col gap-3.5 p-4">
        <Field label="Templates">
          <Select
            value={selectedTemplateId}
            onChange={(e) => handleTemplateChange(e.target.value)}
            disabled={templates.length === 0}
          >
            <option value="">{templates.length === 0 ? 'No saved templates' : 'Select a template…'}</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>

        <TextModelParams />
        <Field label="System Prompt">
          <Textarea
            className="resize-y rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)]"
            rows={4}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            placeholder="Optional system prompt..."
          />
        </Field>

        <Field label="STT Model (Voice Input)">
          <Select value={sttModel || ''} onChange={(e) => setSttModel(e.target.value || null)}>
            <option value="">Default STT Model</option>
            {sttModels.map((m) => (
              <option key={`${m.runtime}:${m.id}`} value={m.id}>
                {m.name} · {RUNTIME_LABELS[m.runtime] ?? m.runtime}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="TTS Model (Voice Output)">
          <Select value={ttsModel || ''} onChange={(e) => setTtsModel(e.target.value || null)}>
            <option value="">Default TTS Model</option>
            {ttsModels.map((m) => (
              <option key={`${m.runtime}:${m.id}`} value={m.id}>
                {m.name} · {RUNTIME_LABELS[m.runtime] ?? m.runtime}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Session Summary">
          <Select
            value={sessionSummaryFormat}
            onChange={(e) => setSessionSummaryFormat(e.target.value as SessionSummaryFormat)}
          >
            {SESSION_SUMMARY_FORMATS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </Select>
        </Field>
        <div className="mt-1 border-t border-[var(--border-c)] pt-3">
          <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--text-3)]">Chat Memory</div>

          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-1)]">Enable Memory</span>
            <button
              className={
                memory.enabled
                  ? "relative h-[19px] w-[34px] shrink-0 cursor-pointer rounded-[10px] border-none p-0 transition-colors after:absolute after:top-0.5 after:h-[15px] after:w-[15px] after:rounded-full after:bg-white after:content-[''] bg-[var(--accent)] after:left-[17px]"
                  : "relative h-[19px] w-[34px] shrink-0 cursor-pointer rounded-[10px] border-none p-0 transition-colors after:absolute after:top-0.5 after:h-[15px] after:w-[15px] after:rounded-full after:bg-white after:content-[''] bg-[var(--bg-4)] after:left-0.5"
              }
              onClick={() => setMemory({ enabled: !memory.enabled })}
              role="switch"
              aria-checked={memory.enabled}
              aria-label="Enable memory"
            />
          </div>

          {memory.enabled && (
            <div className="flex flex-col gap-2.5">
              <Field label="Memory Mode">
                <Select value={memory.mode} onChange={(e) => setMemory({ mode: e.target.value as typeof memory.mode })}>
                  <option value="window">Window (last N messages)</option>
                  <option value="first">First message only</option>
                  <option value="last">Last message only</option>
                  <option value="first-last">First and last message</option>
                  <option value="summary">Summary (compressed)</option>
                  <option value="hybrid">Hybrid (summary + window)</option>
                </Select>
              </Field>

              {memory.mode === 'window' && (
                <Field label="Window Size">
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min="10"
                      max="200"
                      step="10"
                      value={memory.windowSize}
                      onChange={(e) => setMemory({ windowSize: parseInt(e.target.value) })}
                      className="flex-1"
                    />
                    <span className="min-w-[30px] text-xs">{memory.windowSize}</span>
                  </div>
                </Field>
              )}

              {(memory.mode === 'summary' || memory.mode === 'hybrid') && (
                <Field label="Summary Frequency">
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min="5"
                      max="100"
                      step="5"
                      value={memory.summaryFrequency}
                      onChange={(e) => setMemory({ summaryFrequency: parseInt(e.target.value) })}
                      className="flex-1"
                    />
                    <span className="min-w-[30px] text-xs">Every {memory.summaryFrequency}</span>
                  </div>
                </Field>
              )}

              <div className="mt-1 text-[11px] text-[var(--text-3)]">
                {memory.mode === 'window' && `Only the last ${memory.windowSize} messages are included in context.`}
                {memory.mode === 'first' && 'Only the first message in the conversation is kept as context.'}
                {memory.mode === 'last' && 'Only the most recent message is kept as context.'}
                {memory.mode === 'first-last' && 'The first and most recent messages are kept as context.'}
                {memory.mode === 'summary' &&
                  `Messages are periodically summarized and injected into the system prompt.`}
                {memory.mode === 'hybrid' && `Both a summary and the last ${memory.windowSize} messages are used.`}
              </div>
            </div>
          )}
        </div>

        <button
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] mt-1"
          onClick={() => setShowSaveTemplate(true)}
        >
          <Save size={14} />
          Save Template
        </button>

        <TextTemplateSaveDialog open={showSaveTemplate} onClose={() => setShowSaveTemplate(false)} />
      </div>
    </div>
  );
}

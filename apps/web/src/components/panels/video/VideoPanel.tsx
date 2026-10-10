import { useState } from 'react';
import { defined } from '@lofiaistudio/shared';
import { SubTab } from '@/components/ui/field';
import { useVideoStore, type GeneratedVideo } from '@/stores/videoStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { VideoPanelTab } from './types';
import { useVideoModels } from './hooks/useVideoModels';
import { useVideoGeneration } from './hooks/useVideoGeneration';
import { VideoGeneratorTab } from './parts/generator/VideoGeneratorTab';
import { VideoHistoryTab } from './parts/history/VideoHistoryTab';
import { VideoTemplatesTab } from './parts/templates/VideoTemplatesTab';

/**
 * Video panel root. Composes the focused hooks (models, generation) and owns
 * only the state that is truly cross-component: the active tab and the
 * parameters flag the header button shares. Everything else lives in
 * `useVideoStore` or in the part that renders it.
 */
export function VideoPanel() {
  useVideoModels();
  const { generate } = useVideoGeneration();

  const [tab, setTab] = useState<VideoPanelTab>('generator');
  const [showParams, setShowParams] = useState(false);

  const history = useVideoStore((s) => s.history);
  const savedConfigs = useVideoStore((s) => s.savedConfigs);
  const loadConfigIntoGenerator = useVideoStore((s) => s.loadConfigIntoGenerator);
  const setViewMode = useVideoStore((s) => s.setViewMode);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  /** Load a generated video's prompt/params into the generator and jump there. */
  const loadVideoConfig = (video: GeneratedVideo) => {
    loadConfigIntoGenerator({
      id: video.id,
      name: video.prompt,
      prompt: video.prompt,
      ...defined('negativePrompt', video.negativePrompt),
      params: { ...video.params },
      modelId: video.modelId,
      createdAt: video.timestamp.toISOString(),
    });
    setTab('generator');
    setShowParams(true);
    setViewMode('grid');
    pushToast('Loaded video config into generator');
  };

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <div className="mb-[22px] flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">Video</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            Generate videos with local models. Browse history, save templates, and reuse setups.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {tab === 'generator' && (
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
              onClick={() => setShowParams(!showParams)}
            >
              Parameters
            </button>
          )}
        </div>
      </div>
      <div className="mb-5 flex gap-0.5 border-b border-[var(--border-c)]">
        <SubTab active={tab === 'generator'} onClick={() => setTab('generator')}>
          Generator
        </SubTab>
        <SubTab active={tab === 'history'} onClick={() => setTab('history')}>
          History{' '}
          <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {history.length}
          </span>
        </SubTab>
        <SubTab active={tab === 'templates'} onClick={() => setTab('templates')}>
          Templates{' '}
          <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {savedConfigs.length}
          </span>
        </SubTab>
      </div>
      {tab === 'generator' && (
        <VideoGeneratorTab
          showParams={showParams}
          setShowParams={setShowParams}
          onLoadVideoConfig={loadVideoConfig}
          onGenerate={() => void generate()}
        />
      )}
      {tab === 'history' && <VideoHistoryTab onLoadVideoConfig={loadVideoConfig} />}
      {tab === 'templates' && <VideoTemplatesTab onLoadConfig={() => setTab('generator')} />}
    </div>
  );
}

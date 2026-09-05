import { useState, useRef, useEffect, useCallback, type ChangeEvent } from 'react';
import { useVideoStore, type SortOption, type Density, type SavedVideoConfig } from '@/stores/videoStore';
import { useModelStore, useAppStore } from '@/stores';

export function useVideoPanel() {
  const {
    prompt, setPrompt, negativePrompt, setNegativePrompt, params, setParams,
    isGenerating, setIsGenerating, videos, addVideo, clearVideos, selectedVideo, setSelectedVideo,
    history, clearHistory, removeFromHistory, starredIds, toggleStar, isStarred,
    tags, addTag, removeTag, getTags, searchQuery, setSearchQuery, sortBy, setSortBy,
    showStarsOnly, setShowStarsOnly, savedConfigs, saveConfig, deleteConfig, loadConfigIntoGenerator,
    promptTemplates, addPromptTemplate, deletePromptTemplate, density, setDensity,
    viewMode, setViewMode, lightboxZoom, setLightboxZoom, lightboxPan, setLightboxPan,
    isPanning, setIsPanning, panStart, setPanStart,
    selectedResult, setSelectedResult,
  } = useVideoStore();

  const { models, fetchModels } = useModelStore();
  const { executionMode } = useAppStore();

  const [tab, setTab] = useState<'generator' | 'history' | 'workflows'>('generator');
  const [showParams, setShowParams] = useState(false);
  const [showDensityMenu, setShowDensityMenu] = useState(false);
  const [showSaveConfig, setShowSaveConfig] = useState(false);
  const [configName, setConfigName] = useState('');
  const [showTemplateMenu, setShowTemplateMenu] = useState(false);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [currentlyPlaying, setCurrentlyPlaying] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => { fetchModels('video'); }, [fetchModels]);
  useEffect(() => { if (!selectedVideo) { setLightboxZoom(1); setLightboxPan({ x: 0, y: 0 }); } }, [selectedVideo]);

  const handleGenerate = useCallback(async () => {
    if (!prompt.trim() || isGenerating) return;
    setIsGenerating(true);
    try {
      const response = await fetch('/api/video/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, negativePrompt: negativePrompt || null, params: { ...params }, mode: 'local', execution_mode: executionMode }) });
      if (!response.ok) throw new Error('Generation failed: ' + response.statusText);
      const data = await response.json();
      addVideo({ id: crypto.randomUUID(), url: data.data.video_url || data.data.videoUrl, prompt, negativePrompt, params: { ...params }, modelId: data.data.modelId, duration: data.data.duration || 0, timestamp: new Date(), frames: data.data.frames || 0 });
      setPrompt('');
    } catch (err) { console.error('Video generation error:', err); } finally { setIsGenerating(false); }
  }, [prompt, negativePrompt, params, isGenerating, executionMode, addVideo, setPrompt, setIsGenerating]);

  const downloadVideo = async (url: string, filename: string) => { const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); };
  const handleExportMetadata = () => { const t = showStarsOnly ? history.filter((r) => isStarred(r.id)) : history; if (t.length === 0) return; const m = t.map((r) => ({ id: r.id, prompt: r.prompt, negativePrompt: r.negativePrompt, params: r.params, modelId: r.modelId, duration: r.duration, timestamp: r.timestamp, tags: getTags(r.id), starred: isStarred(r.id) })); const blob = new Blob([JSON.stringify(m, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'video-metadata-' + new Date().toISOString().slice(0, 10) + '.json'; a.click(); URL.revokeObjectURL(url); };
  const handleBatchDownload = async () => { const t = showStarsOnly ? history.filter((r) => isStarred(r.id)) : history; for (const r of t) { if (r.url) await downloadVideo(r.url, 'video-' + r.id.slice(0, 8) + '.mp4'); } };
  const filteredAndSortedHistory = (() => { let result = [...history]; if (showStarsOnly) result = result.filter((r) => isStarred(r.id)); if (searchQuery.trim()) { const q = searchQuery.toLowerCase(); result = result.filter((r) => r.prompt.toLowerCase().includes(q) || getTags(r.id).some((t) => t.includes(q))); } result.sort((a, b) => { const aTime = new Date(a.timestamp).getTime(); const bTime = new Date(b.timestamp).getTime(); switch (sortBy) { case 'oldest': return aTime - bTime; case 'duration-asc': return a.duration - b.duration; case 'duration-desc': return b.duration - a.duration; default: return bTime - aTime; } }); return result; })();
  const getGridTemplateColumns = () => { switch (density) { case 'compact': return 'repeat(auto-fill, minmax(200px, 1fr))'; case 'spacious': return 'repeat(auto-fill, minmax(350px, 1fr))'; default: return 'repeat(auto-fill, minmax(260px, 1fr))'; } };
  const handleSelectTemplate = (template: { id: string; name: string; prompt: string; negativePrompt?: string }) => { setPrompt(template.prompt); setNegativePrompt(template.negativePrompt || ''); setShowTemplateMenu(false); };
  const handleSaveAsTemplate = () => { if (!templateName.trim()) return; addPromptTemplate(templateName.trim(), prompt, negativePrompt || undefined); setTemplateName(''); setShowSaveTemplate(false); };
  const handleSaveConfig = () => { if (!configName.trim()) return; saveConfig(configName.trim(), prompt, negativePrompt, params, ''); setShowSaveConfig(false); setConfigName(''); };
  const handleLoadConfig = (config: SavedVideoConfig) => { loadConfigIntoGenerator(config); };
  const handleTagAdd = () => { if (!selectedResult || !tagInput.trim()) return; addTag(selectedResult.data.id, tagInput.trim()); setTagInput(''); };
  const handleTagRemove = (tag: string) => { if (!selectedResult) return; removeTag(selectedResult.data.id, tag); };
  const togglePlayback = (url: string, id: string) => { if (currentlyPlaying === id) { videoRef.current?.pause(); setCurrentlyPlaying(null); } else { if (videoRef.current) { videoRef.current.src = url; videoRef.current.play(); } setCurrentlyPlaying(id); } };
  const handleClearHistory = () => { clearHistory(); setSelectedResult(null); };

  return {
    tab, setTab, prompt, setPrompt, negativePrompt, setNegativePrompt, params, setParams,
    isGenerating, videos, addVideo, clearVideos, selectedVideo, setSelectedVideo,
    history, clearHistory, removeFromHistory, starredIds, toggleStar, isStarred,
    tags, addTag, removeTag, getTags, searchQuery, setSearchQuery, sortBy, setSortBy,
    showStarsOnly, setShowStarsOnly, savedConfigs, saveConfig, deleteConfig, loadConfigIntoGenerator,
    promptTemplates, addPromptTemplate, deletePromptTemplate, density, setDensity, viewMode, setViewMode,
    lightboxZoom, setLightboxZoom, lightboxPan, setLightboxPan, isPanning, setIsPanning, panStart, setPanStart,
    showDensityMenu, setShowDensityMenu, showSaveConfig, setShowSaveConfig, configName, setConfigName,
    showTemplateMenu, setShowTemplateMenu, showSaveTemplate, setShowSaveTemplate, templateName, setTemplateName,
    tagInput, setTagInput, currentlyPlaying, setCurrentlyPlaying, selectedResult, setSelectedResult,
    showParams, setShowParams, fileInputRef, videoRef, executionMode,
    handleGenerate, downloadVideo, handleExportMetadata, handleBatchDownload,
    filteredAndSortedHistory, getGridTemplateColumns, handleSelectTemplate, handleSaveAsTemplate,
    handleSaveConfig, handleLoadConfig, handleTagAdd, handleTagRemove, togglePlayback, handleClearHistory,
  };
}
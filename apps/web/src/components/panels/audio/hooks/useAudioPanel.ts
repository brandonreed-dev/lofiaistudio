import { useState, useRef, useEffect, useCallback, type ChangeEvent } from 'react';
import type { AudioModel } from '@lofiaistudio/shared';
import { convertBlobToWav } from '../audioEncoding';
import { useAudioStore, type AudioResult, type SortOption, type Density, type SavedAudioConfig } from '@/stores/audioStore';
import { useModelStore, useAppStore } from '@/stores';

type Tab = 'generator' | 'history' | 'workflows';

export function useAudioPanel() {
  const {
    mode,
    setMode,
    selectedSttModel,
    setSelectedSttModel,
    selectedTtsModel,
    setSelectedTtsModel,
    audioFile,
    audioDataUrl,
    isRecording,
    setAudioFile,
    setAudioDataUrl,
    setIsRecording,
    text,
    setText,
    params,
    setParams,
    isProcessing,
    setIsProcessing,
    transcriptions,
    addTranscription,
    clearTranscriptions,
    syntheses,
    addSynthesis,
    clearSyntheses,
    history,
    clearHistory,
    removeFromHistory,
    starredIds,
    toggleStar,
    isStarred,
    tags,
    addTag,
    removeTag,
    getTags,
    searchQuery,
    setSearchQuery,
    sortBy,
    setSortBy,
    showStarsOnly,
    setShowStarsOnly,
    savedConfigs,
    saveConfig,
    deleteConfig,
    loadConfigIntoGenerator,
    promptTemplates,
    addPromptTemplate,
    deletePromptTemplate,
    currentlyPlaying,
    setCurrentlyPlaying,
    selectedResult,
    setSelectedResult,
  } = useAudioStore();

  const { models, fetchModels } = useModelStore();
  const { executionMode } = useAppStore();

  const [tab, setTab] = useState<Tab>('generator');
  const [showParams, setShowParams] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showSaveConfig, setShowSaveConfig] = useState(false);
  const [configName, setConfigName] = useState('');
  const [showTemplateMenu, setShowTemplateMenu] = useState(false);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [showDensityMenu, setShowDensityMenu] = useState(false);
  const [density, setDensity] = useState<Density>('comfortable');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [lightboxPan, setLightboxPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const lightboxRef = useRef<HTMLDivElement>(null);

  const audioModels = models.audio as AudioModel[];
  const sttModels = audioModels.filter((model) => model.type === 'stt');
  const ttsModels = audioModels.filter((model) => model.type === 'tts');
  const activeSttModel = sttModels.find((model) => model.id === selectedSttModel) ?? null;
  const activeTtsModel = ttsModels.find((model) => model.id === selectedTtsModel) ?? null;

  useEffect(() => {
    fetchModels('audio');
  }, [fetchModels]);

  useEffect(() => {
    if (!selectedSttModel && sttModels.length > 0) {
      setSelectedSttModel(sttModels[0].id);
    }
  }, [selectedSttModel, setSelectedSttModel, sttModels]);

  useEffect(() => {
    if (!selectedTtsModel && ttsModels.length > 0) {
      setSelectedTtsModel(ttsModels[0].id);
    }
  }, [selectedTtsModel, setSelectedTtsModel, ttsModels]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isMod = e.ctrlKey || e.metaKey;
      if (!isMod && e.key === 'Escape') {
        if (selectedResult) setSelectedResult(null);
        else if (showSaveConfig) setShowSaveConfig(false);
        else if (showSaveTemplate) setShowSaveTemplate(false);
        else if (showTemplateMenu) setShowTemplateMenu(false);
        else if (showDensityMenu) setShowDensityMenu(false);
        return;
      }
      if (!isMod) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        if (tab === 'generator' && !isProcessing) {
          if (mode === 'stt') handleTranscribe();
          else handleSynthesize();
        }
      } else if (e.key === 's') {
        e.preventDefault();
        if (tab === 'generator' && (transcriptions.length > 0 || syntheses.length > 0)) {
          setShowSaveConfig(true);
        }
      } else if (e.key === '1') { e.preventDefault(); setTab('generator'); }
      else if (e.key === '2') { e.preventDefault(); setTab('history'); }
      else if (e.key === '3') { e.preventDefault(); setTab('workflows'); }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [isProcessing, tab, mode, selectedResult, showSaveConfig, showSaveTemplate, showTemplateMenu, showDensityMenu]);

  useEffect(() => {
    if (!selectedResult) {
      setLightboxZoom(1);
      setLightboxPan({ x: 0, y: 0 });
    }
  }, [selectedResult]);

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAudioFile(file);
    const reader = new FileReader();
    reader.onload = (event) => {
      setAudioDataUrl(event.target?.result as string);
    };
    reader.readAsDataURL(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];
      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mediaRecorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        try {
          const file = await convertBlobToWav(blob);
          const dataUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.readAsDataURL(file);
          });
          setAudioFile(file);
          setAudioDataUrl(dataUrl);
        } catch (err) {
          console.error('Audio conversion failed:', err);
          setErrorMessage('Audio conversion failed');
        }
        stream.getTracks().forEach((t) => t.stop());
      };
      mediaRecorder.start();
      setIsRecording(true);
    } catch (err) {
      console.error('Failed to start recording:', err);
      setErrorMessage('Microphone access denied');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  const downloadAudio = async (url: string, filename: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
  };

  const handleTranscribe = useCallback(async () => {
    if (!audioFile || !selectedSttModel) return;
    setIsProcessing(true);
    setErrorMessage(null);
    try {
      const formData = new FormData();
      formData.append('file', audioFile);
      formData.append('model', selectedSttModel);
      formData.append('language', params.language || 'auto');
      formData.append('translate', String(params.translate || false));
      formData.append('mode', 'local');
      formData.append('execution_mode', executionMode);
      const response = await fetch('/api/audio/transcribe', { method: 'POST', body: formData });
      if (!response.ok) throw new Error(`Transcription failed: ${response.statusText}`);
      const result = await response.json();
      addTranscription({
        id: crypto.randomUUID(),
        text: result.text,
        duration: result.duration || 0,
        language: result.language,
        audioFileName: audioFile.name,
        timestamp: new Date(),
      });
      setAudioFile(null);
      setAudioDataUrl(null);
    } catch (err) {
      console.error('Transcription error:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Transcription failed');
    } finally {
      setIsProcessing(false);
    }
  }, [audioFile, selectedSttModel, params.language, params.translate, executionMode, addTranscription, setAudioFile, setAudioDataUrl, setIsProcessing, setErrorMessage]);

  const handleSynthesize = useCallback(async () => {
    if (!text || !selectedTtsModel) return;
    setIsProcessing(true);
    setErrorMessage(null);
    try {
      const response = await fetch('/api/audio/synthesize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          model: selectedTtsModel,
          speed: params.speed || 1.0,
          pitch: params.pitch || 1.0,
          output_format: params.outputFormat || 'wav',
          mode: 'local',
          execution_mode: executionMode,
        }),
      });
      if (!response.ok) throw new Error(`Synthesis failed: ${response.statusText}`);
      const result = await response.json();
      const audioUrl = result.audio_url || result.audioUrl;
      addSynthesis({
        id: crypto.randomUUID(),
        text,
        voice: result.voice || 'default',
        duration: result.duration || 0,
        audioUrl,
        timestamp: new Date(),
      });
      setText('');
    } catch (err) {
      console.error('Synthesis error:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Synthesis failed');
    } finally {
      setIsProcessing(false);
    }
  }, [text, selectedTtsModel, params.speed, params.pitch, params.outputFormat, executionMode, addSynthesis, setText, setIsProcessing, setErrorMessage]);

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleExportMetadata = () => {
    const targets = showStarsOnly ? history.filter((r) => isStarred(r.data.id)) : history;
    if (targets.length === 0) return;
    const metadata = targets.map((r) => {
      const id = r.data.id;
      return {
        id,
        type: r.type,
        ...(r.type === 'transcription'
          ? { text: r.data.text, duration: r.data.duration, language: r.data.language, audioFileName: r.data.audioFileName }
          : { text: r.data.text, duration: r.data.duration, voice: r.data.voice }),
        tags: getTags(id),
        starred: isStarred(id),
        timestamp: r.data.timestamp,
      };
    });
    const blob = new Blob([JSON.stringify(metadata, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audio-metadata-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleBatchDownload = async () => {
    const targets = showStarsOnly ? history.filter((r) => isStarred(r.data.id)) : history;
    for (const r of targets) {
      if (r.type === 'synthesis' && r.data.audioUrl) {
        await downloadAudio(r.data.audioUrl, `speech-${r.data.id.slice(0, 8)}.wav`);
      }
    }
  };

  const filteredAndSortedHistory = (() => {
    let result = [...history];
    if (showStarsOnly) result = result.filter((r) => isStarred(r.data.id));
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter((r) => {
        const text = r.data.text;
        return text.toLowerCase().includes(q) ||
          (r.type === 'transcription' ? r.data.audioFileName : r.data.voice).toLowerCase().includes(q) ||
          getTags(r.data.id).some((t) => t.includes(q));
      });
    }
    result.sort((a, b) => {
      const aTime = new Date(a.data.timestamp).getTime();
      const bTime = new Date(b.data.timestamp).getTime();
      switch (sortBy) {
        case 'oldest': return aTime - bTime;
        case 'duration-asc': return a.data.duration - b.data.duration;
        case 'duration-desc': return b.data.duration - a.data.duration;
        default: return bTime - aTime;
      }
    });
    return result;
  })();

  const getGridTemplateColumns = () => {
    switch (density) {
      case 'compact': return 'repeat(auto-fill, minmax(200px, 1fr))';
      case 'spacious': return 'repeat(auto-fill, minmax(350px, 1fr))';
      default: return 'repeat(auto-fill, minmax(260px, 1fr))';
    }
  };

  const handleTagAdd = (resultId: string) => {
    if (tagInput.trim()) {
      addTag(resultId, tagInput.trim());
      setTagInput('');
    }
  };

  const handleTagRemove = (resultId: string, tag: string) => {
    removeTag(resultId, tag);
  };

  const handleSaveConfig = () => {
    if (configName.trim()) {
      saveConfig(configName.trim(), mode, params, selectedSttModel, selectedTtsModel, text);
      setConfigName('');
      setShowSaveConfig(false);
    }
  };

  const handleLoadConfig = (config: SavedAudioConfig) => {
    loadConfigIntoGenerator(config);
  };

  const handleSaveTemplate = () => {
    if (templateName.trim() && text) {
      addPromptTemplate(templateName.trim(), text);
      setTemplateName('');
      setShowSaveTemplate(false);
    }
  };

  const handleInsertTemplate = (templateText: string) => {
    setText(templateText);
    setShowTemplateMenu(false);
  };

  const handleClearHistory = () => {
    clearHistory();
    setSelectedResult(null);
  };

  const togglePlayback = (audioUrl: string, id: string) => {
    if (audioRef.current) {
      if (currentlyPlaying === id) {
        audioRef.current.pause();
        setCurrentlyPlaying(null);
      } else {
        audioRef.current.src = audioUrl;
        audioRef.current.play();
        setCurrentlyPlaying(id);
      }
    }
  };

  return {
    tab, setTab,
    mode, setMode,
    isProcessing,
    showParams, setShowParams,
    audioFile, audioDataUrl,
    isRecording,
    text, setText,
    params, setParams,
    selectedSttModel, setSelectedSttModel,
    selectedTtsModel, setSelectedTtsModel,
    sttModels, ttsModels,
    activeSttModel, activeTtsModel,
    savedConfigs,
    showSaveConfig, setShowSaveConfig,
    configName, setConfigName,
    showTemplateMenu, setShowTemplateMenu,
    showSaveTemplate, setShowSaveTemplate,
    templateName, setTemplateName,
    promptTemplates,
    errorMessage,
    transcriptions, clearTranscriptions,
    syntheses, clearSyntheses,
    executionMode,
    history,
    filteredAndSortedHistory,
    searchQuery, setSearchQuery,
    sortBy, setSortBy,
    showStarsOnly, setShowStarsOnly,
    viewMode, setViewMode,
    density, setDensity,
    showDensityMenu, setShowDensityMenu,
    copiedId,
    tagInput, setTagInput,
    starredIds,
    selectedResult, setSelectedResult,
    lightboxZoom, setLightboxZoom,
    lightboxPan, setLightboxPan,
    isPanning, setIsPanning,
    panStart, setPanStart,
    currentlyPlaying, setCurrentlyPlaying,
    fileInputRef, audioRef, mediaRecorderRef, lightboxRef,
    handleFileUpload,
    startRecording,
    stopRecording,
    handleTranscribe,
    handleSynthesize,
    copyToClipboard,
    downloadAudio,
    handleExportMetadata,
    handleBatchDownload,
    toggleStar,
    isStarred,
    getTags,
    togglePlayback,
    handleTagAdd,
    handleTagRemove,
    handleSaveConfig,
    handleLoadConfig,
    handleSaveTemplate,
    handleInsertTemplate,
    handleClearHistory,
    getGridTemplateColumns,
    removeFromHistory,
    deleteConfig,
    deletePromptTemplate,
  };
}
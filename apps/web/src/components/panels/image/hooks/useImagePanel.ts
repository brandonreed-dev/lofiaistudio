import { useState, useRef, useEffect } from 'react';
import { useImageStore, type SortOption, type Density, type SavedImageConfig } from '@/stores/imageStore';
import { useModelStore, useAppStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

export function useImagePanel() {
  const {
    params, setParams,
    prompt, setPrompt,
    negativePrompt, setNegativePrompt,
    mode, setMode,
    referenceImage, setReferenceImage,
    referenceImageFile, setReferenceImageFile,
    isGenerating, setIsGenerating,
    images, addImages, clearImages,
    selectedImage, setSelectedImage,
    viewMode, setViewMode,
    density, setDensity,
    savedConfigs, saveConfig, deleteConfig, loadConfigIntoGenerator,
    promptTemplates, addPromptTemplate, deletePromptTemplate,
    starredIds, toggleStar, isStarred,
    tags, addTag, removeTag, getTags,
    selectedWorkflowId, setSelectedWorkflowId,
    workflowOverrides, setWorkflowOverrides, resetWorkflowOverrides,
    workflowPresets, addWorkflowPreset, deleteWorkflowPreset,
  } = useImageStore();

  const { selectedModel, fetchModels } = useModelStore();
  const { executionMode } = useAppStore();
  const { workflows, updateEntity, pushToast } = useOrchestrationStore();

  const [tab, setTab] = useState<'generator' | 'history' | 'workflows'>('generator');
  const [showParams, setShowParams] = useState(false);
  const [showAdvancedParams, setShowAdvancedParams] = useState(false);
  const [showSaveConfig, setShowSaveConfig] = useState(false);
  const [showStarsOnly, setShowStarsOnly] = useState(false);
  const [configName, setConfigName] = useState('');
  const [selectedHistoryImage, setSelectedHistoryImage] = useState<typeof images[number] | null>(null);
  const [showTemplateMenu, setShowTemplateMenu] = useState(false);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [tagInput, setTagInput] = useState('');
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [lightboxPan, setLightboxPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });
  const [showDensityMenu, setShowDensityMenu] = useState(false);
  const [showWorkflowSelector, setShowWorkflowSelector] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lightboxRef = useRef<HTMLDivElement>(null);
  const [selectedWfId, setSelectedWfId] = useState<string | null>(null);

  const imageWorkflows = workflows.filter((wf) => wf.nodes.some((n) => n.type === 'model.image'));

  useEffect(() => { if (selectedModel) fetchModels('image'); }, [fetchModels, selectedModel]);
  useEffect(() => { if (!selectedImage) { setLightboxZoom(1); setLightboxPan({ x: 0, y: 0 }); } }, [selectedImage]);

  const resetLightboxView = () => { setLightboxZoom(1); setLightboxPan({ x: 0, y: 0 }); };
  const handleLightboxWheel = (e: React.WheelEvent) => { e.preventDefault(); setLightboxZoom((z) => Math.min(Math.max(z + (e.deltaY > 0 ? -0.2 : 0.2), 0.5), 4)); };
  const handleLightboxMouseDown = (e: React.MouseEvent) => { if (lightboxZoom > 1) { setIsPanning(true); setPanStart({ x: e.clientX - lightboxPan.x, y: e.clientY - lightboxPan.y }); } };
  const handleLightboxMouseMove = (e: React.MouseEvent) => { if (isPanning) setLightboxPan({ x: e.clientX - panStart.x, y: e.clientY - panStart.y }); };
  const handleLightboxMouseUp = () => setIsPanning(false);

  const handleGenerate = async () => {
    if (!prompt.trim() || isGenerating || !selectedModel.image) return;
    if (mode === 'image-to-image' && !referenceImage) { pushToast('Please upload a reference image for image-to-image mode'); return; }
    setIsGenerating(true);
    try {
      if (selectedWorkflowId) {
        const body: Record<string, unknown> = { trigger: 'manual', inputs: { prompt, negativePrompt: negativePrompt || null, params: { ...params }, ...workflowOverrides } };
        if (mode === 'image-to-image' && referenceImage) body.inputs = { ...body.inputs as Record<string, unknown>, referenceImage };
        const response = await fetch('/api/workflows/${selectedWorkflowId}/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const data = await response.json();
        if (data.success) {
          const run = data.data;
          if (run.output?.images) {
            const newImages = run.output.images.map((url: string, index: number) => ({
              id: crypto.randomUUID(), url, prompt, negativePrompt, params: { ...params }, modelId: selectedModel.image!, timestamp: new Date(), seed: run.output.seeds?.[index],
            }));
            addImages(newImages);
          } else { pushToast('Workflow completed but produced no images'); }
        } else { pushToast('Workflow failed: ' + data.error); }
      } else {
        const body: Record<string, unknown> = { prompt, negative_prompt: negativePrompt || null, params: { ...params }, model_id: selectedModel.image, mode: 'local', execution_mode: executionMode };
        if (mode === 'image-to-image' && referenceImageFile) {
          const formData = new FormData();
          Object.entries(body).forEach(([k, v]) => formData.append(k, typeof v === 'string' ? v : JSON.stringify(v)));
          formData.append('reference_image', referenceImageFile);
          const response = await fetch('/api/image/generate', { method: 'POST', body: formData });
          const data = await response.json();
          if (data.success) {
            const newImages = data.data.images.map((url: string, index: number) => ({
              id: crypto.randomUUID(), url, prompt, negativePrompt, params: { ...params }, modelId: selectedModel.image!, timestamp: new Date(), seed: data.data.seeds?.[index],
            }));
            addImages(newImages);
          } else { console.error('Generation failed:', data.error); pushToast('Generation failed: ' + data.error); }
        } else {
          const response = await fetch('/api/image/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          const data = await response.json();
          if (data.success) {
            const newImages = data.data.images.map((url: string, index: number) => ({
              id: crypto.randomUUID(), url, prompt, negativePrompt, params: { ...params }, modelId: selectedModel.image!, timestamp: new Date(), seed: data.data.seeds?.[index],
            }));
            addImages(newImages);
          } else { console.error('Generation failed:', data.error); pushToast('Generation failed: ' + data.error); }
        }
      }
    } catch (error) {
      console.error('Failed to generate image:', error);
      pushToast('Failed to generate image. Make sure ComfyUI is running.');
    } finally { setIsGenerating(false); }
  };

  const downloadImage = async (url: string, filename: string) => {
    try {
      const response = await fetch(url); const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = blobUrl; a.download = filename; a.click();
      URL.revokeObjectURL(blobUrl);
    } catch (error) { console.error('Failed to download image:', error); }
  };

  const handleReferenceImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => { setReferenceImage(event.target?.result as string); setReferenceImageFile(file); };
    reader.readAsDataURL(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };
  const handleReferenceImageDrop = (e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (event) => { setReferenceImage(event.target?.result as string); setReferenceImageFile(file); };
      reader.readAsDataURL(file);
    }
  };
  const removeReferenceImage = () => { setReferenceImage(null); setReferenceImageFile(null); };
  const handleAspectRatioSelect = (preset: { width: number; height: number }) => { setParams({ ...params, width: preset.width, height: preset.height }); };
  const handleSelectTemplate = (template: { id: string; name: string; prompt: string; negativePrompt?: string }) => { setPrompt(template.prompt); setNegativePrompt(template.negativePrompt || ''); setShowTemplateMenu(false); };
  const handleSaveAsTemplate = () => { if (!templateName.trim()) return; addPromptTemplate({ name: templateName.trim(), prompt, negativePrompt: negativePrompt || undefined }); setTemplateName(''); setShowSaveTemplate(false); };
  const handleBatchDownload = async () => { const t = showStarsOnly ? images.filter((img) => isStarred(img.id)) : images; if (t.length === 0) return; for (const img of t) { await downloadImage(img.url, 'image-' + img.id.slice(0, 8) + '.png'); } pushToast('Downloading ' + t.length + ' image' + (t.length !== 1 ? 's' : '')); };
  const handleExportMetadata = () => { const t = showStarsOnly ? images.filter((img) => isStarred(img.id)) : images; if (t.length === 0) return; const m = t.map((img) => ({ id: img.id, prompt: img.prompt, negativePrompt: img.negativePrompt, params: img.params, modelId: img.modelId, seed: img.seed, timestamp: img.timestamp, tags: getTags(img.id), starred: isStarred(img.id) })); const blob = new Blob([JSON.stringify(m, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'image-metadata-' + new Date().toISOString().slice(0, 10) + '.json'; a.click(); URL.revokeObjectURL(url); };
  const handleSaveConfig = () => { if (!configName.trim()) return; saveConfig(configName || 'Config ' + (savedConfigs.length + 1), prompt, negativePrompt, mode, params); setShowSaveConfig(false); setConfigName(''); };
  const handleLoadConfig = (config: SavedImageConfig) => { loadConfigIntoGenerator(config); };
  const handleTagAdd = () => { if (!selectedHistoryImage || !tagInput.trim()) return; addTag(selectedHistoryImage.id, tagInput.trim()); setTagInput(''); };
  const handleTagRemove = (tag: string) => { if (!selectedHistoryImage) return; removeTag(selectedHistoryImage.id, tag); };

  const filteredAndSortedImages = (() => {
    let result = [...images];
    if (showStarsOnly) result = result.filter((img) => isStarred(img.id));
    if (searchQuery.trim()) { const q = searchQuery.toLowerCase(); result = result.filter((img) => img.prompt.toLowerCase().includes(q) || getTags(img.id).some((t) => t.includes(q))); }
    result.sort((a, b) => { switch (sortBy) { case 'oldest': return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(); case 'seed-asc': return (a.seed ?? 0) - (b.seed ?? 0); case 'seed-desc': return (b.seed ?? 0) - (a.seed ?? 0); case 'resolution-asc': return ((a.params.width ?? 0) * (a.params.height ?? 0)) - ((b.params.width ?? 0) * (b.params.height ?? 0)); case 'resolution-desc': return ((b.params.width ?? 0) * (b.params.height ?? 0)) - ((a.params.width ?? 0) * (a.params.height ?? 0)); case 'steps-asc': return (a.params.steps ?? 0) - (b.params.steps ?? 0); case 'steps-desc': return (b.params.steps ?? 0) - (a.params.steps ?? 0); default: return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(); } });
    return result;
  })();

  const getGridTemplateColumns = () => { switch (density) { case 'compact': return 'repeat(auto-fill, minmax(120px, 1fr))'; case 'spacious': return 'repeat(auto-fill, minmax(220px, 1fr))'; default: return 'repeat(auto-fill, minmax(160px, 1fr))'; } }

  return {
    tab, setTab, params, setParams, prompt, setPrompt, negativePrompt, setNegativePrompt,
    mode, setMode, referenceImage, setReferenceImage, referenceImageFile, setReferenceImageFile,
    isGenerating, setIsGenerating, images, addImages, clearImages, selectedImage, setSelectedImage,
    viewMode, setViewMode, density, setDensity, savedConfigs, saveConfig, deleteConfig, loadConfigIntoGenerator,
    promptTemplates, addPromptTemplate, deletePromptTemplate, starredIds, toggleStar, isStarred,
    tags, addTag, removeTag, getTags, selectedWorkflowId, setSelectedWorkflowId,
    workflowOverrides, setWorkflowOverrides, resetWorkflowOverrides, workflowPresets, addWorkflowPreset, deleteWorkflowPreset,
    selectedHistoryImage, setSelectedHistoryImage, showParams, setShowParams, showAdvancedParams, setShowAdvancedParams,
    showSaveConfig, setShowSaveConfig, showStarsOnly, setShowStarsOnly, configName, setConfigName,
    showTemplateMenu, setShowTemplateMenu, showSaveTemplate, setShowSaveTemplate, templateName, setTemplateName,
    searchQuery, setSearchQuery, sortBy, setSortBy, tagInput, setTagInput,
    lightboxZoom, setLightboxZoom, lightboxPan, setLightboxPan, isPanning, setIsPanning, panStart, setPanStart,
    showDensityMenu, setShowDensityMenu, showWorkflowSelector, setShowWorkflowSelector,
    fileInputRef, lightboxRef, selectedWfId, setSelectedWfId, imageWorkflows, executionMode,
    handleLightboxWheel, handleLightboxMouseDown, handleLightboxMouseMove, handleLightboxMouseUp, resetLightboxView,
    handleGenerate, downloadImage, handleReferenceImageUpload, handleReferenceImageDrop, removeReferenceImage,
    handleAspectRatioSelect, handleSelectTemplate, handleSaveAsTemplate, handleBatchDownload, handleExportMetadata,
    handleSaveConfig, handleLoadConfig, handleTagAdd, handleTagRemove, filteredAndSortedImages, getGridTemplateColumns,
    pushToast, updateEntity, workflows,
  };
}
import { SubTab } from '@/components/ui/field';
import { useImagePanel } from './hooks/useImagePanel';
import { ImageGeneratorTab } from './parts/ImageGeneratorTab';
import { ImageHistoryTab } from './parts/ImageHistoryTab';

export function ImagePanel() {
  const {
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
  } = useImagePanel();

  const imageCount = images.length;
  const configCount = savedConfigs.length;

  return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Image</h1>
          <p className="orch-view-subtitle">Generate images with local models. Browse history, save configs, and edit image generation workflows.</p>
        </div>
        <div className="orch-view-actions">
          {tab === 'generator' && (
            <>
              {images.length > 0 && (<button className="orch-btn" onClick={() => setShowSaveConfig(true)}>Save Config</button>)}
              <button className="orch-btn" onClick={() => setShowParams(!showParams)}>Parameters</button>
            </>
          )}
        </div>
      </div>
      <div className="orch-subtabs">
        <SubTab active={tab === 'generator'} onClick={() => setTab('generator')}>Generator</SubTab>
        <SubTab active={tab === 'history'} onClick={() => setTab('history')}>History <span className="count">{imageCount}</span></SubTab>
        <SubTab active={tab === 'workflows'} onClick={() => setTab('workflows')}>Workflows <span className="count">{imageWorkflows.length + configCount}</span></SubTab>
      </div>
      {tab === 'generator' && <ImageGeneratorTab
        tab={tab} showParams={showParams} setShowParams={setShowParams}
        params={params} setParams={setParams} prompt={prompt} setPrompt={setPrompt}
        negativePrompt={negativePrompt} setNegativePrompt={setNegativePrompt}
        mode={mode} setMode={setMode} referenceImage={referenceImage} referenceImageFile={referenceImageFile}
        isGenerating={isGenerating} images={images} selectedImage={selectedImage} setSelectedImage={setSelectedImage}
        viewMode={viewMode} density={density} setDensity={setDensity}
        showStarsOnly={showStarsOnly} setShowStarsOnly={setShowStarsOnly}
        savedConfigs={savedConfigs} showSaveConfig={showSaveConfig} setShowSaveConfig={setShowSaveConfig}
        configName={configName} setConfigName={setConfigName}
        showTemplateMenu={showTemplateMenu} setShowTemplateMenu={setShowTemplateMenu}
        showSaveTemplate={showSaveTemplate} setShowSaveTemplate={setShowSaveTemplate}
        templateName={templateName} setTemplateName={setTemplateName}
        promptTemplates={promptTemplates} selectedWorkflowId={selectedWorkflowId} setSelectedWorkflowId={setSelectedWorkflowId}
        showWorkflowSelector={showWorkflowSelector} setShowWorkflowSelector={setShowWorkflowSelector}
        imageWorkflows={imageWorkflows} workflows={workflows}
        showAdvancedParams={showAdvancedParams} setShowAdvancedParams={setShowAdvancedParams}
        showDensityMenu={showDensityMenu} setShowDensityMenu={setShowDensityMenu}
        lightboxZoom={lightboxZoom} lightboxPan={lightboxPan}
        handleLightboxWheel={handleLightboxWheel} handleLightboxMouseDown={handleLightboxMouseDown}
        handleLightboxMouseMove={handleLightboxMouseMove} handleLightboxMouseUp={handleLightboxMouseUp}
        fileInputRef={fileInputRef} executionMode={executionMode}
        handleGenerate={handleGenerate} downloadImage={downloadImage}
        handleReferenceImageUpload={handleReferenceImageUpload} handleReferenceImageDrop={handleReferenceImageDrop}
        removeReferenceImage={removeReferenceImage} handleAspectRatioSelect={handleAspectRatioSelect}
        handleSelectTemplate={handleSelectTemplate} handleSaveAsTemplate={handleSaveAsTemplate}
        handleBatchDownload={handleBatchDownload} handleSaveConfig={handleSaveConfig} handleLoadConfig={handleLoadConfig}
        getGridTemplateColumns={getGridTemplateColumns} pushToast={pushToast} handleExportMetadata={handleExportMetadata}
        toggleStar={toggleStar} isStarred={isStarred} selectedHistoryImage={selectedHistoryImage} setSelectedHistoryImage={setSelectedHistoryImage}
      />}
      {tab === 'history' && <ImageHistoryTab
        images={images} filteredAndSortedImages={filteredAndSortedImages}
        selectedHistoryImage={selectedHistoryImage} setSelectedHistoryImage={setSelectedHistoryImage}
        searchQuery={searchQuery} setSearchQuery={setSearchQuery} sortBy={sortBy} setSortBy={setSortBy}
        showStarsOnly={showStarsOnly} setShowStarsOnly={setShowStarsOnly}
        savedConfigs={savedConfigs} promptTemplates={promptTemplates}
        tagInput={tagInput} setTagInput={setTagInput} toggleStar={toggleStar} isStarred={isStarred} getTags={getTags}
        handleBatchDownload={handleBatchDownload} handleExportMetadata={handleExportMetadata}
        handleLoadConfig={handleLoadConfig} deleteConfig={deleteConfig} deletePromptTemplate={deletePromptTemplate}
        clearImages={clearImages} handleTagAdd={handleTagAdd} handleTagRemove={handleTagRemove}
        pushToast={pushToast} downloadImage={downloadImage}
        viewMode={viewMode} density={density} getGridTemplateColumns={getGridTemplateColumns}
      />}
      {tab === 'workflows' && (
        <div className="orch-card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-2)' }}>
          <p>Workflow editor coming soon.</p>
        </div>
      )}
    </div>
  );
}

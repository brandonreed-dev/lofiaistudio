import { SubTab } from '@/components/ui/field';
import { useVideoPanel } from './hooks/useVideoPanel';
import { VideoGeneratorTab } from './parts/VideoGeneratorTab';
import { VideoHistoryTab } from './parts/VideoHistoryTab';

export function VideoPanel() {
  const {
    tab, setTab, prompt, setPrompt, negativePrompt, setNegativePrompt, params, setParams,
    isGenerating, videos, addVideo, clearVideos, selectedVideo, setSelectedVideo,
    history, clearHistory, removeFromHistory, starredIds, toggleStar, isStarred,
    tags, addTag, removeTag, getTags, searchQuery, setSearchQuery, sortBy, setSortBy,
    showStarsOnly, setShowStarsOnly, savedConfigs, saveConfig, deleteConfig, loadConfigIntoGenerator,
    promptTemplates, addPromptTemplate, deletePromptTemplate, density, setDensity, viewMode, setViewMode,
    lightboxZoom, setLightboxZoom, lightboxPan, setLightboxPan, isPanning, setIsPanning, panStart, setPanStart,
    showDensityMenu, setShowDensityMenu, showSaveConfig, setShowSaveConfig, configName, setConfigName,
    showTemplateMenu, setShowTemplateMenu, showSaveTemplate, setShowSaveTemplate, templateName, setTemplateName,
    tagInput, setTagInput, selectedResult, setSelectedResult,
    showParams, setShowParams, fileInputRef, videoRef, executionMode,
    handleGenerate, downloadVideo, handleExportMetadata, handleBatchDownload,
    filteredAndSortedHistory, getGridTemplateColumns, handleSelectTemplate, handleSaveAsTemplate,
    handleSaveConfig, handleLoadConfig, handleTagAdd, handleTagRemove, togglePlayback, handleClearHistory,
  } = useVideoPanel();

  const historyCount = history.length;
  const configCount = savedConfigs.length;

  return (
    <div className="orch-view">
      <video ref={videoRef} />
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Video</h1>
          <p className="orch-view-subtitle">Generate videos with local models. Browse history, save configs, and manage prompt templates.</p>
        </div>
        <div className="orch-view-actions">
          {tab === 'generator' && (
            <>
              {videos.length > 0 && (<button className="orch-btn" onClick={() => setShowSaveConfig(true)}>Save Config</button>)}
              <button className="orch-btn" onClick={() => setShowParams(!showParams)}>Parameters</button>
            </>
          )}
        </div>
      </div>
      <div className="orch-subtabs">
        <SubTab active={tab === 'generator'} onClick={() => setTab('generator')}>Generator</SubTab>
        <SubTab active={tab === 'history'} onClick={() => setTab('history')}>History <span className="count">{historyCount}</span></SubTab>
        <SubTab active={tab === 'workflows'} onClick={() => setTab('workflows')}>Workflows <span className="count">{configCount}</span></SubTab>
      </div>
      {tab === 'generator' && <VideoGeneratorTab
        prompt={prompt} setPrompt={setPrompt} negativePrompt={negativePrompt} setNegativePrompt={setNegativePrompt}
        params={params} setParams={setParams} isGenerating={isGenerating}
        videos={videos} selectedVideo={selectedVideo} setSelectedVideo={setSelectedVideo}
        viewMode={viewMode} density={density} setDensity={setDensity}
        showStarsOnly={showStarsOnly} setShowStarsOnly={setShowStarsOnly}
        savedConfigs={savedConfigs} showSaveConfig={showSaveConfig} setShowSaveConfig={setShowSaveConfig}
        configName={configName} setConfigName={setConfigName}
        showTemplateMenu={showTemplateMenu} setShowTemplateMenu={setShowTemplateMenu}
        showSaveTemplate={showSaveTemplate} setShowSaveTemplate={setShowSaveTemplate}
        templateName={templateName} setTemplateName={setTemplateName}
        promptTemplates={promptTemplates} executionMode={executionMode} showParams={showParams} setShowParams={setShowParams}
        selectedResult={selectedResult} handleGenerate={handleGenerate} downloadVideo={downloadVideo}
        handleSaveAsTemplate={handleSaveAsTemplate} handleSaveConfig={handleSaveConfig} handleLoadConfig={handleLoadConfig}
        getGridTemplateColumns={getGridTemplateColumns} handleSelectTemplate={handleSelectTemplate}
      />}
      {tab === 'history' && <VideoHistoryTab
        history={history} filteredAndSortedHistory={filteredAndSortedHistory}
        selectedResult={selectedResult} setSelectedResult={setSelectedResult}
        searchQuery={searchQuery} setSearchQuery={setSearchQuery} sortBy={sortBy} setSortBy={setSortBy}
        showStarsOnly={showStarsOnly} setShowStarsOnly={setShowStarsOnly}
        tagInput={tagInput} setTagInput={setTagInput} toggleStar={toggleStar} isStarred={isStarred}
        getTags={getTags} togglePlayback={togglePlayback}
        downloadVideo={downloadVideo} removeFromHistory={removeFromHistory}
        handleTagAdd={handleTagAdd} handleTagRemove={handleTagRemove} handleExportMetadata={handleExportMetadata}
        handleBatchDownload={handleBatchDownload} handleClearHistory={handleClearHistory}
      />}
      {tab === 'workflows' && (
        <div className="orch-card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-2)' }}>
          <p>Workflow integrations coming soon.</p>
        </div>
      )}
    </div>
  );
}

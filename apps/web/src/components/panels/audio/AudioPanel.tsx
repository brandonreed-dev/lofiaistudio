import { SubTab } from '@/components/ui/field';
import { useAudioPanel } from './hooks/useAudioPanel';
import { AudioGeneratorTab } from './parts/AudioGeneratorTab';
import { AudioHistoryTab } from './parts/AudioHistoryTab';

export function AudioPanel() {
  const {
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
    selectedResult, setSelectedResult,
    currentlyPlaying, setCurrentlyPlaying,
    fileInputRef, audioRef,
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
    handleSaveConfig,
    handleLoadConfig,
    handleSaveTemplate,
    handleInsertTemplate,
    handleClearHistory,
    handleTagAdd,
    handleTagRemove,
    getGridTemplateColumns,
    removeFromHistory,
    deleteConfig,
    deletePromptTemplate,
  } = useAudioPanel();

  const historyCount = history.length;
  const configCount = savedConfigs.length;

  return (
    <div className="orch-view">
      <audio ref={audioRef} />
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Audio</h1>
          <p className="orch-view-subtitle">Speech-to-text transcription and text-to-speech synthesis with local Qwen3 models.</p>
        </div>
        <div className="orch-view-actions">
          {tab === 'generator' && (
            <>
              {(transcriptions.length > 0 || syntheses.length > 0) && (
                <button className="orch-btn" onClick={() => setShowSaveConfig(true)}>Save Config</button>
              )}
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
      {tab === 'generator' && <AudioGeneratorTab
        mode={mode} setMode={setMode} isProcessing={isProcessing}
        showParams={showParams} setShowParams={setShowParams}
        audioFile={audioFile} audioDataUrl={audioDataUrl} isRecording={isRecording}
        text={text} setText={setText} params={params as any} setParams={setParams}
        selectedSttModel={selectedSttModel} setSelectedSttModel={setSelectedSttModel}
        selectedTtsModel={selectedTtsModel} setSelectedTtsModel={setSelectedTtsModel}
        sttModels={sttModels} ttsModels={ttsModels}
        activeSttModel={activeSttModel} activeTtsModel={activeTtsModel}
        savedConfigs={savedConfigs as any}
        showSaveConfig={showSaveConfig} setShowSaveConfig={setShowSaveConfig}
        configName={configName} setConfigName={setConfigName}
        showTemplateMenu={showTemplateMenu} setShowTemplateMenu={setShowTemplateMenu}
        showSaveTemplate={showSaveTemplate} setShowSaveTemplate={setShowSaveTemplate}
        templateName={templateName} setTemplateName={setTemplateName}
        promptTemplates={promptTemplates} errorMessage={errorMessage}
        transcriptions={transcriptions} clearTranscriptions={clearTranscriptions}
        syntheses={syntheses} clearSyntheses={clearSyntheses}
        executionMode={executionMode} fileInputRef={fileInputRef}
        density={density} setDensity={setDensity}
        showDensityMenu={showDensityMenu} setShowDensityMenu={setShowDensityMenu}
        viewMode={viewMode} currentlyPlaying={currentlyPlaying} copiedId={copiedId}
        handleFileUpload={handleFileUpload} startRecording={startRecording}
        stopRecording={stopRecording} handleTranscribe={handleTranscribe}
        handleSynthesize={handleSynthesize} copyToClipboard={copyToClipboard}
        toggleStar={toggleStar} isStarred={isStarred} togglePlayback={togglePlayback}
        handleSaveConfig={handleSaveConfig} handleLoadConfig={handleLoadConfig as any}
        handleSaveTemplate={handleSaveTemplate} handleInsertTemplate={handleInsertTemplate}
        getGridTemplateColumns={getGridTemplateColumns} setSelectedResult={setSelectedResult as any}
        deleteConfig={deleteConfig} deletePromptTemplate={deletePromptTemplate}
      />}
      {tab === 'history' && <AudioHistoryTab
        history={history} filteredAndSortedHistory={filteredAndSortedHistory}
        selectedResult={selectedResult} searchQuery={searchQuery} setSearchQuery={setSearchQuery}
        sortBy={sortBy} setSortBy={setSortBy} showStarsOnly={showStarsOnly}
        setShowStarsOnly={setShowStarsOnly} savedConfigs={savedConfigs}
        promptTemplates={promptTemplates} tagInput={tagInput} setTagInput={setTagInput}
        copiedId={copiedId} currentlyPlaying={currentlyPlaying}
        toggleStar={toggleStar} isStarred={isStarred} getTags={getTags}
        togglePlayback={togglePlayback} copyToClipboard={copyToClipboard}
        downloadAudio={downloadAudio} handleExportMetadata={handleExportMetadata}
        handleBatchDownload={handleBatchDownload} handleClearHistory={handleClearHistory}
        removeFromHistory={removeFromHistory} handleTagAdd={handleTagAdd}
        handleTagRemove={handleTagRemove} setSelectedResult={setSelectedResult as any}
        handleLoadConfig={handleLoadConfig} deleteConfig={deleteConfig}
        deletePromptTemplate={deletePromptTemplate} setText={setText}
        setMode={setMode as any} setTab={setTab as any}
      />}
      {tab === 'workflows' && (
        <div className="orch-card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-2)' }}>
          <p>Workflow integrations coming soon.</p>
        </div>
      )}
    </div>
  );
}

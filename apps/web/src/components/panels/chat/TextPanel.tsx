import { SubTab } from '@/components/ui/field.js';
import { Settings, Download, FileText, MessageSquare, Plus, Users, Search } from 'lucide-react';
import { GroupChatPanel } from './GroupChatPanel.js';
import { ConversationSearch } from './ConversationSearch.js';
import { useTextPanel } from './hooks/useTextPanel';
import { TextChatTab } from './parts/TextChatTab';
import { TextParamsPanel } from './parts/TextParamsPanel';
import { TextHistoryTab } from './parts/TextHistoryTab';
import { TextTemplatesOverlay } from './parts/TextTemplatesOverlay';

export function TextPanel() {
  const t = useTextPanel();
  const {
    // Used by TextPanel itself
    tab, setTab, currentSessionId, messages, memory, isGenerating, streamingContent,
    showParams, setShowParams, showTemplates, setShowTemplates,
    showSearch, setShowSearch, sessionCount,
    handleNewChat, exportConversation,
    // Passed to parts
    selectedModel, ttsModel, sttModel,
    handleReply, handleEdit, handleDelete, handleReact,
    replyToId, setReplyToId, messagesEndRef,
    contextDocs, removeContextDoc,
    input, setInput, handleSubmit, handleFileUpload, handleVoiceTranscription,
    agents, handleAgentMention,
    parameters, systemPrompt, setSystemPrompt,
    setSttModel, setTtsModel, setMemory,
    summary, setSummary, summarizing, setSummarizing,
    sessions, setCurrentSession,
    sessionEntries,
    showFolderManager, setShowFolderManager,
    editingSessionId, setEditingSessionId, editSessionName, setEditSessionName,
    handleStartRename, handleSaveRename, handleBranchSession, handleSelectSession, refreshHistory,
    templates, setShowSaveTemplate, showSaveTemplate,
    templateName, setTemplateName, applyTemplate, deleteTemplate, saveAsTemplate, setContextDocs,
  } = t;

  return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Text</h1>
          <p className="orch-view-subtitle">
            AI chat platform with voice, memory, agent integration, and multi-agent group conversations.
          </p>
        </div>
        <div className="orch-view-actions">
          {tab === 'chat' && currentSessionId && (
            <>
              <button className="orch-btn" onClick={() => setShowSearch(true)} title="Search (Cmd+K)">
                <Search size={14} />
              </button>
              <button className="orch-btn primary" onClick={handleNewChat} title="New Chat">
                <Plus size={14} />
              </button>
            </>
          )}
          {tab === 'history' && (
            <button className="orch-btn primary" onClick={handleNewChat}>
              <Plus size={14} />New Chat
            </button>
          )}
          {tab === 'chat' && currentSessionId && (
            <>
              <button className="orch-btn" onClick={() => setShowTemplates(!showTemplates)}>
                <FileText size={14} />Templates
              </button>
              {messages.length > 0 && (
                <button className="orch-btn" onClick={() => exportConversation('md')}>
                  <Download size={14} />Export
                </button>
              )}
              <button className="orch-btn" onClick={() => setShowParams(!showParams)}>
                <Settings size={14} />Parameters
              </button>
            </>
          )}
        </div>
      </div>

      <div className="orch-subtabs">
        <SubTab active={tab === 'chat'} onClick={() => setTab('chat')}>
          <MessageSquare size={13} />Chat
        </SubTab>
        <SubTab active={tab === 'group'} onClick={() => setTab('group')}>
          <Users size={13} />Group Chat
        </SubTab>
        <SubTab active={tab === 'history'} onClick={() => setTab('history')}>
          History <span className="count">{sessionCount}</span>
        </SubTab>
      </div>

      {tab === 'chat' && (
        <div className="orch-grid" style={{ gridTemplateColumns: showParams ? '1fr 280px' : '1fr', gap: 14 }}>
          <TextChatTab
            currentSessionId={currentSessionId} messages={messages} isGenerating={isGenerating}
            streamingContent={streamingContent} memory={memory} selectedModel={selectedModel}
            ttsModel={ttsModel} handleReply={handleReply} handleEdit={handleEdit}
            handleDelete={handleDelete} handleReact={handleReact} replyToId={replyToId}
            setReplyToId={setReplyToId} messagesEndRef={messagesEndRef}
            contextDocs={contextDocs} removeContextDoc={removeContextDoc}
            input={input} setInput={setInput} handleSubmit={handleSubmit}
            handleFileUpload={handleFileUpload} handleVoiceTranscription={handleVoiceTranscription}
            agents={agents} handleAgentMention={handleAgentMention} sttModel={sttModel}
          />
          {showParams && <TextParamsPanel
            selectedModel={selectedModel} parameters={parameters} systemPrompt={systemPrompt}
            setSystemPrompt={setSystemPrompt} sttModel={sttModel} setSttModel={setSttModel}
            ttsModel={ttsModel} setTtsModel={setTtsModel} memory={memory} setMemory={setMemory}
            currentSessionId={currentSessionId} summary={summary} setSummary={setSummary}
            summarizing={summarizing} setSummarizing={setSummarizing}
          />}
        </div>
      )}

      {tab === 'group' && (
        <GroupChatPanel />
      )}

      {tab === 'history' && (
        <TextHistoryTab
          sessions={sessions} currentSessionId={currentSessionId} setCurrentSession={setCurrentSession}
          setTab={setTab} sessionEntries={sessionEntries} sessionCount={sessionCount}
          showFolderManager={showFolderManager} setShowFolderManager={setShowFolderManager}
          editingSessionId={editingSessionId} setEditingSessionId={setEditingSessionId}
          editSessionName={editSessionName} setEditSessionName={setEditSessionName}
          handleStartRename={handleStartRename} handleSaveRename={handleSaveRename}
          handleBranchSession={handleBranchSession} handleSelectSession={handleSelectSession}
          refreshHistory={refreshHistory}
        />
      )}

      <TextTemplatesOverlay
        input={input} templates={templates} showTemplates={showTemplates}
        setShowTemplates={setShowTemplates} showSaveTemplate={showSaveTemplate}
        setShowSaveTemplate={setShowSaveTemplate} templateName={templateName}
        setTemplateName={setTemplateName} applyTemplate={applyTemplate}
        deleteTemplate={deleteTemplate} saveAsTemplate={saveAsTemplate}
      />

      {showSearch && (
        <ConversationSearch
          onClose={() => setShowSearch(false)}
          onNavigate={t.handleSearchNavigate}
        />
      )}
    </div>
  );
}

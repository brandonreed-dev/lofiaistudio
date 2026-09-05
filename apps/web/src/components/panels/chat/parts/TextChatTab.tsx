import type { ChatMessage as ChatMessageType } from '@lofiaistudio/shared';
import { ChatMessage } from '../../../chat/ChatMessage.js';
import { ChatInput } from '../../../chat/ChatInput.js';
import { MessageSquare, FileText } from 'lucide-react';
import type { TextChatTabProps } from '../types.js';

export function TextChatTab({
  currentSessionId, messages, isGenerating, streamingContent, memory,
  selectedModel, ttsModel, handleReply, handleEdit, handleDelete, handleReact,
  replyToId, setReplyToId, messagesEndRef,
  contextDocs, removeContextDoc,
  input, setInput, handleSubmit, handleFileUpload, handleVoiceTranscription,
  agents, handleAgentMention, sttModel,
}: TextChatTabProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Messages */}
      <div className="orch-card" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <div className="orch-card-header">
          <div className="orch-card-title">
            <MessageSquare size={14} />
            {currentSessionId ? `Session ${currentSessionId.slice(0, 8)}` : 'New Chat'}
          </div>
          {currentSessionId && (
            <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
              {messages.length} message{messages.length !== 1 ? 's' : ''}
              {memory.enabled && <span style={{ marginLeft: 6, color: 'var(--accent)' }}>· Memory: {memory.mode}</span>}
            </span>
          )}
        </div>
        <div className="orch-chat-messages" style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {messages.length === 0 && (
            <div style={{ textAlign: 'center', color: 'var(--text-2)', padding: 32 }}>
              <p style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Start a conversation</p>
              <p style={{ fontSize: 13 }}>
                Send a message to begin chatting with {selectedModel.text || 'a model'}
              </p>
            </div>
          )}

          {messages.map((message: ChatMessageType, idx: number) => (
            <ChatMessage
              key={message.id}
              message={message}
              isGenerating={isGenerating}
              streamingContent={streamingContent}
              isLast={idx === messages.length - 1}
              onReply={handleReply}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onReact={handleReact}
              ttsModelId={ttsModel}
            />
          ))}

          {replyToId && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '6px 12px', background: 'var(--bg-3)', borderRadius: 8,
              fontSize: 12, color: 'var(--text-2)',
            }}>
              <span>Replying to message...</span>
              <button
                className="orch-icon-btn"
                style={{ width: 18, height: 18, marginLeft: 'auto' }}
                onClick={() => setReplyToId(null)}
              >
                ✕
              </button>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Context Documents Display */}
      {contextDocs.length > 0 && (
        <div className="orch-card" style={{ padding: '8px 12px' }}>
          <div className="orch-context-chips">
            {contextDocs.map((doc: any) => (
              <div key={doc.id} className="orch-context-chip">
                <FileText size={12} />
                <span style={{ maxWidth: 100, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{doc.name}</span>
                <button className="orch-icon-btn" style={{ width: 16, height: 16 }} onClick={() => removeContextDoc(doc.id)}>
                  <span style={{ fontSize: 10 }}>✕</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Chat Input */}
      <ChatInput
        value={input}
        onChange={setInput}
        onSubmit={handleSubmit}
        onFileUpload={(files: FileList) => {
          const event = { target: { files } } as unknown as React.ChangeEvent<HTMLInputElement>;
          handleFileUpload(event);
        }}
        onVoiceTranscription={handleVoiceTranscription}
        isGenerating={isGenerating}
        placeholder="Type a message... (@ to mention an agent)"
        agents={agents}
        onAgentMention={handleAgentMention}
        sttModelId={sttModel}
      />
    </div>
  );
}
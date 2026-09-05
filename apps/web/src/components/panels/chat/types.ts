import type { Dispatch, SetStateAction } from 'react';
import type { ChatMessage, ChatMemoryConfig } from '@lofiaistudio/shared';
import type { TextGenerationParams } from '@lofiaistudio/shared';
import type { Agent } from '@lofiaistudio/shared';

export interface ContextDoc {
  id: string;
  name: string;
  content: string;
  type: 'txt' | 'md' | 'pdf';
}

export interface PromptTemplate {
  id: string;
  name: string;
  content: string;
  variables: string[];
}

export interface TextChatTabProps {
  currentSessionId: string | null;
  messages: ChatMessage[];
  isGenerating: boolean;
  streamingContent: string;
  memory: ChatMemoryConfig;
  selectedModel: { text: string | null };
  ttsModel: string | null;
  handleReply: (messageId: string) => void;
  handleEdit: (messageId: string, newContent: string) => void;
  handleDelete: (messageId: string) => void;
  handleReact: (messageId: string, emoji: string) => void;
  replyToId: string | null;
  setReplyToId: (id: string | null) => void;
  messagesEndRef: React.RefObject<HTMLDivElement>;
  contextDocs: ContextDoc[];
  removeContextDoc: (id: string) => void;
  input: string;
  setInput: (value: string) => void;
  handleSubmit: () => void;
  handleFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleVoiceTranscription: (text: string) => void;
  agents: Agent[];
  handleAgentMention: (agent: Agent) => void;
  sttModel: string | null;
}

export interface TextHistoryTabProps {
  sessions: Record<string, ChatMessage[]>;
  currentSessionId: string | null;
  setCurrentSession: (id: string) => void;
  setTab: Dispatch<SetStateAction<'chat' | 'group' | 'history'>>;
  sessionEntries: [string, ChatMessage[]][];
  sessionCount: number;
  showFolderManager: boolean;
  setShowFolderManager: Dispatch<SetStateAction<boolean>>;
  editingSessionId: string | null;
  setEditingSessionId: (id: string | null) => void;
  editSessionName: string;
  setEditSessionName: (name: string) => void;
  handleStartRename: (sessionId: string, currentName: string) => void;
  handleSaveRename: (sessionId: string) => void;
  handleBranchSession: (sessionId: string) => void;
  handleSelectSession: (sessionId: string) => void;
  refreshHistory: () => void;
}

export interface TextParamsPanelProps {
  selectedModel: { text: string | null };
  parameters: TextGenerationParams;
  systemPrompt: string;
  setSystemPrompt: (prompt: string) => void;
  sttModel: string | null;
  setSttModel: (id: string | null) => void;
  ttsModel: string | null;
  setTtsModel: (id: string | null) => void;
  memory: ChatMemoryConfig;
  setMemory: (memory: Partial<ChatMemoryConfig>) => void;
  currentSessionId: string | null;
  summary: string | null;
  setSummary: (summary: string | null) => void;
  summarizing: boolean;
  setSummarizing: (summarizing: boolean) => void;
}

export interface TextTemplatesOverlayProps {
  input: string;
  templates: PromptTemplate[];
  showTemplates: boolean;
  setShowTemplates: Dispatch<SetStateAction<boolean>>;
  showSaveTemplate: boolean;
  setShowSaveTemplate: Dispatch<SetStateAction<boolean>>;
  templateName: string;
  setTemplateName: (name: string) => void;
  applyTemplate: (template: PromptTemplate) => void;
  deleteTemplate: (id: string) => void;
  saveAsTemplate: () => void;
}

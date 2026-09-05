import { useState, useRef, useEffect, useCallback } from 'react';
import { useChatStore, useModelStore, useAppStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { Agent, ChatMessage as ChatMessageType } from '@lofiaistudio/shared';

export function useTextPanel() {
  const {
    sessions,
    currentSessionId,
    createSession,
    setCurrentSession,
    addMessage,
    updateLastMessage,
    systemPrompt,
    setSystemPrompt,
    parameters,
    isGenerating,
    setIsGenerating,
    streamingContent,
    appendStreamingContent,
    clearStreamingContent,
    memory,
    setMemory,
    sttModel,
    setSttModel,
    ttsModel,
    setTtsModel,
    addReaction,
    removeReaction,
    editMessage,
  } = useChatStore();

  const { selectedModel, fetchModels } = useModelStore();
  const { executionMode } = useAppStore();
  const { agents, loadCollection } = useOrchestrationStore();

  const [tab, setTab] = useState<'chat' | 'group' | 'history'>('chat');
  const [input, setInput] = useState('');
  const [showParams, setShowParams] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [contextDocs, setContextDocs] = useState<{ id: string; name: string; content: string; type: 'txt' | 'md' | 'pdf' }[]>([]);
  const [templates, setTemplates] = useState<{ id: string; name: string; content: string; variables: string[] }[]>([]);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editSessionName, setEditSessionName] = useState('');
  const [showFolderManager, setShowFolderManager] = useState(false);

  // Load agents for @mentions
  useEffect(() => {
    void loadCollection('agents');
  }, [loadCollection]);

  // Fetch available text models for this workspace
  useEffect(() => {
    void fetchModels('text');
  }, [fetchModels]);

  // Create a session if none exists
  useEffect(() => {
    if (!currentSessionId) {
      createSession();
    }
  }, [currentSessionId, createSession]);

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [sessions, streamingContent]);

  // Cmd/Ctrl+K shortcut to open search
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setShowSearch(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  // Hydrate chat sessions from server on mount (Phase 0: Persistent Chat)
  useEffect(() => {
    const store = useChatStore.getState();
    if (!store.serverLoaded) {
      store.hydrateFromServer();
    }
  }, []);

  // Load templates from localStorage
  useEffect(() => {
    const saved = localStorage.getItem('lofi-ai-studio-templates');
    if (saved) {
      setTemplates(JSON.parse(saved));
    }
  }, []);

  const messages = currentSessionId ? sessions[currentSessionId] || [] : [];

  const handleSearchNavigate = (sessionId: string, _messageId: string) => {
    setCurrentSession(sessionId);
    setTab('chat');
    setShowSearch(false);
  };

  // Extract variables from template content (e.g., {{variable}})
  const extractVariables = (content: string): string[] => {
    const matches = content.match(/\{\{(\w+)\}\}/g) || [];
    return [...new Set(matches.map(m => m.replace(/\{\{|\}\}/g, '')))];
  };

  // Handle file upload for context documents
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    for (const file of Array.from(files)) {
      const extension = file.name.split('.').pop()?.toLowerCase();

      if (extension === 'txt' || extension === 'md') {
        const content = await file.text();
        setContextDocs(prev => [...prev, {
          id: crypto.randomUUID(),
          name: file.name,
          content,
          type: extension as 'txt' | 'md',
        }]);
      } else if (extension === 'pdf') {
        setContextDocs(prev => [...prev, {
          id: crypto.randomUUID(),
          name: file.name,
          content: `[PDF file: ${file.name} - Content extraction requires server-side processing]`,
          type: 'pdf',
        }]);
      }
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Remove context document
  const removeContextDoc = (id: string) => {
    setContextDocs(prev => prev.filter(doc => doc.id !== id));
  };

  // Build context string from documents
  const buildContextString = (): string => {
    if (contextDocs.length === 0) return '';
    const contextParts = contextDocs.map(doc =>
      `--- Context from ${doc.name} ---\n${doc.content}\n`
    );
    return '\n' + contextParts.join('\n') + '--- End Context ---\n';
  };

  // Save current input as template
  const saveAsTemplate = () => {
    if (!input.trim()) return;
    const template = {
      id: crypto.randomUUID(),
      name: templateName || `Template ${templates.length + 1}`,
      content: input,
      variables: extractVariables(input),
    };
    const newTemplates = [...templates, template];
    setTemplates(newTemplates);
    localStorage.setItem('lofi-ai-studio-templates', JSON.stringify(newTemplates));
    setShowSaveTemplate(false);
    setTemplateName('');
  };

  // Apply template
  const applyTemplate = (template: { id: string; name: string; content: string; variables: string[] }) => {
    setInput(template.content);
    setShowTemplates(false);
  };

  // Delete template
  const deleteTemplate = (id: string) => {
    const newTemplates = templates.filter(t => t.id !== id);
    setTemplates(newTemplates);
    localStorage.setItem('lofi-ai-studio-templates', JSON.stringify(newTemplates));
  };

  // Copy output to clipboard
  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
  };

  // Download as file
  const downloadAsFile = (content: string, filename: string, type: 'txt' | 'md') => {
    const blob = new Blob([content], { type: type === 'md' ? 'text/markdown' : 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Export conversation
  const exportConversation = (format: 'txt' | 'md') => {
    const contextStr = buildContextString();
    const systemStr = systemPrompt ? `System: ${systemPrompt}\n\n` : '';
    const contextHeader = contextDocs.length > 0
      ? `Context Documents: ${contextDocs.map(d => d.name).join(', ')}\n\n`
      : '';
    const messagesStr = messages.map(m => {
      const role = m.role.charAt(0).toUpperCase() + m.role.slice(1);
      return `${role}: ${m.content}`;
    }).join('\n\n');
    const exportContent = `${contextHeader}${systemStr}${messagesStr}`;
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    downloadAsFile(exportContent, `conversation-${timestamp}.${format}`, format);
  };

  // Build memory context from config
  const buildMemoryContext = (): string => {
    if (!memory.enabled) return '';
    if (memory.mode === 'window') {
      return '';
    }
    return '';
  };

  // Handle @mention agent selection
  const handleAgentMention = useCallback((agent: Agent) => {
    // When user @mentions an agent, we'll include the agentId in the chat request
    // The UI already handles inserting @AgentName into input
  }, []);

  // Handle reply to message
  const handleReply = useCallback((messageId: string) => {
    setReplyToId(messageId);
    inputRef.current?.focus();
  }, []);

  // Handle edit message
  const handleEdit = useCallback((messageId: string, newContent: string) => {
    if (currentSessionId) {
      editMessage(currentSessionId, messageId, newContent);
      setInput(newContent);
      inputRef.current?.focus();
    }
  }, [currentSessionId, editMessage]);

  // Handle reaction
  const handleReact = useCallback((messageId: string, emoji: string) => {
    if (currentSessionId) {
      const message = messages.find(m => m.id === messageId);
      const hasReacted = message?.reactions?.[emoji]?.includes('self');
      if (hasReacted) {
        removeReaction(currentSessionId, messageId, emoji);
      } else {
        addReaction(currentSessionId, messageId, emoji);
      }
    }
  }, [currentSessionId, messages, addReaction, removeReaction]);

  // Handle delete message
  const handleDelete = useCallback((messageId: string) => {
    if (!currentSessionId) return;
    const updatedMessages = messages.filter(m => m.id !== messageId);
    const { sessions } = useChatStore.getState();
    useChatStore.setState({
      sessions: { ...sessions, [currentSessionId]: updatedMessages },
    });
  }, [currentSessionId, messages]);

  // Handle voice transcription
  const handleVoiceTranscription = useCallback((text: string) => {
    setInput(prev => prev ? prev + ' ' + text : text);
  }, []);

  // Handle resubmit for edited messages
  const handleResubmit = (_messageId: string, _content: string) => {
    // Placeholder - the edited message will need to be reprocessed
  };

  const handleSubmit = async () => {
    if (!input.trim() || isGenerating || !selectedModel.text || !currentSessionId) return;

    const contextStr = buildContextString();
    const memoryStr = buildMemoryContext();
    const fullPrompt = contextStr + (memoryStr ? memoryStr + '\n' : '') + input;

    // Check for @mentions in the input
    const mentionedAgent = agents.find(a => input.includes(`@${a.name}`));

    const userMessage: ChatMessageType = {
      id: crypto.randomUUID(),
      role: 'user',
      content: input.trim(),
      timestamp: new Date(),
      replyToId: replyToId || undefined,
    };

    addMessage(currentSessionId, userMessage);
    setInput('');
    setReplyToId(null);
    setIsGenerating(true);
    clearStreamingContent();

    const assistantMessage: ChatMessageType = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: '',
      timestamp: new Date(),
      agentId: mentionedAgent?.id,
      agentName: mentionedAgent?.name,
      agentAvatarUrl: mentionedAgent?.avatarImageUrl,
      agentColor: mentionedAgent ? `linear-gradient(135deg, ${mentionedAgent.colorA}, ${mentionedAgent.colorB})` : undefined,
    };
    addMessage(currentSessionId, assistantMessage);

    try {
      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${protocol}://${window.location.host}/ws`);

      ws.onopen = () => {
        // Prepare messages with memory context
        let chatMessages = [...messages, { ...userMessage, content: fullPrompt }];

        // Apply memory window if enabled
        if (memory.enabled && memory.mode === 'window' && memory.windowSize > 0) {
          chatMessages = chatMessages.slice(-memory.windowSize);
        }

        ws.send(JSON.stringify({
          type: 'chat',
          payload: {
            modelId: selectedModel.text,
            agentId: mentionedAgent?.id || undefined,
            messages: chatMessages.map(m => ({
              role: m.role,
              content: m.content,
            })),
            params: {
              ...parameters,
              ...(memory.enabled ? { memory: { enabled: true, mode: memory.mode, windowSize: memory.windowSize, summaryFrequency: memory.summaryFrequency } } : {}),
            },
            systemPrompt: systemPrompt || (memory.enabled ? `[Memory: ${memory.mode} mode, window: ${memory.windowSize}]` : undefined),
            requestId: assistantMessage.id,
          },
        }));
      };

      ws.onmessage = (event) => {
        const data = JSON.parse(event.data);

        if (data.type === 'token') {
          appendStreamingContent(data.token);
        } else if (data.type === 'complete') {
          updateLastMessage(currentSessionId!, data.content);
          setIsGenerating(false);
          clearStreamingContent();
          ws.close();
        } else if (data.type === 'error') {
          console.error('WebSocket error:', data.error);
          setIsGenerating(false);
          clearStreamingContent();
          ws.close();
        }
      };

      ws.onerror = (error) => {
        console.error('WebSocket error:', error);
        setIsGenerating(false);
        clearStreamingContent();
      };

    } catch (error) {
      console.error('Failed to send message:', error);
      setIsGenerating(false);
      clearStreamingContent();
    }
  };

  const sessionEntries = Object.entries(sessions);
  const sessionCount = sessionEntries.length;

  const handleNewChat = useCallback(() => {
    createSession();
    setTab('chat');
  }, [createSession]);

  const handleSelectSession = useCallback((sessionId: string) => {
    setCurrentSession(sessionId);
    setTab('chat');
  }, [setCurrentSession]);

  const handleStartRename = useCallback((sessionId: string, currentName: string) => {
    setEditingSessionId(sessionId);
    setEditSessionName(currentName);
  }, []);

  const handleSaveRename = useCallback(async (sessionId: string) => {
    if (!editSessionName.trim()) return;
    try {
      await fetch(`/api/chat/sessions/${sessionId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: editSessionName.trim() }),
      });
      setCurrentSession(sessionId); // re-select to refresh
    } catch { /* ignore */ }
    setEditingSessionId(null);
    setEditSessionName('');
  }, [editSessionName]);

  const handleBranchSession = useCallback(async (sessionId: string) => {
    const sessionMessages = sessions[sessionId] || [];
    if (sessionMessages.length === 0) return;
    const branchId = crypto.randomUUID();
    const branchRoot = sessionId;
    await fetch('/api/chat/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: branchId,
        name: `Branch of ${sessionId.slice(0, 8)}`,
        modelId: '',
        branchParentId: sessionId,
        branchRootId: branchRoot,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
    });
    for (const m of sessionMessages) {
      await fetch(`/api/chat/sessions/${branchId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...m,
          id: crypto.randomUUID(),
          timestamp: m.timestamp instanceof Date ? m.timestamp.toISOString() : m.timestamp,
        }),
      });
    }
    setCurrentSession(branchId);
    setTab('chat');
  }, [sessions]);

  const refreshHistory = useCallback(() => {
    useChatStore.getState().hydrateFromServer();
  }, []);

  return {
    // Store
    sessions, currentSessionId, createSession, setCurrentSession, addMessage, updateLastMessage,
    systemPrompt, setSystemPrompt, parameters, isGenerating, setIsGenerating,
    streamingContent, appendStreamingContent, clearStreamingContent,
    memory, setMemory, sttModel, setSttModel, ttsModel, setTtsModel,
    addReaction, removeReaction, editMessage,
    // Model store / app store / orchestration
    selectedModel, fetchModels, executionMode, agents,
    // Local state
    tab, setTab, input, setInput, showParams, setShowParams,
    summary, setSummary, summarizing, setSummarizing,
    contextDocs, setContextDocs, templates, setTemplates,
    showTemplates, setShowTemplates, showSaveTemplate, setShowSaveTemplate,
    templateName, setTemplateName, replyToId, setReplyToId,
    showSearch, setShowSearch, editingSessionId, setEditingSessionId,
    editSessionName, setEditSessionName, showFolderManager, setShowFolderManager,
    // Refs
    messagesEndRef, inputRef, fileInputRef,
    // Derived
    messages, sessionEntries, sessionCount,
    // Handlers
    handleSearchNavigate, extractVariables, handleFileUpload, removeContextDoc,
    buildContextString, saveAsTemplate, applyTemplate, deleteTemplate,
    copyToClipboard, downloadAsFile, exportConversation, buildMemoryContext,
    handleAgentMention, handleReply, handleEdit, handleReact, handleDelete,
    handleVoiceTranscription, handleResubmit, handleSubmit,
    handleNewChat, handleSelectSession, handleStartRename, handleSaveRename,
    handleBranchSession, refreshHistory,
  };
}
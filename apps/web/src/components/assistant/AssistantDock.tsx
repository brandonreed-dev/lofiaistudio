import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { JAYNE_AGENT_ID, type ChatMessage } from '@lofiaistudio/shared';
import { useCollection } from '@/lib/queries/collections';
import { useProviders } from '@/lib/queries/providers';
import { ChatInput } from '@/components/chat/ChatInput';
import { ApprovalCard } from '@/components/chat/ApprovalCard';
import { SubTab } from '@/components/ui/field';
import { ModelParamsDrawer } from '@/components/panels/shared/params/ModelParamsDrawer';
import { TextModelParams, isCloudProvider } from '@/components/panels/shared/params/TextModelParams';
import { downloadBlob } from '@/lib/services/downloadFile';
import { summarizeChatSession } from '@/lib/services/chatService';
import { useChatStore } from '@/stores/chatStore';
import { useAssistantStore } from '@/stores/assistantStore';
import { useModelStore, type View } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { pathForView } from '@/routes/routePaths';
import { useShellCounts } from '../layout/hooks/useShellCounts';
import { useProjectScope } from '../panels/shared/useProjectScope';
import { ASSISTANT_SESSION_NAME, ASSISTANT_SESSION_TAG, ASSISTANT_TABS } from './assistantCatalog';
import { assistantExportText, dockFrameClass, dockWidthStyle } from './assistantHelpers';
import { pageContextFor, pageContextPrompt } from './pageContext';
import { useAssistantSession } from './hooks/useAssistantSession';
import { useChatStream } from '../panels/chat/hooks/useChatStream';
import { AssistantContextStrip } from './parts/AssistantContextStrip';
import { AssistantChannelsTab } from './parts/AssistantChannelsTab';
import { AssistantHeader } from './parts/AssistantHeader';
import { AssistantThread } from './parts/AssistantThread';
import { AssistantRecentTab } from './parts/AssistantRecentTab';

/** A stable empty list, so the message selector does not return a new array on every render. */
const NO_MESSAGES: ChatMessage[] = [];

/**
 * The assistant dock — the shell-owned surface `docs/redesign/lofi-assistant.html` draws.
 *
 * Thin on purpose (`docs/context/panel-refactor-pattern.md`): the conversation is a real
 * `ChatSession`, the model and parameters are the app-wide selection, and the stream is the Chat
 * panel's `useChatStream`. What the dock owns is the view state that crosses the trigger, the header
 * and the tabs, plus the one thing neither a panel nor a store should hold: its own composer draft.
 *
 * Not here yet, and stated rather than drawn: page context, action cards and approvals, the Channels
 * tab, and the two multi-agent modes. `docs/refactor/12-assistant-sprint.md` says when each lands.
 */
export function AssistantDock({ view }: { view: View | null }) {
  const navigate = useNavigate();
  const open = useAssistantStore((s) => s.open);
  const dockMode = useAssistantStore((s) => s.dockMode);
  const width = useAssistantStore((s) => s.width);
  const tab = useAssistantStore((s) => s.tab);
  const agentId = useAssistantStore((s) => s.agentId);
  const setOpen = useAssistantStore((s) => s.setOpen);
  const setWidth = useAssistantStore((s) => s.setWidth);
  const setTab = useAssistantStore((s) => s.setTab);
  const setAgentId = useAssistantStore((s) => s.setAgentId);
  const setSessionId = useAssistantStore((s) => s.setSessionId);

  const { data: agents = [] } = useCollection('agents');
  const sessionId = useAssistantSession();
  const [draft, setDraft] = useState('');
  const [paramsOpen, setParamsOpen] = useState(false);

  const selectedAgent = agentId
    ? (agents.find((agent) => agent.id === agentId) ?? null)
    : (agents.find((agent) => agent.id === JAYNE_AGENT_ID) ?? agents[0] ?? null);

  const selectedModel = useModelStore((s) => s.selectedModel.text);
  const sttModel = useChatStore((s) => s.sttModel);
  const allowChoices = useChatStore((s) => s.allowChoices);
  const setAllowChoices = useChatStore((s) => s.setAllowChoices);
  const streamingContent = useChatStore((s) => s.streamingContent);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const sessionMeta = useChatStore((s) => (sessionId ? s.sessionMeta[sessionId] : undefined));
  const messages = useChatStore((s) => (sessionId ? (s.sessions[sessionId] ?? NO_MESSAGES) : NO_MESSAGES));
  const createSession = useChatStore((s) => s.createSession);
  const saveTemplate = useChatStore((s) => s.saveTemplate);
  const setCurrentSession = useChatStore((s) => s.setCurrentSession);

  // Page context: the same counts the sidebar badges read, so no extra request and no figure the app
  // has not measured. `usePageContext` decides whether the sentence is sent at all.
  const usePageContext = useAssistantStore((s) => s.usePageContext);
  const setUsePageContext = useAssistantStore((s) => s.setUsePageContext);
  const showSkills = useAssistantStore((s) => s.showSkills);
  const setShowSkills = useAssistantStore((s) => s.setShowSkills);
  const counts = useShellCounts();
  // The Studio-wide scope travels with the context: the shell's counts are studio-wide, so the model has
  // to be told which project the panels below them are filtered to.
  const { effectiveScopeId, label: scopeName } = useProjectScope();
  const context = useMemo(
    () => pageContextFor(view, counts, { scopeLabel: effectiveScopeId ? scopeName : null }),
    [view, counts, effectiveScopeId, scopeName],
  );
  // Where the request goes, derived rather than claimed: a cloud provider is named on the strip.
  const { data: providers = [] } = useProviders('text');
  const providerId = useModelStore((s) => s.selectedProvider.text);
  const providerDescriptor = providers.find((provider) => provider.id === providerId) ?? null;
  const localOnly = !isCloudProvider(providerDescriptor);

  const { isGenerating, send, stop, retry } = useChatStream({
    sessionId,
    agent: selectedAgent,
    // The dock owns its draft; clearing the shared composer would wipe a draft in the Chat panel.
    clearComposer: false,
    // The selected agent's own prompt is what "Ask JAYNE" means. The Chat panel's prompt is its own
    // setting and must not leak into the dock.
    systemPrompt: selectedAgent?.systemPrompt ?? '',
    pageContext: usePageContext ? pageContextPrompt(context) : null,
  });

  const newConversation = useCallback(() => {
    void createSession({ name: ASSISTANT_SESSION_NAME, tags: [ASSISTANT_SESSION_TAG] }).then((created) =>
      setSessionId(created),
    );
    setDraft('');
    setTab('chat');
  }, [createSession, setSessionId, setTab]);

  const openInChat = useCallback(() => {
    if (!sessionId) return;
    // The conversation *is* a chat session, so this is a real handoff rather than a copy.
    setCurrentSession(sessionId);
    setOpen(false);
    navigate(pathForView('text'));
  }, [navigate, sessionId, setCurrentSession, setOpen]);

  /**
   * Snapshot the settings into a template.
   *
   * `TextTemplate` is a provider/model/parameters/system-prompt snapshot (`chatStore.saveTemplate`), so the
   * menu item is worded that way — "save as template" would read as saving the conversation, which is
   * what Export above it does.
   */
  const saveSettingsAsTemplate = useCallback(() => {
    saveTemplate('Assistant dock settings');
    pushToast('Saved as a template — apply it with the composer’s Template button.');
  }, [pushToast, saveTemplate]);

  /**
   * `/summarize`: the session's summary, placed in the composer rather than sent.
   *
   * The server endpoint writes the summary onto the session (`POST …/summarize`); putting the text in the
   * composer lets the reader edit it or send it on, which is the only thing a summary is for here. Nothing
   * is sent on their behalf.
   */
  const summarizeConversation = useCallback(() => {
    if (!sessionId) return;
    void summarizeChatSession(sessionId)
      .then((summary) => {
        if (!summary) {
          pushToast('The model returned no summary.');
          return;
        }
        // Replaced, not appended: the `/` popover only opens on an empty composer or a lone `/`, so the
        // only thing here to overwrite is the trigger itself.
        setDraft(summary);
        pushToast('Summary ready in the composer.');
      })
      .catch(() => pushToast('Could not summarise this conversation.'));
  }, [pushToast, sessionId]);

  const exportConversation = useCallback(() => {
    if (messages.length === 0) return;
    downloadBlob(assistantExportText(sessionMeta ?? null, messages), 'text/markdown', 'assistant-conversation.md');
  }, [messages, sessionMeta]);

  // Escape closes the parameters overlay first, then the dock. `defaultPrevented` lets a Radix menu
  // that already handled the key keep it (the Code panel's rule).
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (paramsOpen) {
        setParamsOpen(false);
        return;
      }
      setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, paramsOpen, setOpen]);

  // Drag the left edge to resize. Only the two modes that have a width of their own.
  const startResize = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = width;
      const move = (moveEvent: PointerEvent) => setWidth(startWidth + (startX - moveEvent.clientX));
      const finish = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', finish);
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', finish);
    },
    [setWidth, width],
  );

  if (!open) return null;

  const resume = (id: string) => {
    setSessionId(id);
    setTab('chat');
    setDraft('');
  };

  return (
    <aside
      aria-label="Assistant"
      className={`${dockFrameClass(dockMode)} max-[800px]:!w-full`}
      style={dockWidthStyle(dockMode, width)}
    >
      {dockMode !== 'full' && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize assistant"
          onPointerDown={startResize}
          className="absolute bottom-0 left-0 top-0 z-10 w-[7px] cursor-col-resize hover:bg-[var(--accent)]/30"
        />
      )}

      <AssistantHeader
        agents={agents}
        agent={selectedAgent}
        onAgentChange={setAgentId}
        onOpenParams={() => setParamsOpen(true)}
        onNewConversation={newConversation}
        onOpenInChat={openInChat}
        onExport={exportConversation}
        onSaveTemplate={saveSettingsAsTemplate}
        canSaveTemplate={Boolean(selectedModel)}
        hasMessages={messages.length > 0}
        showSkills={showSkills}
        onToggleSkills={() => setShowSkills(!showSkills)}
        onClose={() => setOpen(false)}
      />

      <div className="flex shrink-0 gap-0.5 border-b border-[var(--border-c)] px-2">
        {ASSISTANT_TABS.map((entry) => (
          <SubTab key={entry.id} active={tab === entry.id} onClick={() => setTab(entry.id)}>
            {entry.label}
          </SubTab>
        ))}
      </div>

      {tab === 'chat' ? (
        <>
          <AssistantContextStrip
            context={context}
            enabled={usePageContext}
            onToggle={() => setUsePageContext(!usePageContext)}
            localOnly={localOnly}
            providerLabel={providerDescriptor?.name ?? null}
          />
          <AssistantThread
            sessionId={sessionId}
            agent={selectedAgent}
            isGenerating={isGenerating}
            streamingContent={streamingContent}
            onRetry={retry}
            showToolCalls={showSkills}
          />
          <div className="border-t border-[var(--border-c)] p-2.5">
            <div className="mb-2">
              <ApprovalCard />
            </div>
            <ChatInput
              value={draft}
              onChange={setDraft}
              // Listed in the `/` popover only because it is wired: the composer's rule.
              onSummarize={summarizeConversation}
              onSubmit={() => {
                if (isGenerating) {
                  stop();
                  return;
                }
                if (!selectedModel) {
                  pushToast('Select a text model first — the chip above opens the picker.');
                  return;
                }
                const text = draft;
                setDraft('');
                send(text);
              }}
              onClearConversation={newConversation}
              isGenerating={isGenerating}
              placeholder={selectedAgent ? `Message ${selectedAgent.name}…` : 'Pick an agent to start'}
              agents={agents}
              onAgentMention={(agent) => setAgentId(agent.id)}
              sttModelId={sttModel}
              allowChoices={allowChoices}
              onToggleChoices={() => setAllowChoices(!allowChoices)}
            />
            <p className="mt-1.5 text-center text-[11px] text-[var(--text-3)]">
              Enter to send · Shift+Enter for a newline · Ctrl+J to close
            </p>
          </div>
        </>
      ) : tab === 'recent' ? (
        <AssistantRecentTab currentSessionId={sessionId} onResume={resume} />
      ) : (
        <AssistantChannelsTab />
      )}

      {paramsOpen && (
        <ModelParamsDrawer label="Model and parameters" onClose={() => setParamsOpen(false)}>
          <TextModelParams />
        </ModelParamsDrawer>
      )}
    </aside>
  );
}

import { EmptyState } from '@/components/ui/feedback';
import { useCollection, updateEntity } from '@/lib/queries/collections';
import { useAgentListPrefs } from '@/stores/listPrefsStore';
import { useEffect, useMemo, useState } from 'react';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { Agent, Skill } from '@lofiaistudio/shared';
import {
  Bot,
  Cpu,
  Image as ImageIcon,
  LayoutGrid,
  List as ListIcon,
  Mic,
  Play,
  Plus,
  Volume2,
  Star,
  Tag as TagIcon,
} from 'lucide-react';
import { SubTab } from '@/components/ui/field';

type Tab = 'all' | 'active' | 'idle' | 'disabled';
type SortOption = 'name' | 'runs' | 'status' | 'model';

export function AgentsPanel() {
  const { openDrawer, setAgentChatOpen, setSelectedAgentChatId } = useOrchestrationStore();
  const { data: agents = [] } = useCollection('agents');
  const { data: skills = [] } = useCollection('skills');
  const [tab, setTab] = useState<Tab>('all');
  const [filter, setFilter] = useState('');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [sortBy, setSortBy] = useState<SortOption>('name');
  const [showStarsOnly, setShowStarsOnly] = useState(false);

  const { toggleStar, isStarred, addTag, removeTag, getTags } = useAgentListPrefs();

  const counts = useMemo(
    () => ({
      all: agents.length,
      active: agents.filter((a) => a.status === 'active' || a.status === 'busy').length,
      idle: agents.filter((a) => a.status === 'idle').length,
      disabled: agents.filter((a) => a.status === 'disabled').length,
    }),
    [agents],
  );

  const visible = useMemo(() => {
    let list = agents;
    if (tab === 'active') list = list.filter((a) => a.status === 'active' || a.status === 'busy');
    else if (tab === 'idle') list = list.filter((a) => a.status === 'idle');
    else if (tab === 'disabled') list = list.filter((a) => a.status === 'disabled');
    if (showStarsOnly) list = list.filter((a) => isStarred(a.id));
    if (filter) {
      const q = filter.toLowerCase();
      list = list.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.role.toLowerCase().includes(q) ||
          a.model.toLowerCase().includes(q) ||
          (a.systemPrompt ?? '').toLowerCase().includes(q) ||
          getTags(a.id).some((t) => t.includes(q)),
      );
    }
    list = list.slice().sort((a, b) => {
      switch (sortBy) {
        case 'runs':
          return b.runCount - a.runCount;
        case 'status':
          return a.status.localeCompare(b.status);
        case 'model':
          return a.model.localeCompare(b.model);
        default:
          return a.name.localeCompare(b.name);
      }
    });
    return list;
  }, [agents, tab, filter, sortBy, showStarsOnly, isStarred, getTags]);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isMod = e.ctrlKey || e.metaKey;
      if (isMod && e.key === 'Enter') {
        e.preventDefault();
        if (visible.length > 0) {
          const first = visible[0];
          if (first) {
            updateEntity('agents', first.id, { status: 'busy', runCount: first.runCount + 1 });
          }
        }
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [visible, updateEntity]);

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <div className="mb-[22px] flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">Agents</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            Persistent AI workers with their own personas, skills, memory, and triggers. Each agent can have a voice,
            avatar, and greeting for chat interactions.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={() => openDrawer('agent')}
          >
            <Plus />
            Add New Agent
          </button>
        </div>
      </div>

      <div className="mb-5 flex gap-0.5 border-b border-[var(--border-c)]">
        <SubTab active={tab === 'all'} onClick={() => setTab('all')}>
          All{' '}
          <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {counts.all}
          </span>
        </SubTab>
        <SubTab active={tab === 'active'} onClick={() => setTab('active')}>
          Active{' '}
          <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {counts.active}
          </span>
        </SubTab>
        <SubTab active={tab === 'idle'} onClick={() => setTab('idle')}>
          Idle{' '}
          <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {counts.idle}
          </span>
        </SubTab>
        <SubTab active={tab === 'disabled'} onClick={() => setTab('disabled')}>
          Disabled{' '}
          <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {counts.disabled}
          </span>
        </SubTab>
      </div>

      <div className="mb-3.5 flex items-center gap-2">
        <input
          className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors h-8 w-60"
          placeholder="Filter agents..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <select
          className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors h-8 w-auto"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortOption)}
        >
          <option value="name">Name</option>
          <option value="runs">Run count</option>
          <option value="status">Status</option>
          <option value="model">Model</option>
        </select>
        <select className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors h-8 w-auto">
          <option>All projects</option>
          {[...new Set(agents.map((agent) => agent.project))].map((project) => (
            <option key={project}>{project}</option>
          ))}
        </select>
        {agents.some((a) => isStarred(a.id)) && (
          <button
            className={`inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-xs font-semibold text-[var(--text-0)] transition-colors ${showStarsOnly ? 'border-[var(--border-c)] bg-[var(--bg-3)]' : 'border-transparent bg-transparent hover:bg-[var(--bg-3)]'}`}
            onClick={() => setShowStarsOnly(!showStarsOnly)}
          >
            <Star size={12} />
            Starred
          </button>
        )}
        <div className="ml-auto inline-flex rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5">
          <button
            className={`cursor-pointer rounded border-0 px-3 py-[5px] text-[12.5px] font-medium transition-colors ${view === 'grid' ? 'bg-[var(--bg-4)] text-[var(--text-0)]' : 'text-[var(--text-2)]'}`}
            onClick={() => setView('grid')}
          >
            <LayoutGrid size={14} />
          </button>
          <button
            className={`cursor-pointer rounded border-0 px-3 py-[5px] text-[12.5px] font-medium transition-colors ${view === 'list' ? 'bg-[var(--bg-4)] text-[var(--text-0)]' : 'text-[var(--text-2)]'}`}
            onClick={() => setView('list')}
          >
            <ListIcon size={14} />
          </button>
        </div>
      </div>

      <div
        className={`grid gap-3.5 ${view === 'grid' ? 'grid-cols-3 max-[1100px]:grid-cols-2 max-[700px]:grid-cols-1' : ''}`}
      >
        {visible.map((agent) => (
          <AgentCard
            key={agent.id}
            agent={agent}
            skills={skills}
            isStarred={isStarred(agent.id)}
            tags={getTags(agent.id)}
            onToggleStar={() => toggleStar(agent.id)}
            onAddTag={(tag) => addTag(agent.id, tag)}
            onRemoveTag={(tag) => removeTag(agent.id, tag)}
            onEdit={() => openDrawer('agent', agent.id)}
            onRun={() => updateEntity('agents', agent.id, { status: 'busy', runCount: agent.runCount + 1 })}
            onChat={() => {
              setSelectedAgentChatId(agent.id);
              setAgentChatOpen(true);
            }}
          />
        ))}
        {visible.length === 0 && <EmptyState title="No agents match your filters." />}
      </div>
    </div>
  );
}

function AgentCard({
  agent,
  skills,
  isStarred,
  tags,
  onToggleStar,
  onAddTag,
  onRemoveTag,
  onEdit,
  onRun,
  onChat,
}: {
  agent: Agent;
  skills: Skill[];
  isStarred: boolean;
  tags: string[];
  onToggleStar: () => void;
  onAddTag: (tag: string) => void;
  onRemoveTag: (tag: string) => void;
  onEdit: () => void;
  onRun: () => void;
  onChat: () => void;
}) {
  const [showTagInput, setShowTagInput] = useState(false);
  const [tagInput, setTagInput] = useState('');

  const statusChip =
    agent.status === 'active'
      ? 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]'
      : agent.status === 'busy'
        ? 'border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]'
        : agent.status === 'disabled'
          ? 'border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]'
          : 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]';
  const skillNames = agent.skillIds.map((id) => skills.find((skill) => skill.id === id)?.name ?? id).slice(0, 3);

  const handleAddTag = () => {
    if (!tagInput.trim()) return;
    onAddTag(tagInput.trim());
    setTagInput('');
    setShowTagInput(false);
  };

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors cursor-pointer">
      <div className="flex items-start gap-3.5 p-4" onClick={onEdit}>
        {agent.avatarImageUrl ? (
          <img
            src={agent.avatarImageUrl}
            alt=""
            className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-bold text-white after:absolute after:-bottom-0.5 after:-right-0.5 after:h-3 after:w-3 after:rounded-full after:border-2 after:border-[var(--bg-1)] after:content-[''] object-cover ${agent.status === 'idle' ? 'after:bg-[var(--text-3)]' : agent.status === 'busy' ? 'after:bg-[var(--amber)]' : 'after:bg-[var(--green)]'}`}
          />
        ) : (
          <div
            className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-bold text-white after:absolute after:-bottom-0.5 after:-right-0.5 after:h-3 after:w-3 after:rounded-full after:border-2 after:border-[var(--bg-1)] after:content-[''] ${agent.status === 'idle' ? 'after:bg-[var(--text-3)]' : agent.status === 'busy' ? 'after:bg-[var(--amber)]' : 'after:bg-[var(--green)]'}`}
            style={{ background: `linear-gradient(135deg, ${agent.colorA}, ${agent.colorB})` }}
          >
            {agent.avatar}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="text-sm">{agent.name}</strong>
            <span
              className={`inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold ${statusChip}`}
            >
              <span
                className={`inline-block h-[7px] w-[7px] rounded-full bg-current${agent.status === 'active' ? ' animate-[orch-pulse_1.6s_ease-in-out_infinite] shadow-[0_0_8px_currentColor]' : ''}`}
              />
              {agent.status}
            </span>
            <button
              className="relative flex h-5 w-5 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] ml-auto"
              onClick={(e) => {
                e.stopPropagation();
                onToggleStar();
              }}
            >
              <Star size={12} fill={isStarred ? 'currentColor' : 'none'} />
            </button>
          </div>
          <div className="mt-0.5 text-[12.5px] text-[var(--text-2)]">{agent.role}</div>
          <div className="mt-2.5 text-[12.5px] leading-[1.45] text-[var(--text-1)]">
            {agent.systemPrompt ?? 'No system prompt configured.'}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3.5 text-[11.5px] text-[var(--text-2)]">
            <span className="inline-flex items-center gap-1">
              <Cpu size={11} /> {agent.model}
            </span>
            <span>{skillNames.length > 0 ? skillNames.join(', ') : 'No skills'}</span>
            <span>{agent.runCount.toLocaleString()} runs</span>
          </div>
          {/* Tags */}
          {tags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-[3px] rounded-xl border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-1)]"
                >
                  {tag}
                  <button
                    className="cursor-pointer border-none bg-transparent p-0 text-[10px] leading-none text-inherit"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveTag(tag);
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          {/* Skill management capabilities chips */}
          {agent.capabilities &&
            (() => {
              const activeCaps: string[] = [];
              if (agent.capabilities.skillRead) activeCaps.push('Read');
              if (agent.capabilities.skillCreate) activeCaps.push('Create');
              if (agent.capabilities.skillUpdate) activeCaps.push('Update');
              if (agent.capabilities.skillDelete) activeCaps.push('Delete');
              if (activeCaps.length === 0) return null;
              return (
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  <span className="mr-0.5 text-[11px] text-[var(--text-3)]">Skills:</span>
                  {activeCaps.map((cap) => (
                    <span
                      key={cap}
                      className={`inline-flex items-center gap-[5px] rounded-xl border px-1.5 py-px text-[10.5px] font-semibold ${cap === 'Delete' ? 'border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]' : 'border-[rgba(124,92,255,0.2)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]'}`}
                    >
                      {cap}
                    </span>
                  ))}
                </div>
              );
            })()}
          {/* Persona features */}
          {(agent.ttsModel || agent.sttModel) && (
            <div className="mt-2 flex flex-wrap items-center gap-3.5 text-[11.5px] text-[var(--text-2)]">
              {agent.ttsModel && (
                <span className="inline-flex items-center gap-1">
                  <Volume2 size={11} /> {agent.ttsModel}
                </span>
              )}
              {agent.sttModel && (
                <span className="inline-flex items-center gap-1">
                  <Mic size={11} /> {agent.sttModel}
                </span>
              )}
              {agent.avatarImageUrl && (
                <span className="inline-flex items-center gap-1">
                  <ImageIcon size={11} /> Avatar configured
                </span>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="flex items-center gap-1.5 px-4 pb-3.5">
        <button
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
          onClick={onChat}
        >
          <Bot size={12} />
          Chat
        </button>
        <button
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
          onClick={onRun}
        >
          <Play size={12} />
          Run
        </button>
        <button
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={onEdit}
        >
          Edit
        </button>
        <div className="relative ml-auto">
          <button
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
            onClick={(e) => {
              e.stopPropagation();
              setShowTagInput(!showTagInput);
            }}
          >
            <TagIcon size={12} />
          </button>
          {showTagInput && (
            <div
              className="absolute bottom-full right-0 z-10 mb-1 flex gap-1 rounded-lg border border-[var(--border-c)] bg-[var(--bg-1)] p-1.5 shadow-[0_4px_12px_rgba(0,0,0,0.2)]"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors w-[120px] px-1.5 py-[3px] text-xs"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                placeholder="Add tag..."
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddTag();
                  if (e.key === 'Escape') setShowTagInput(false);
                }}
                autoFocus
              />
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
                onClick={handleAddTag}
              >
                <TagIcon size={10} />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

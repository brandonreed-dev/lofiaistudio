import { triggerDownload, useAppDialog } from '@/components/ui/dialog';
import { useCollection, createEntity, deleteEntity } from '@/lib/queries/collections';
import { EmptyState } from '@/components/ui/feedback';
import { useSkillListPrefs } from '@/stores/listPrefsStore';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { Skill } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import {
  Code2,
  Download,
  Globe,
  MoreHorizontal,
  Play,
  Plus,
  Star,
  Tag as TagIcon,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';

type Tab = 'installed' | 'custom' | 'marketplace' | 'categories';

export function SkillsPanel() {
  const { openDrawer, pushToast } = useOrchestrationStore();
  const { data: skills = [] } = useCollection('skills');
  const { data: workflows = [] } = useCollection('workflows');
  const [tab, setTab] = useState<Tab>('installed');
  const [filter, setFilter] = useState('');
  const [cat, setCat] = useState('All categories');
  const [selectedSkill, setSelectedSkill] = useState<Skill | null>(null);
  const [sortBy, setSortBy] = useState<'name' | 'runs' | 'latency' | 'category'>('name');
  const [showStarsOnly, setShowStarsOnly] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const { toggleStar, isStarred, addTag, removeTag, getTags } = useSkillListPrefs();
  const dialog = useAppDialog();

  const visible = useMemo(() => {
    let list = skills.filter(
      (skill) =>
        (cat === 'All categories' || skill.category === cat) &&
        (!filter ||
          skill.name.toLowerCase().includes(filter.toLowerCase()) ||
          skill.description.toLowerCase().includes(filter.toLowerCase()) ||
          getTags(skill.id).some((t) => t.includes(filter.toLowerCase()))),
    );
    if (showStarsOnly) list = list.filter((s) => isStarred(s.id));
    list.sort((a, b) => {
      switch (sortBy) {
        case 'runs':
          return b.runs7d - a.runs7d;
        case 'latency':
          return a.avgLatency.localeCompare(b.avgLatency);
        case 'category':
          return a.category.localeCompare(b.category);
        default:
          return a.name.localeCompare(b.name);
      }
    });
    return list;
  }, [skills, filter, cat, sortBy, showStarsOnly, isStarred, getTags]);

  const categories = useMemo(() => ['All categories', ...Array.from(new Set(skills.map((s) => s.category)))], [skills]);

  const importFiles = useCallback(
    async (files: FileList | null) => {
      if (!files) return;
      for (const file of Array.from(files)) {
        const text = await file.text().catch(() => null);
        if (!text) continue;
        let data: unknown;
        try {
          data = JSON.parse(text);
        } catch {
          pushToast(`Could not parse ${file.name}`);
          continue;
        }

        const entries: Partial<Skill>[] = Array.isArray(data) ? (data as Partial<Skill>[]) : [data as Partial<Skill>];
        for (const entry of entries) {
          if (!entry.name) {
            pushToast('Skipped entry with no name');
            continue;
          }
          await createEntity('skills', {
            name: entry.name,
            category: entry.category ?? 'Imported',
            description: entry.description ?? '',
            usedBy: entry.usedBy ?? 0,
            runs7d: entry.runs7d ?? 0,
            avgLatency: entry.avgLatency ?? '—',
            cost: entry.cost ?? 'Free',
            enabled: entry.enabled ?? true,
            ...defined('executionType', entry.executionType),
            ...defined('endpoint', entry.endpoint),
            ...defined('method', entry.method),
            ...defined('workflowId', entry.workflowId),
            ...defined('configSchema', entry.configSchema),
            ...defined('runInputDefaults', entry.runInputDefaults),
          }).catch(() => pushToast(`Failed to import ${entry.name}`));
          pushToast(`Imported skill: ${entry.name}`);
        }
      }
    },
    [createEntity, pushToast],
  );

  const runSkill = useCallback(
    async (skill: Skill) => {
      if (skill.executionType === 'workflow' && skill.workflowId) {
        const wf = workflows.find((w) => w.id === skill.workflowId);
        if (wf) {
          pushToast(`Triggering workflow "${wf.name}" from skill "${skill.name}"...`);
          try {
            await fetch(`/api/workflows/${wf.id}/run`, { method: 'POST' });
            pushToast(`Workflow "${wf.name}" started`);
          } catch {
            pushToast('Failed to run workflow');
          }
        } else {
          pushToast('Associated workflow not found');
        }
      } else if (skill.executionType === 'http' && skill.endpoint) {
        pushToast(`Running "${skill.name}"...`);
        try {
          const res = await fetch(`/api/skills/${skill.id}/execute`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ input: skill.runInputDefaults ?? {} }),
          });
          const data = await res.json();
          if (!data.success) {
            pushToast(data.error ?? 'Skill run failed');
            return;
          }
          const { status, result } = data.data as { status: number; result: unknown };
          const snippet = typeof result === 'string' ? result : JSON.stringify(result);
          pushToast(`HTTP ${status}: ${snippet.slice(0, 220)}${snippet.length > 220 ? '…' : ''}`);
          console.log(result);
        } catch {
          pushToast('Skill request failed');
        }
      } else {
        pushToast(`Skill "${skill.name}" executed (logging only)`);
      }
    },
    [workflows, pushToast],
  );

  const marketplaceSkills = useMemo(
    () => [
      {
        id: 'mkt-reddit-top',
        name: 'reddit.subreddit_top',
        category: 'Web',
        description:
          'Top posts in a subreddit (templates {subreddit}, {t}, {limit}). Calls reddit.com directly — portable.',
        usedBy: 0,
        runs7d: 0,
        avgLatency: '—',
        cost: 'Free',
        enabled: false,
        createdAt: '',
        updatedAt: '',
        executionType: 'http' as const,
        method: 'GET' as const,
        endpoint: 'https://www.reddit.com/r/{subreddit}/top.json?limit={limit}&t={t}&raw_json=1',
        runInputDefaults: { subreddit: 'gamedev', t: 'week', limit: 25 },
      },
      {
        id: 'mkt-reddit-topic',
        name: 'reddit.topic_comments',
        category: 'Web',
        description: 'Search comments by topic ({topic}, {limit}). Public Reddit JSON — works on any Studio.',
        usedBy: 0,
        runs7d: 0,
        avgLatency: '—',
        cost: 'Free',
        enabled: false,
        createdAt: '',
        updatedAt: '',
        executionType: 'http' as const,
        method: 'GET' as const,
        endpoint: 'https://www.reddit.com/search.json?q={topic}&type=comments&limit={limit}&raw_json=1',
        runInputDefaults: { topic: 'game development', limit: 25 },
      },
      {
        id: 'mkt-domain',
        name: 'domain.check_availability',
        category: 'Domain',
        description: 'Example fixed-URL HTTP skill (requires API key on the target).',
        usedBy: 1,
        runs7d: 4280,
        avgLatency: '0.4s',
        cost: 'Free',
        enabled: false,
        createdAt: '',
        updatedAt: '',
        executionType: 'http' as const,
        endpoint: 'https://domainr.p.rapidapi.com/v2/status',
        method: 'GET' as const,
      },
    ],
    [],
  );

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const skill of skills) {
      counts.set(skill.category, (counts.get(skill.category) ?? 0) + 1);
    }
    return counts;
  }, [skills]);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isMod = e.ctrlKey || e.metaKey;
      if (isMod && e.key === 'Enter') {
        e.preventDefault();
        const enabled = visible.find((s) => s.enabled);
        if (enabled) runSkill(enabled);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [visible, runSkill]);

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      {dialog.dialog}
      <div className="mb-[22px] flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">Skills</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            Reusable, versioned abilities. Use them in workflows or grant them to agents.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
            onClick={() => fileRef.current?.click()}
          >
            <Upload size={14} />
            Import
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            multiple
            className="hidden"
            onChange={(e) => {
              importFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <button className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors">
            <Code2 />
            Browse marketplace
          </button>
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={() => openDrawer('skill')}
          >
            <Plus />
            New skill
          </button>
        </div>
      </div>

      <div className="mb-5 flex gap-0.5 border-b border-[var(--border-c)]">
        {(['installed', 'custom', 'marketplace', 'categories'] as Tab[]).map((entry) => (
          <button
            key={entry}
            className={`-mb-px flex cursor-pointer items-center gap-[7px] whitespace-nowrap border-0 border-b-2 bg-transparent px-3.5 py-2.5 text-[13px] font-medium transition-colors hover:text-[var(--text-0)] ${tab === entry ? 'border-[var(--accent)] text-[var(--text-0)]' : 'border-transparent text-[var(--text-2)]'}`}
            onClick={() => {
              setTab(entry);
              setSelectedSkill(null);
            }}
          >
            {(entry[0] ?? '').toUpperCase() + entry.slice(1)}
            {entry === 'installed' && (
              <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
                {skills.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === 'installed' && (
        <div className={`grid gap-3.5 ${selectedSkill ? 'grid-cols-[1fr_320px]' : 'grid-cols-1'}`}>
          <div>
            <div className="mb-3.5 flex items-center gap-2">
              <input
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                placeholder="Search skills..."
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
              <select
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={cat}
                onChange={(e) => setCat(e.target.value)}
              >
                {categories.map((category) => (
                  <option key={category}>{category}</option>
                ))}
              </select>
              <select
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'name' | 'runs' | 'latency' | 'category')}
              >
                <option value="name">Name</option>
                <option value="runs">Runs (7d)</option>
                <option value="latency">Latency</option>
                <option value="category">Category</option>
              </select>
              {skills.some((s) => isStarred(s.id)) && (
                <button
                  className={`inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-xs font-semibold text-[var(--text-0)] transition-colors ${showStarsOnly ? 'border-[var(--border-c)] bg-[var(--bg-3)]' : 'border-transparent bg-transparent hover:bg-[var(--bg-3)]'}`}
                  onClick={() => setShowStarsOnly(!showStarsOnly)}
                >
                  <Star size={12} />
                  Starred
                </button>
              )}
            </div>

            <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
              <table className="w-full border-collapse text-[13px] [&_thead_th]:border-b [&_thead_th]:border-[var(--border-c)] [&_thead_th]:px-3.5 [&_thead_th]:py-2.5 [&_thead_th]:text-left [&_thead_th]:text-[11.5px] [&_thead_th]:font-semibold [&_thead_th]:uppercase [&_thead_th]:tracking-[0.05em] [&_thead_th]:text-[var(--text-2)] [&_tbody_td]:border-b [&_tbody_td]:border-[var(--border-c)] [&_tbody_td]:px-3.5 [&_tbody_td]:py-3 [&_tbody_td]:align-middle [&_tbody_tr:hover]:bg-[var(--bg-2)] [&_tbody_tr:last-child_td]:border-b-0">
                <thead>
                  <tr>
                    <th className="w-6" />
                    <th>Skill</th>
                    <th>Category</th>
                    <th>Execution</th>
                    <th>Used by</th>
                    <th>Runs (7d)</th>
                    <th>Avg latency</th>
                    <th>Cost</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {visible.map((skill) => (
                    <tr
                      key={skill.id}
                      onClick={() => setSelectedSkill(selectedSkill?.id === skill.id ? null : skill)}
                      style={selectedSkill?.id === skill.id ? { background: 'var(--bg-3)' } : undefined}
                    >
                      <td>
                        <button
                          className="relative flex h-5 w-5 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleStar(skill.id);
                          }}
                        >
                          <Star size={11} fill={isStarred(skill.id) ? 'currentColor' : 'none'} />
                        </button>
                      </td>
                      <td>
                        <div className="flex items-center gap-2">
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[rgba(124,92,255,0.12)] text-[var(--accent)] [&>svg]:h-3.5 [&>svg]:w-3.5">
                            <Wrench size={13} />
                          </div>
                          <div>
                            <strong className="font-mono text-[12.5px]">{skill.name}</strong>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                              {skill.description}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)]">
                          {skill.category}
                        </span>
                      </td>
                      <td>
                        {skill.executionType === 'http' ? (
                          <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[rgba(124,92,255,0.2)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]">
                            HTTP
                          </span>
                        ) : skill.executionType === 'workflow' ? (
                          <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]">
                            Workflow
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]">
                            Internal
                          </span>
                        )}
                      </td>
                      <td>{skill.usedBy}</td>
                      <td>{skill.runs7d.toLocaleString()}</td>
                      <td>{skill.avgLatency}</td>
                      <td>{skill.cost === 'Free' ? <span className="text-[var(--green)]">Free</span> : skill.cost}</td>
                      <td>
                        <div className="flex gap-0.5">
                          {skill.enabled && (
                            <button
                              className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                              title="Run skill"
                              onClick={(e) => {
                                e.stopPropagation();
                                runSkill(skill);
                              }}
                            >
                              <Play size={14} />
                            </button>
                          )}
                          <button
                            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                            title="Export"
                            onClick={(e) => {
                              e.stopPropagation();
                              triggerDownload(skill.name + '.json', skill);
                            }}
                          >
                            <Download size={14} />
                          </button>
                          <button
                            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] text-[var(--red)]"
                            title="Delete"
                            onClick={async (e) => {
                              e.stopPropagation();
                              const ok = await dialog.confirm({
                                title: 'Delete skill',
                                message: `Delete skill "${skill.name}"? This cannot be undone.`,
                                confirmLabel: 'Delete',
                                danger: true,
                              });
                              if (ok) {
                                await deleteEntity('skills', skill.id);
                                pushToast(`Deleted ${skill.name}`);
                              }
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                          <button
                            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDrawer('skill', skill.id);
                            }}
                          >
                            <MoreHorizontal size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {visible.length === 0 && <EmptyState title="No skills match your filters." />}
            </div>
          </div>

          {selectedSkill && (
            <SkillDetailPanel
              skill={selectedSkill}
              workflows={workflows}
              tags={getTags(selectedSkill.id)}
              isStarred={isStarred(selectedSkill.id)}
              onToggleStar={() => toggleStar(selectedSkill.id)}
              onAddTag={(tag) => addTag(selectedSkill.id, tag)}
              onRemoveTag={(tag) => removeTag(selectedSkill.id, tag)}
              onRun={runSkill}
              onEdit={() => openDrawer('skill', selectedSkill.id)}
              onDelete={async () => {
                const ok = await dialog.confirm({
                  title: 'Delete skill',
                  message: `Delete skill "${selectedSkill.name}"? This cannot be undone.`,
                  confirmLabel: 'Delete',
                  danger: true,
                });
                if (ok) {
                  await deleteEntity('skills', selectedSkill.id);
                  pushToast(`Deleted ${selectedSkill.name}`);
                }
              }}
            />
          )}
        </div>
      )}

      {tab === 'custom' && (
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-8 text-center text-[var(--text-2)]">
          <div className="mb-4 font-semibold">Custom skills</div>
          <p className="mb-4 text-[13px]">
            Create your own skills by clicking "New skill" above. Custom skills can call HTTP endpoints, trigger
            workflows, or run inline logic inside workflows.
          </p>
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={() => openDrawer('skill')}
          >
            <Plus />
            New custom skill
          </button>
        </div>
      )}

      {tab === 'marketplace' && (
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
              <Globe size={14} />
              Marketplace
            </div>
            <span className="text-xs text-[var(--text-2)]">{marketplaceSkills.length} available</span>
          </div>
          <table className="w-full border-collapse text-[13px] [&_thead_th]:border-b [&_thead_th]:border-[var(--border-c)] [&_thead_th]:px-3.5 [&_thead_th]:py-2.5 [&_thead_th]:text-left [&_thead_th]:text-[11.5px] [&_thead_th]:font-semibold [&_thead_th]:uppercase [&_thead_th]:tracking-[0.05em] [&_thead_th]:text-[var(--text-2)] [&_tbody_td]:border-b [&_tbody_td]:border-[var(--border-c)] [&_tbody_td]:px-3.5 [&_tbody_td]:py-3 [&_tbody_td]:align-middle [&_tbody_tr:hover]:bg-[var(--bg-2)] [&_tbody_tr:last-child_td]:border-b-0">
            <thead>
              <tr>
                <th>Skill</th>
                <th>Category</th>
                <th>Execution</th>
                <th>Description</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {marketplaceSkills.map((skill) => (
                <tr key={skill.id}>
                  <td>
                    <strong className="font-mono text-[12.5px]">{skill.name}</strong>
                  </td>
                  <td>
                    <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)]">
                      {skill.category}
                    </span>
                  </td>
                  <td>
                    {skill.executionType === 'http' ? (
                      <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[rgba(124,92,255,0.2)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]">
                        HTTP
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]">
                        Internal
                      </span>
                    )}
                  </td>
                  <td className="text-[12.5px] text-[var(--text-2)]">{skill.description}</td>
                  <td>
                    <button
                      className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
                      onClick={() => {
                        createEntity('skills', {
                          name: skill.name,
                          category: skill.category,
                          description: skill.description,
                          usedBy: 0,
                          runs7d: 0,
                          avgLatency: skill.avgLatency,
                          cost: skill.cost,
                          enabled: true,
                          ...defined('executionType', skill.executionType),
                          ...defined('endpoint', skill.executionType === 'http' ? skill.endpoint : undefined),
                          ...defined('method', skill.executionType === 'http' ? skill.method : undefined),
                          ...defined(
                            'runInputDefaults',
                            'runInputDefaults' in skill ? skill.runInputDefaults : undefined,
                          ),
                          ...defined(
                            'configSchema',
                            'configSchema' in skill
                              ? (skill as { configSchema?: Record<string, unknown> }).configSchema
                              : undefined,
                          ),
                        })
                          .then(() => pushToast(`Installed skill: ${skill.name}`))
                          .catch(() => pushToast(`Failed to install ${skill.name}`));
                      }}
                    >
                      Install
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'categories' && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3.5">
          {Array.from(categoryCounts.entries()).map(([category, count]) => (
            <div
              className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors cursor-pointer p-5"
              key={category}
              onClick={() => {
                setCat(category);
                setTab('installed');
              }}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)]">
                  {category}
                </span>
                <span className="text-[22px] font-bold text-[var(--text-1)]">{count}</span>
              </div>
              <div className="mt-2 text-xs text-[var(--text-2)]">
                {count} skill{count !== 1 ? 's' : ''} installed
              </div>
            </div>
          ))}
          {categoryCounts.size === 0 && (
            <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-8 text-center text-[var(--text-2)]">
              No skills installed yet.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Skill Detail Panel ──────────────────────────────────────────────────────

function SkillDetailPanel({
  skill,
  workflows,
  tags,
  isStarred,
  onToggleStar,
  onAddTag,
  onRemoveTag,
  onRun,
  onEdit,
  onDelete,
}: {
  skill: Skill;
  workflows: { id: string; name: string }[];
  tags: string[];
  isStarred: boolean;
  onToggleStar: () => void;
  onAddTag: (tag: string) => void;
  onRemoveTag: (tag: string) => void;
  onRun: (skill: Skill) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const linkedWorkflow = skill.workflowId ? workflows.find((w) => w.id === skill.workflowId) : null;
  const [tagInput, setTagInput] = useState('');

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
          <Wrench size={14} />
          {skill.name}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
            onClick={onToggleStar}
          >
            <Star size={12} fill={isStarred ? 'currentColor' : 'none'} />
          </button>
          <span
            className={`inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold ${skill.enabled ? 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]' : 'border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]'}`}
          >
            {skill.enabled ? 'active' : 'disabled'}
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-3 p-4">
        <div>
          <div className="mb-1 text-xs font-semibold text-[var(--text-1)]">Description</div>
          <div className="text-[13px] text-[var(--text-2)]">{skill.description || 'No description.'}</div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <div>
            <div className="text-[11px] font-semibold text-[var(--text-3)]">Category</div>
            <span className="inline-flex items-center gap-[5px] rounded-xl border border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--blue)] mt-1">
              {skill.category}
            </span>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-[var(--text-3)]">Execution</div>
            <div className="mt-1 text-[13px]">
              {skill.executionType === 'http'
                ? 'HTTP Call'
                : skill.executionType === 'workflow'
                  ? 'Workflow trigger'
                  : 'Internal'}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-[var(--text-3)]">Cost</div>
            <div className="mt-1 text-[13px]" style={{ color: skill.cost === 'Free' ? 'var(--green)' : undefined }}>
              {skill.cost}
            </div>
          </div>
        </div>

        {skill.executionType === 'http' && skill.endpoint && (
          <>
            <div>
              <div className="mb-1 text-xs font-semibold text-[var(--text-1)]">Endpoint</div>
              <div className="break-all font-mono text-xs text-[var(--accent)]">
                {skill.method ?? 'POST'} {skill.endpoint}
              </div>
            </div>
            {skill.runInputDefaults && Object.keys(skill.runInputDefaults).length > 0 && (
              <div>
                <div className="mb-1 text-xs font-semibold text-[var(--text-1)]">Run defaults</div>
                <pre className="m-0 whitespace-pre-wrap font-mono text-[11px] text-[var(--text-2)]">
                  {JSON.stringify(skill.runInputDefaults, null, 2)}
                </pre>
              </div>
            )}
          </>
        )}

        {skill.executionType === 'workflow' && (
          <div>
            <div className="mb-1 text-xs font-semibold text-[var(--text-1)]">Linked workflow</div>
            <div className="text-[13px]">
              {linkedWorkflow ? linkedWorkflow.name : <span className="text-[var(--red)]">Workflow not found</span>}
            </div>
          </div>
        )}

        {/* Tags */}
        <div>
          <div className="mb-1 text-xs font-semibold text-[var(--text-1)]">Tags</div>
          <div className="mb-1.5 flex flex-wrap gap-1">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-1)]"
              >
                {tag}
                <button
                  className="cursor-pointer border-none bg-transparent p-0 leading-none text-inherit"
                  onClick={() => onRemoveTag(tag)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-1">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors flex-1 px-1.5 py-[3px] text-xs"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="Add tag..."
              onKeyDown={(e) => {
                if (e.key === 'Enter' && tagInput.trim()) {
                  onAddTag(tagInput.trim());
                  setTagInput('');
                }
              }}
            />
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
              onClick={() => {
                if (tagInput.trim()) {
                  onAddTag(tagInput.trim());
                  setTagInput('');
                }
              }}
            >
              <TagIcon size={12} />
            </button>
          </div>
        </div>

        <div className="mt-1 flex gap-1.5">
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] flex-1"
            onClick={() => onRun(skill)}
            disabled={!skill.enabled}
          >
            <Play size={14} />
            Run
          </button>
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
            onClick={onEdit}
          >
            <MoreHorizontal size={14} />
            Edit
          </button>
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
            onClick={() => triggerDownload(skill.name + '.json', skill)}
          >
            <Download size={14} />
            Export
          </button>
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors text-[var(--red)]"
            onClick={onDelete}
          >
            <Trash2 size={14} />
            Delete
          </button>
        </div>

        <div className="text-center text-[11px] text-[var(--text-3)]">
          {skill.usedBy} workflows · {skill.runs7d.toLocaleString()} runs (7d) · {skill.avgLatency} avg
        </div>
      </div>
    </div>
  );
}

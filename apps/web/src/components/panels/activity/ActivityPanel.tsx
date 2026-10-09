import { EmptyState, ErrorState, LoadingState, PageHeader } from '@/components/ui/feedback';
import { useCollection, useUsers } from '@/lib/queries/collections';
import { useMemo, useState } from 'react';
import { Activity, List as ListIcon, } from 'lucide-react';
import type { ActivityEvent } from '@lofiaistudio/shared';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useActivity } from '@/lib/queries/orchestration';
import { exportFilteredActivity as exportActivity } from '@/lib/services/activityExport';

export function ActivityPanel() {
  const [search, setSearch] = useState('');
  const [modalityFilter, setModalityFilter] = useState<string>('all');
  const [runtimeFilter, setRuntimeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);

    const { openDrawer, pushToast } = useOrchestrationStore();
    const { data: projects = [] } = useCollection('projects');
    const { data: integrations = [] } = useCollection('integrations');
    const { data: users = [] } = useUsers();
    const { data: agents = [] } = useCollection('agents');
    const { data: workflows = [] } = useCollection('workflows');
  // Only the loading gate needs an unfiltered list; the content fetches its own.
  const { data: activity = [], isLoading, error, refetch } = useActivity();

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <PageHeader title="Activity" subtitle="Logging and observability" />
      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState title="Error loading data" message={error.message} onRetry={() => void refetch()} />
      ) : (
        <ActivityPanelContent />
      )}
    </div>
  );
}

function ActivityPanelContent() {
  const [search, setSearch] = useState('');
  const [modalityFilter, setModalityFilter] = useState<string>('all');
  const [runtimeFilter, setRuntimeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);

    const { openDrawer, pushToast } = useOrchestrationStore();
    const { data: projects = [] } = useCollection('projects');
    const { data: integrations = [] } = useCollection('integrations');
    const { data: users = [] } = useUsers();
    const { data: agents = [] } = useCollection('agents');
    const { data: workflows = [] } = useCollection('workflows');

  const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  'resource.sync.completed': 'Resource Sync',
  'runtime.text.completed': 'Text Generation',
  'runtime.image.completed': 'Image Generation',
  'runtime.video.completed': 'Video Generation',
  'runtime.audio.transcribed': 'Audio Transcription',
  'runtime.audio.synthesized': 'Speech Synthesis',
  'workflow.completed': 'Workflow Completed',
  'workflow.failed': 'Workflow Failed',
  'agent.created': 'Agent Created',
  'skill.executed': 'Skill Executed',
  'webhook.triggered': 'Webhook Triggered',
  'workflow.version.restored': 'Workflow Version Restored',
  };

  type TimeRange = '1h' | '6h' | '24h' | '7d' | '30d';

function getTimeRangeMs(range: TimeRange): number {
  switch (range) {
    case '1h': return 60 * 60 * 1000;
    case '6h': return 6 * 60 * 60 * 1000;
    case '24h': return 24 * 60 * 60 * 1000;
    case '7d': return 7 * 24 * 60 * 60 * 1000;
    case '30d': return 30 * 24 * 60 * 60 * 1000;
  }
}

  const [timeRange, setTimeRange] = useState<TimeRange>('24h');
  
  const [selectedProject, setSelectedProject] = useState<string>('all');
  const [selectedEnvironment, setSelectedEnvironment] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // The filters are the query key, so changing one is a new query rather than a reload
  // of everything the panel happens to share a store with.
  const activityParams = useMemo(
    () => ({
      from: new Date(Date.now() - getTimeRangeMs(timeRange)).toISOString(),
      projectId: selectedProject === 'all' ? undefined : selectedProject,
      environment: selectedEnvironment === 'all' ? undefined : selectedEnvironment,
      q: searchQuery || undefined,
      types: selectedTypes.length ? selectedTypes.join(',') : undefined,
      limit: '500',
    }),
    [timeRange, selectedProject, selectedEnvironment, searchQuery, selectedTypes],
  );
  const { data: activity = [] } = useActivity(activityParams);

  const filteredActivity = useMemo(() => {
    if (!selectedTypes.length) return activity;
    const allowed = new Set(selectedTypes);
    return activity.filter((event: ActivityEvent) => allowed.has(event.type));
  }, [activity, selectedTypes]);

const COMPANY_COLORS: Record<string, string> = {
  'resource.sync.completed': '#8884d8',
  'runtime.text.completed': '#82ca9d',
  'runtime.image.completed': '#ffc658',
  'runtime.video.completed': '#fd7e14',
  'runtime.audio.transcribed': '#6f42c1',
  'runtime.audio.synthesized': '#e83e8c',
  'workflow.completed': '#20c997',
  'workflow.failed': '#dc3545',
  'agent.created': '#fd7e14',
  'skill.executed': '#6610f2',
};

    const activityStats = useMemo(() => {
    const source = filteredActivity;
    if (!source || source.length === 0) {
      return { total: 0, successRate: 0, todayCount: 0, avgPerHour: 0, typeDistribution: [], timelineData: [] };
    }
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const recentActivity = source.filter((event) => new Date(event.createdAt) >= twentyFourHoursAgo);
    const typeCounts = source.reduce((acc, event) => { acc[event.type] = (acc[event.type] || 0) + 1; return acc; }, {} as Record<string, number>);
    const successfulActivities = source.filter((event) => event.tone === 'green').length;
    const successRate = source.length > 0 ? Math.round((successfulActivities / source.length) * 100) : 0;
    const timelineData = Array.from({ length: 24 }, (_, i) => {
      const hourStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23 - i, 0, 0);
      const hourEnd = new Date(hourStart.getTime() + 60 * 60 * 1000);
      const count = source.filter((event) => { const et = new Date(event.createdAt); return et >= hourStart && et < hourEnd; }).length;
      return { hour: `${23 - i}:00`, count };
    }).reverse();
    const typeDistribution = Object.entries(typeCounts).map(([type, count]) => ({
      name: ACTIVITY_TYPE_LABELS[type] || type, value: count, color: COMPANY_COLORS[type] || '#6c757d',
    })).sort((a, b) => b.value - a.value);
    return { total: source.length, successRate, todayCount: recentActivity.length, avgPerHour: Math.round(recentActivity.length / 24), typeDistribution, timelineData };
  }, [filteredActivity]);

  return (
    
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]"><Activity size={20} /> Activity Analytics</div>
            <div className="flex items-center gap-2">
              <select className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors" value={timeRange} onChange={(e) => setTimeRange(e.target.value as TimeRange)}>
                <option value="1h">Last Hour</option>
                <option value="6h">Last 6 Hours</option>
                <option value="24h">Last 24 Hours</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
              </select>
              <input className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors" placeholder="Search activity..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
              <select className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors" value={selectedProject} onChange={(e) => setSelectedProject(e.target.value)}>
                <option value="all">All Projects</option>
                {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
              <select className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors" value={selectedEnvironment} onChange={(e) => setSelectedEnvironment(e.target.value)}>
                <option value="all">All Environments</option>
                <option value="environment.dev">Dev</option>
                <option value="environment.staging">Staging</option>
                <option value="environment.prod">Production</option>
              </select>
              <button className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors" onClick={() => exportActivity({ from: new Date(Date.now() - getTimeRangeMs(timeRange)).toISOString(), projectId: selectedProject === 'all' ? undefined : selectedProject, environment: selectedEnvironment === 'all' ? undefined : selectedEnvironment, q: searchQuery || undefined, limit: '1000' }, 'csv')}>Export CSV</button>
              <button className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors" onClick={() => exportActivity({ from: new Date(Date.now() - getTimeRangeMs(timeRange)).toISOString(), projectId: selectedProject === 'all' ? undefined : selectedProject, environment: selectedEnvironment === 'all' ? undefined : selectedEnvironment, q: searchQuery || undefined, limit: '1000' }, 'json')}>Export JSON</button>
            </div>
          </div>
          <div className="p-5">
            <div className="mb-6 grid grid-cols-4 gap-3.5 max-[1100px]:grid-cols-2 max-[700px]:grid-cols-1">
              {[{ label: 'Total Events', value: activityStats.total, color: '#8884d8' }, { label: 'Success Rate', value: `${activityStats.successRate}%`, color: '#82ca9d' }, { label: 'Today', value: activityStats.todayCount, color: '#ffc658' }, { label: 'Estimated Cost (USD)', value: (() => { const totalCost = filteredActivity.reduce((sum, e) => sum + (e.cost?.amount || 0), 0); return totalCost.toFixed(2); })(), color: '#fd7e14' }].map((stat) => (
                <div key={stat.label} className="relative overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4 transition-[border-color,transform] after:absolute after:left-0 after:right-0 after:top-0 after:h-0.5 after:bg-[var(--bar-color,var(--accent))] after:opacity-70 after:content-[''] hover:-translate-y-px hover:border-[var(--border-strong)]" style={{ '--bar-color': stat.color } as React.CSSProperties}>
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--icon-bg,rgba(124,92,255,0.12))] text-[var(--icon-color,var(--accent))] [&>svg]:h-4 [&>svg]:w-4"><Activity size={20} /></div>
                  <div>
                    <div className="mt-3 text-[26px] font-bold tracking-[-0.02em] tabular-nums">{stat.value}</div>
                    <div className="mt-0.5 text-[12.5px] text-[var(--text-2)]">{stat.label}</div>
                  </div>
                </div>
              ))}
            </div>
            {/* <div className="h-[300px] rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
              <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5"><div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">Cost by Model / Provider</div></div>
              <div className="p-2.5">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={(() => { const map: Record<string, number> = {}; filteredActivity.forEach((e) => { const key = e.cost?.model || e.cost?.provider || 'unknown'; map[key] = (map[key] || 0) + (e.cost?.amount || 0); }); return Object.entries(map).map(([name, amount]) => ({ name, amount: Number(amount.toFixed(4)) })); })()}>
                    <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" tick={{ fontSize: 12 }} /><YAxis tick={{ fontSize: 12 }} /><Tooltip /><Legend verticalAlign="top" height={36} /><Bar dataKey="amount" fill="#8884d8" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div> */}
            {/* <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-5">
              <div className="h-[300px] rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
                <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5"><div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">Activity Timeline (Last 24h)</div></div>
                <div className="p-2.5">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={activityStats.timelineData} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="hour" tick={{ fontSize: 12 }} /><YAxis tick={{ fontSize: 12 }} /><Tooltip /><Legend verticalAlign="top" height={36} /><Line type="monotone" dataKey="count" stroke="#8884d8" activeDot={{ r: 8 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="h-[300px] rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
                <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5"><div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">Activity by Type</div></div>
                <div className="p-2.5">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={activityStats.typeDistribution} cx="50%" cy="50%" labelLine={false} label={({ name, value, percent }) => <div className="text-xs font-semibold">{name}: {percent}% ({value})</div>} dataKey="value" nameKey="name">
                        {activityStats.typeDistribution.map((entry, index) => <Cell key={`cell-${index}`} fill={entry.color} />)}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div> */}
            <div className="mb-3 flex flex-wrap gap-2">
              {['all', 'text', 'image', 'video', 'audio', 'workflow', 'agent', 'skill'].map((chip) => {
                const isActive = chip === 'all' ? selectedTypes.length === 0 : selectedTypes.includes(chip);
                const label = chip === 'all' ? 'All' : chip.charAt(0).toUpperCase() + chip.slice(1);
                return (<button key={chip} className={`inline-flex cursor-pointer items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold ${isActive ? 'border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)]' : 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]'}`} onClick={() => { if (chip === 'all') setSelectedTypes([]); else setSelectedTypes((prev) => prev.includes(chip) ? prev.filter((t) => t !== chip) : [...prev, chip]); }}>{label}</button>);
              })}
            </div>
            <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
              <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5"><div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">Recent Activity</div></div>
              <div className="flex max-h-[400px] flex-col overflow-y-auto">
                {filteredActivity.slice(0, 20).map((event: ActivityEvent) => {
                  const isSuccess = event.tone === 'green';
                  return (<div key={event.id} className="flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors last:border-b-0 hover:bg-[var(--bg-2)] border-l-4 pl-3" style={{ borderLeftColor: ACTIVITY_TYPE_LABELS[event.type] ? COMPANY_COLORS[event.type] || '#6c757d' : '#6c757d' }}>
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)] [&>svg]:h-4 [&>svg]:w-4"><Activity size={16} color={isSuccess ? '#28a745' : '#dc3545'} /></div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[13.5px] font-semibold"><span className="mr-2 rounded px-1.5 py-0.5 text-[10px] text-white" style={{ backgroundColor: COMPANY_COLORS[event.type] || '#6c757d' }}>{ACTIVITY_TYPE_LABELS[event.type] || event.type}</span>{event.title}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">{event.message}</div>
                    </div>
                    <div className="shrink-0 text-xs text-[var(--text-2)]">{new Date(event.createdAt).toLocaleString()}{isSuccess && <span className="inline-block h-[7px] w-[7px] animate-[orch-pulse_1.6s_ease-in-out_infinite] rounded-full bg-current shadow-[0_0_8px_currentColor] ml-2" />}</div>
                  </div>);
                })}
              </div>
            </div>
          </div>
        </div>
  );
}
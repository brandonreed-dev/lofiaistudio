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
    <div className="orch-view">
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
    
        <div className="orch-card">
          <div className="orch-card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="orch-card-title"><Activity size={20} /> Activity Analytics</div>
            <div className="orch-filter" style={{ display: 'flex', gap: 8 }}>
              <select className="orch-select" value={timeRange} onChange={(e) => setTimeRange(e.target.value as TimeRange)}>
                <option value="1h">Last Hour</option>
                <option value="6h">Last 6 Hours</option>
                <option value="24h">Last 24 Hours</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
              </select>
              <input className="orch-select" placeholder="Search activity..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
              <select className="orch-select" value={selectedProject} onChange={(e) => setSelectedProject(e.target.value)}>
                <option value="all">All Projects</option>
                {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
              <select className="orch-select" value={selectedEnvironment} onChange={(e) => setSelectedEnvironment(e.target.value)}>
                <option value="all">All Environments</option>
                <option value="environment.dev">Dev</option>
                <option value="environment.staging">Staging</option>
                <option value="environment.prod">Production</option>
              </select>
              <button className="orch-btn xs" onClick={() => exportActivity({ from: new Date(Date.now() - getTimeRangeMs(timeRange)).toISOString(), projectId: selectedProject === 'all' ? undefined : selectedProject, environment: selectedEnvironment === 'all' ? undefined : selectedEnvironment, q: searchQuery || undefined, limit: '1000' }, 'csv')}>Export CSV</button>
              <button className="orch-btn xs" onClick={() => exportActivity({ from: new Date(Date.now() - getTimeRangeMs(timeRange)).toISOString(), projectId: selectedProject === 'all' ? undefined : selectedProject, environment: selectedEnvironment === 'all' ? undefined : selectedEnvironment, q: searchQuery || undefined, limit: '1000' }, 'json')}>Export JSON</button>
            </div>
          </div>
          <div className="orch-card-body" style={{ padding: '20px' }}>
            <div className="orch-grid orch-grid-4" style={{ marginBottom: '24px' }}>
              {[{ label: 'Total Events', value: activityStats.total, color: '#8884d8' }, { label: 'Success Rate', value: `${activityStats.successRate}%`, color: '#82ca9d' }, { label: 'Today', value: activityStats.todayCount, color: '#ffc658' }, { label: 'Estimated Cost (USD)', value: (() => { const totalCost = filteredActivity.reduce((sum, e) => sum + (e.cost?.amount || 0), 0); return totalCost.toFixed(2); })(), color: '#fd7e14' }].map((stat) => (
                <div key={stat.label} className="orch-stat" style={{ '--bar-color': stat.color } as React.CSSProperties}>
                  <div className="orch-stat-icon"><Activity size={20} /></div>
                  <div className="orch-stat-content">
                    <div className="orch-stat-value">{stat.value}</div>
                    <div className="orch-stat-label">{stat.label}</div>
                  </div>
                </div>
              ))}
            </div>
            {/* <div className="orch-card" style={{ height: '300px' }}>
              <div className="orch-card-header"><div className="orch-card-title">Cost by Model / Provider</div></div>
              <div className="orch-card-body" style={{ padding: '10px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={(() => { const map: Record<string, number> = {}; filteredActivity.forEach((e) => { const key = e.cost?.model || e.cost?.provider || 'unknown'; map[key] = (map[key] || 0) + (e.cost?.amount || 0); }); return Object.entries(map).map(([name, amount]) => ({ name, amount: Number(amount.toFixed(4)) })); })()}>
                    <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" tick={{ fontSize: 12 }} /><YAxis tick={{ fontSize: 12 }} /><Tooltip /><Legend verticalAlign="top" height={36} /><Bar dataKey="amount" fill="#8884d8" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div> */}
            {/* <div className="orch-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '20px', marginBottom: '24px' }}>
              <div className="orch-card" style={{ height: '300px' }}>
                <div className="orch-card-header"><div className="orch-card-title">Activity Timeline (Last 24h)</div></div>
                <div className="orch-card-body" style={{ padding: '10px' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={activityStats.timelineData} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="hour" tick={{ fontSize: 12 }} /><YAxis tick={{ fontSize: 12 }} /><Tooltip /><Legend verticalAlign="top" height={36} /><Line type="monotone" dataKey="count" stroke="#8884d8" activeDot={{ r: 8 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="orch-card" style={{ height: '300px' }}>
                <div className="orch-card-header"><div className="orch-card-title">Activity by Type</div></div>
                <div className="orch-card-body" style={{ padding: '10px' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={activityStats.typeDistribution} cx="50%" cy="50%" labelLine={false} label={({ name, value, percent }) => <div style={{ fontSize: 12, fontWeight: 600, fill: '#fff' }}>{name}: {percent}% ({value})</div>} dataKey="value" nameKey="name">
                        {activityStats.typeDistribution.map((entry, index) => <Cell key={`cell-${index}`} fill={entry.color} />)}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div> */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              {['all', 'text', 'image', 'video', 'audio', 'workflow', 'agent', 'skill'].map((chip) => {
                const isActive = chip === 'all' ? selectedTypes.length === 0 : selectedTypes.includes(chip);
                const label = chip === 'all' ? 'All' : chip.charAt(0).toUpperCase() + chip.slice(1);
                return (<button key={chip} className={`orch-chip${isActive ? ' blue' : ''}`} style={{ cursor: 'pointer' }} onClick={() => { if (chip === 'all') setSelectedTypes([]); else setSelectedTypes((prev) => prev.includes(chip) ? prev.filter((t) => t !== chip) : [...prev, chip]); }}>{label}</button>);
              })}
            </div>
            <div className="orch-card">
              <div className="orch-card-header"><div className="orch-card-title">Recent Activity</div></div>
              <div className="orch-list" style={{ maxHeight: '400px', overflowY: 'auto' }}>
                {filteredActivity.slice(0, 20).map((event: ActivityEvent) => {
                  const isSuccess = event.tone === 'green';
                  return (<div key={event.id} className={`orch-row${isSuccess ? ' success' : ''}`} style={{ borderLeft: `4px solid ${ACTIVITY_TYPE_LABELS[event.type] ? COMPANY_COLORS[event.type] || '#6c757d' : '#6c757d'}`, paddingLeft: '12px' }}>
                    <div className="orch-row-icon"><Activity size={16} color={isSuccess ? '#28a745' : '#dc3545'} /></div>
                    <div className="orch-row-main">
                      <div className="orch-row-title"><span className="orch-badge" style={{ backgroundColor: COMPANY_COLORS[event.type] || '#6c757d', color: 'white', fontSize: 10, padding: '2px 6px', borderRadius: 4, marginRight: '8px' }}>{ACTIVITY_TYPE_LABELS[event.type] || event.type}</span>{event.title}</div>
                      <div className="orch-row-sub">{event.message}</div>
                    </div>
                    <div className="orch-row-meta" style={{ fontSize: 11 }}>{new Date(event.createdAt).toLocaleString()}{isSuccess && <span className="orch-dot pulse" style={{ marginLeft: '8px' }} />}</div>
                  </div>);
                })}
              </div>
            </div>
          </div>
        </div>
  );
}
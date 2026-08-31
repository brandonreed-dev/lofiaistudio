import { useEffect, useMemo } from 'react';
import { useModelStore, useRuntimeStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestration';
import type { View } from '@/stores';
import { Plus } from 'lucide-react';
import { CloudProvidersPanel } from './integrations/CloudProvidersPanel';
import { ServersPanel } from './servers/ServersPanel';
import { ModelsPanel } from './models/ModelsPanel';
import { ActivityPanel } from './activity/ActivityPanel';
import { SettingsPanel } from './settings/SettingsPanel';
import { LicensePanel } from './license/LicensePanel';
import { ComingSoonPanel } from './comingsoon/ComingSoonPanel';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line,
} from 'recharts';

const COPY: Record<string, { title: string; subtitle: string }> = {
  servers: { title: 'Servers', subtitle: 'Runtime connections and status' },
  models: { title: 'Models', subtitle: 'Available AI models across runtimes' },
  integrations: { title: 'Integrations', subtitle: 'Third-party service connections' },
  activity: { title: 'Activity', subtitle: 'Logging and observability' },
  license: { title: 'License', subtitle: 'License information and community support' },
  settings: { title: 'Settings', subtitle: 'Configure runtimes, defaults, and preferences' },
  reports: { title: 'Reports', subtitle: 'Coming Soon'},
  posts: { title: 'Posts', subtitle: 'Coming Soon'},
  issues: { title: 'Issues', subtitle: 'Coming Soon'},
  plugins: { title: 'Plugins', subtitle: 'Coming Soon'},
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

export function OrchestrationPanel({ view }: { view: View }) {
  const { runtimes, connectRuntimes, error: runtimeError } = useRuntimeStore();
  const { models, fetchModels } = useModelStore();
  const {
    activity, projects, openDrawer, loadAll, agents, isLoading, error: orchestrationError,
  } = useOrchestrationStore();

  useEffect(() => { loadAll(); }, [loadAll]);

  useEffect(() => {
    if (view === 'models') {
      fetchModels('text');
      fetchModels('image');
      fetchModels('audio');
      fetchModels('video');
    }
  }, [fetchModels, view]);



  const copy = COPY[view] || { title: view, subtitle: '' };
  const allModels = useMemo(() => [...models.text, ...models.image, ...models.audio, ...models.video], [models]);



  // Show loading state for data-heavy views
  if (isLoading && !activity.length && !projects.length && !agents.length) {
    return (
      <div className="orch-view">
        <div className="orch-view-header">
          <div>
            <h1 className="orch-view-title">{copy?.title || view}</h1>
            <p className="orch-view-subtitle">{copy?.subtitle || ''}</p>
          </div>
        </div>
        <div className="orch-card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-2)' }}>
          <div style={{ fontSize: 14, marginBottom: 8 }}>Loading...</div>
          <div style={{ fontSize: 12 }}>Fetching data from server</div>
        </div>
      </div>
    );
  }

  if (orchestrationError) {
    return (
      <div className="orch-view">
        <div className="orch-view-header">
          <div>
            <h1 className="orch-view-title">{copy?.title || view}</h1>
            <p className="orch-view-subtitle">{copy?.subtitle || ''}</p>
          </div>
        </div>
        <div className="orch-card" style={{ padding: 48, textAlign: 'center', color: 'var(--red)' }}>
          <div style={{ fontSize: 14, marginBottom: 8 }}>Error loading data</div>
          <div style={{ fontSize: 12, color: 'var(--text-2)' }}>{orchestrationError}</div>
          <button className="orch-btn primary" style={{ marginTop: 12 }} onClick={loadAll}>Retry</button>
        </div>
      </div>
    );
  }

  return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">{copy?.title || view}</h1>
          <p className="orch-view-subtitle">{copy?.subtitle || ''}</p>
        </div>
        <div className="orch-view-actions">
          {isLoading && <span style={{ fontSize: 12, color: 'var(--text-2)' }}>Loading...</span>}
          {view === 'servers' && <button className="orch-btn primary" onClick={connectRuntimes}>Refresh runtimes</button>}
          {view === 'projects' && <button className="orch-btn primary" onClick={() => openDrawer('project')}><Plus size={14} /> New project</button>}
          {view === 'integrations' && <button className="orch-btn primary" onClick={() => openDrawer('integration')}>Add integration</button>}
        </div>
      </div>

      {view === 'servers' && <ServersPanel runtimes={runtimes} onRefresh={connectRuntimes} error={runtimeError} />}

      {view === 'models' && <ModelsPanel allModels={allModels} />}

      {view === 'activity' && <ActivityPanel />}

      {view === 'integrations' && <CloudProvidersPanel />}

      {view === 'license' && <LicensePanel />}

      {view === 'settings' && <SettingsPanel />}

      {view === 'plugins' && <ComingSoonPanel />}

      {view === 'posts' && <ComingSoonPanel />}

      {view === 'issues' && <ComingSoonPanel />}

      {view === 'reports' && <ComingSoonPanel />}
    </div>
  );
}
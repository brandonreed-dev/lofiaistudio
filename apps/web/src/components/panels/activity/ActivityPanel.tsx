import { useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ActivityEvent } from '@lofiaistudio/shared';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { createEntity, useCollection } from '@/lib/queries/collections';
import { useActivity } from '@/lib/queries/orchestration';
import { downloadActivity } from '@/lib/services/activityExport';
import { pathForView } from '@/routes/routePaths';
import { useOrchestrationStore } from '@/stores';
import { ACTIVITY_PAGE_SIZE, useActivityStore } from '@/stores/activityStore';
import { nextTaskKey, tasksByColumn } from '@/components/panels/tasks/taskBoardHelpers';
import { ScopeCoverage } from '../shared/ScopeCoverage';
import { useProjectScope } from '../shared/useProjectScope';
import { RANGE_MS } from './activityCatalog';
import {
  activityKpis,
  activityWindow,
  applyActivityFilters,
  bucketize,
  coverageOf,
  entityTarget,
  eventsInWindow,
  facetCounts,
  groupTopErrors,
  latencyBuckets,
  modelCounts,
  parseActivityQuery,
  percentile,
  previousWindowEvents,
  sortActivity,
} from './activityHelpers';
import { useActivityHotkeys } from './hooks/useActivityHotkeys';
import { ActivityChartCard } from './parts/ActivityChartCard';
import { ActivityDetailDrawer } from './parts/ActivityDetailDrawer';
import { ActivityFacets } from './parts/ActivityFacets';
import { ActivityHeader } from './parts/ActivityHeader';
import { ActivityKpiGrid } from './parts/ActivityKpiGrid';
import { ActivityLogCard } from './parts/ActivityLogCard';
import { ActivityPresets } from './parts/ActivityPresets';
import { ActivitySideRail } from './parts/ActivitySideRail';

/**
 * The Activity panel.
 *
 * One request per range: the window is anchored when the range changes (or the
 * user refreshes), `Live tail` polls the same cache key, and every facet is
 * applied client-side over the loaded rows. That is what keeps the counts, the
 * chart and the log in agreement — three sources filtered three ways was the
 * old panel's problem.
 *
 * Nothing is estimated: a figure with no measurement renders `—` plus a
 * coverage caption, and legacy rows with no status are counted as “unknown”
 * rather than being inferred from their colour.
 */
export function ActivityPanel() {
  const navigate = useNavigate();
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const searchRef = useRef<HTMLInputElement>(null);

  const range = useActivityStore((state) => state.range);
  const density = useActivityStore((state) => state.density);
  const live = useActivityStore((state) => state.live);
  const anchor = useActivityStore((state) => state.anchor);
  const search = useActivityStore((state) => state.search);
  const filters = useActivityStore((state) => state.filters);
  const preset = useActivityStore((state) => state.preset);
  const sortKey = useActivityStore((state) => state.sortKey);
  const sortDirection = useActivityStore((state) => state.sortDirection);
  const page = useActivityStore((state) => state.page);
  const customWindow = useActivityStore((state) => state.window);
  const selectedEventId = useActivityStore((state) => state.selectedEventId);

  const setRange = useActivityStore((state) => state.setRange);
  const setDensity = useActivityStore((state) => state.setDensity);
  const setLive = useActivityStore((state) => state.setLive);
  const refreshWindow = useActivityStore((state) => state.refresh);
  const setSearch = useActivityStore((state) => state.setSearch);
  const toggleFacet = useActivityStore((state) => state.toggleFacet);
  const setFacet = useActivityStore((state) => state.setFacet);
  const clearFilters = useActivityStore((state) => state.clearFilters);
  const applyPreset = useActivityStore((state) => state.applyPreset);
  const setSort = useActivityStore((state) => state.setSort);
  const setWindow = useActivityStore((state) => state.setWindow);
  const setPage = useActivityStore((state) => state.setPage);
  const selectEvent = useActivityStore((state) => state.selectEvent);

  const params = useMemo(
    () => ({ from: new Date(anchor - RANGE_MS[range]).toISOString(), limit: '1000' }),
    [anchor, range],
  );
  const { data: activity = [], isLoading, error, refetch, dataUpdatedAt } = useActivity(params, { live });

  const projectsQuery = useCollection('projects');
  const boardQuery = useCollection('tasks');
  const projectNames = useMemo(
    () => Object.fromEntries((projectsQuery.data ?? []).map((project) => [project.id, project.name])),
    [projectsQuery.data],
  );
  const { isVisible, effectiveScopeId, label } = useProjectScope();

  /**
   * The events the scope allows.
   *
   * Every derived figure below — the buckets, the KPIs, the facets, the error groups, the export —
   * reads this list rather than the raw payload, so a scoped panel cannot show a chart that
   * disagrees with its table.
   */
  const scopedActivity = useMemo(() => activity.filter((event) => isVisible(event)), [activity, isVisible]);

  const nowMs = dataUpdatedAt || anchor;
  const window = useMemo(() => activityWindow(range, new Date(nowMs), customWindow), [range, nowMs, customWindow]);
  const parsed = useMemo(() => parseActivityQuery(search), [search]);
  const filtered = useMemo(
    () => applyActivityFilters(scopedActivity, filters, parsed, preset),
    [scopedActivity, filters, parsed, preset],
  );
  const scoped = useMemo(() => eventsInWindow(filtered, window), [filtered, window]);
  const visible = useMemo(() => sortActivity(scoped, sortKey, sortDirection), [scoped, sortKey, sortDirection]);
  const previous = useMemo(() => previousWindowEvents(filtered, window), [filtered, window]);
  const buckets = useMemo(() => bucketize(scoped, window), [scoped, window]);
  const facets = useMemo(
    () => facetCounts(eventsInWindow(scopedActivity, window), filters, parsed, preset),
    [scopedActivity, window, filters, parsed, preset],
  );
  const coverage = useMemo(() => coverageOf(scoped), [scoped]);
  const kpis = useMemo(() => activityKpis(buckets, scoped, previous), [buckets, scoped, previous]);
  const errors = useMemo(() => groupTopErrors(scoped), [scoped]);
  const models = useMemo(() => modelCounts(scoped), [scoped]);
  const latency = useMemo(() => latencyBuckets(scoped), [scoped]);
  const durations = useMemo(
    () => scoped.map((event) => event.durationMs).filter((value): value is number => typeof value === 'number'),
    [scoped],
  );

  const selected = selectedEventId ? (scopedActivity.find((event) => event.id === selectedEventId) ?? null) : null;
  const selectedIndex = selected ? visible.findIndex((event) => event.id === selected.id) : -1;
  const selectedProjectName = selected?.projectId ? projectNames[selected.projectId] : undefined;
  const hasFilters =
    search.trim().length > 0 ||
    preset !== 'all' ||
    customWindow !== null ||
    Object.values(filters).some((list) => list.length > 0);

  const step = useCallback(
    (delta: 1 | -1) => {
      if (visible.length === 0) return;
      const index = visible.findIndex((event) => event.id === selectedEventId);
      const next = index === -1 ? 0 : Math.min(visible.length - 1, Math.max(0, index + delta));
      selectEvent(visible[next]?.id ?? null);
    },
    [selectEvent, selectedEventId, visible],
  );

  const handleEscape = useCallback(() => {
    if (selectedEventId) selectEvent(null);
    else if (customWindow) setWindow(null);
  }, [customWindow, selectEvent, selectedEventId, setWindow]);

  useActivityHotkeys({
    onFocusSearch: () => searchRef.current?.focus(),
    onNext: () => step(1),
    onPrevious: () => step(-1),
    onEscape: handleEscape,
    onToggleLive: () => setLive(!live),
    onRange: setRange,
  });

  const handleExport = useCallback(
    (format: 'csv' | 'json') => {
      downloadActivity(visible as ActivityEvent[], format);
      pushToast(`Exported ${visible.length} event${visible.length === 1 ? '' : 's'} as ${format.toUpperCase()}`);
    },
    [pushToast, visible],
  );

  const handleCopy = useCallback(() => {
    if (!selected) return;
    const text = JSON.stringify(selected, null, 2);
    void navigator.clipboard?.writeText(text).then(
      () => pushToast('Event JSON copied'),
      () => pushToast('Could not copy to the clipboard'),
    );
  }, [pushToast, selected]);

  const handleCreateTask = useCallback(() => {
    if (!selected) return;
    const tasks = boardQuery.data ?? [];
    const todo = tasksByColumn(tasks).todo;
    const order = todo.length > 0 ? todo[todo.length - 1]!.order + 1 : 0;
    void createEntity('tasks', {
      name: `Investigate: ${selected.title}`,
      key: nextTaskKey(tasks),
      description: `${selected.message}\n\nActivity event ${selected.id} (${selected.type}) at ${selected.createdAt}.`,
      status: 'todo',
      priority: 'medium',
      labels: [],
      subtasks: [],
      comments: [],
      order,
    }).then(() => pushToast('Task created in Tasks'));
  }, [boardQuery.data, pushToast, selected]);

  const investigate = useCallback(
    (message: string) => {
      setSearch(message.split(/\s+/).slice(0, 3).join(' '));
      setFacet('statuses', ['error']);
    },
    [setFacet, setSearch],
  );

  return (
    <div className="mx-auto px-7 pb-12 pt-6">
      <ActivityHeader
        range={range}
        onRange={setRange}
        search={search}
        onSearch={setSearch}
        searchRef={searchRef}
        live={live}
        onLive={setLive}
        onRefresh={() => {
          refreshWindow();
          void refetch();
        }}
        onExport={handleExport}
        environmentOptions={facets.environments}
        selectedEnvironments={filters.environments}
        onFacet={setFacet}
        exporting={isLoading}
      />

      {isLoading && activity.length === 0 ? (
        <LoadingState />
      ) : error && activity.length === 0 ? (
        <ErrorState title="Error loading activity" message={error.message} onRetry={() => void refetch()} />
      ) : (
        <>
          {error && (
            <div className="mb-3 rounded-lg border border-[var(--amber)]/40 bg-[var(--amber)]/10 px-3 py-2 text-xs text-[var(--amber)]">
              Refresh failed: {error.message}. Showing the last loaded window.
            </div>
          )}

          <ActivityKpiGrid kpis={kpis} />
          <ActivityPresets preset={preset} onSelect={applyPreset} hasDuration={coverage.withDuration > 0} />

          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[200px_minmax(0,1fr)] xl:grid-cols-[225px_minmax(0,1fr)_300px]">
            <ActivityFacets
              facets={facets}
              filters={filters}
              onToggle={toggleFacet}
              onClear={clearFilters}
              hasFilters={hasFilters}
            />

            <main className="min-w-0">
              <ActivityChartCard
                buckets={buckets}
                window={customWindow}
                onSelectBucket={(bucket) =>
                  setWindow({ from: bucket.start.toISOString(), to: bucket.end.toISOString() })
                }
                onClearWindow={() => setWindow(null)}
              />
              <ActivityLogCard
                events={visible}
                page={page}
                pageSize={ACTIVITY_PAGE_SIZE}
                onPage={setPage}
                density={density}
                onDensity={setDensity}
                sortKey={sortKey}
                sortDirection={sortDirection}
                onSort={setSort}
                selectedId={selectedEventId}
                onOpen={(event) => selectEvent(event.id)}
                projectNames={projectNames}
                truncated={scopedActivity.length >= 1000}
                totalLoaded={scopedActivity.length}
                hasFilters={hasFilters}
                onClearFilters={clearFilters}
              />
            </main>

            <div className="min-w-0 lg:col-span-2 xl:col-span-1">
              {effectiveScopeId && (
                <ScopeCoverage
                  scopeLabel={label}
                  inScope={scopedActivity.length}
                  unattributed={activity.filter((event) => !event.projectId).length}
                  total={activity.length}
                />
              )}
              <ActivitySideRail
                events={scoped.length}
                coverage={coverage}
                latency={latency}
                p50={percentile(durations, 0.5)}
                p90={percentile(durations, 0.9)}
                p99={percentile(durations, 0.99)}
                typeOptions={facets.types}
                errors={errors}
                models={models}
                onInvestigate={investigate}
              />
            </div>
          </div>
        </>
      )}

      {selected && (
        <ActivityDetailDrawer
          key={selected.id}
          event={selected}
          target={entityTarget(selected)}
          {...(selectedProjectName ? { projectName: selectedProjectName } : {})}
          hasPrevious={selectedIndex > 0}
          hasNext={selectedIndex >= 0 && selectedIndex < visible.length - 1}
          onClose={() => selectEvent(null)}
          onPrevious={() => step(-1)}
          onNext={() => step(1)}
          onCopy={handleCopy}
          onOpenEntity={(target) => navigate(pathForView(target.view))}
          onCreateTask={handleCreateTask}
        />
      )}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { ErrorState, EmptyState, LoadingState } from '@/components/ui/feedback';
import { Pagination, pageCountFor, pageSlice } from '@/components/ui/pagination';
import { useCollection } from '@/lib/queries/collections';
import { useRuntimes } from '@/lib/queries/runtimes';
import { useSkillVersions } from '@/lib/queries/skillVersions';
import { useSeedStatus } from '@/lib/queries/seed';
import { useSkillListPrefs } from '@/stores/listPrefsStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useSkillsStore } from '@/stores/skillsStore';
import { useSkillActions } from './hooks/useSkillActions';
import { useSkillAssociations } from './hooks/useSkillAssociations';
import { useSkillRunsWindow } from './hooks/useSkillRunsWindow';
import { useSkillsHotkeys } from './hooks/useSkillsHotkeys';
import { SkillAttentionCard } from './parts/SkillAttentionCard';
import { DefaultsCard } from './parts/DefaultsCard';
import { SkillKpiRow } from './parts/SkillKpiRow';
import { SkillMostUsedCard } from './parts/SkillMostUsedCard';
import { SkillsHeader } from './parts/SkillsHeader';
import { useProjectScope } from '../shared/useProjectScope';
import { SkillTabs } from './parts/SkillTabs';
import { SkillBulkBar } from './parts/installed/SkillBulkBar';
import { SkillFilterBar } from './parts/installed/SkillFilterBar';
import { SkillGrid } from './parts/installed/SkillGrid';
import { SkillTable } from './parts/installed/SkillTable';
import { SkillCategoriesTab } from './parts/categories/SkillCategoriesTab';
import { SkillHistoryTab } from './parts/history/SkillHistoryTab';
import {
  filterSkills,
  isCustomSkill,
  mostUsedSkills,
  skillAttentionRows,
  skillCategoryCounts,
  skillDeleteImpact,
  skillEntries,
  skillKpis,
  sortSkills,
} from './skillHelpers';
import type { SkillAttentionRow, SkillEntry } from './types';

/**
 * The Skills panel.
 *
 * One runs request covers the window and the window before it, and one versions request covers
 * every published snapshot; every figure is derived from those rows — so the KPIs, the per-row
 * stats, the sparklines, the category totals and the version badges cannot disagree, and a filter
 * click costs no request.
 *
 * The panel reports only what it can measure: a run count is a recorded run, `used by` is a real
 * lookup over agents and workflow graphs, `unavailable` is a declared runtime matched against the
 * live runtime list, and anything nobody measured (a latency for a skill that has not run, a
 * duration for a workflow trigger) shows `—` with a caption rather than a zero.
 *
 * **The panel owns no editor state.** One skill is open at a time, in the tabbed lightbox the
 * shared drawer delegates to, and *which* skill and *which* tab live in the orchestration slice —
 * so a row click, the ⋯ menu, the header button, the hotkey and the command palette all open the
 * same surface by asking the store for it.
 */
export function SkillsPanel() {
  const { data: allSkills = [], isLoading, isError } = useCollection('skills');
  const { isVisible } = useProjectScope();
  /**
   * The scope, applied once, before anything derives from it.
   *
   * `skillEntries` (the rows with their measured run stats), the KPI row, the tab counts, the
   * category counts and the filter bar all read this list, so a filtered table cannot sit beside a
   * figure that counts every project. A `global` skill is visible in every project — that is the flag
   * the shipped bundle's universal defaults carry.
   */
  const skills = useMemo(() => allSkills.filter((skill) => isVisible(skill)), [allSkills, isVisible]);
  const { data: agents = [] } = useCollection('agents');
  const { data: versions = [] } = useSkillVersions();
  const { data: runtimes = [] } = useRuntimes();
  const { data: seedStatus } = useSeedStatus();
  const runsWindow = useSkillRunsWindow();
  // Destructured so the memo dependencies are the plain arrays rather than a fresh object.
  const { current: currentRuns, previous: previousRuns, dayKeys } = runsWindow;
  const associations = useSkillAssociations(skills);
  const actions = useSkillActions();
  const { toggleStar, isStarred, getTags } = useSkillListPrefs();

  const tab = useSkillsStore((state) => state.tab);
  const view = useSkillsStore((state) => state.view);
  const search = useSkillsStore((state) => state.search);
  const category = useSkillsStore((state) => state.category);
  const execution = useSkillsStore((state) => state.execution);
  const status = useSkillsStore((state) => state.status);
  const starredOnly = useSkillsStore((state) => state.starredOnly);
  const sort = useSkillsStore((state) => state.sort);
  const selection = useSkillsStore((state) => state.selection);
  const setCategory = useSkillsStore((state) => state.setCategory);
  const setTab = useSkillsStore((state) => state.setTab);
  const toggleSelected = useSkillsStore((state) => state.toggleSelected);
  const setSelection = useSkillsStore((state) => state.setSelection);

  const drawerKind = useOrchestrationStore((state) => state.drawerKind);
  const closeDrawer = useOrchestrationStore((state) => state.closeDrawer);
  const searchRef = useRef<HTMLInputElement>(null);

  const entries = useMemo(
    () => skillEntries(skills, { runs: currentRuns, dayKeys, associations, runtimes, versions, isStarred }),
    [associations, currentRuns, dayKeys, isStarred, runtimes, skills, versions],
  );

  const visible = useMemo(
    () =>
      sortSkills(
        filterSkills(entries, { tab, search, category, execution, status, starredOnly, sort }, { getTags }),
        sort,
      ),
    [category, entries, execution, getTags, search, sort, starredOnly, status, tab],
  );

  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;
  const { rows: pageEntries, page: currentPage } = pageSlice(visible, page, PAGE_SIZE);
  const pages = pageCountFor(visible.length, PAGE_SIZE);

  // A filter or tab change is a new list; keeping page 4 would show an arbitrary slice.
  useEffect(() => {
    setPage(1);
  }, [tab, search, category, execution, status, starredOnly, sort, visible.length]);

  const kpis = useMemo(
    () => skillKpis({ skills, entries, runs: currentRuns, previousRuns }),
    [currentRuns, entries, previousRuns, skills],
  );
  const attention = useMemo(() => skillAttentionRows(entries), [entries]);
  const mostUsed = useMemo(() => mostUsedSkills(entries), [entries]);
  const counts = useMemo(
    () => ({
      installed: skills.length,
      custom: entries.filter((entry) => isCustomSkill(entry.skill)).length,
      categories: skillCategoryCounts(skills).length,
      history: currentRuns.length,
    }),
    [currentRuns.length, entries, skills],
  );
  const selectedEntries = useMemo(
    () => entries.filter((entry) => selection.includes(entry.skill.id)),
    [entries, selection],
  );

  useSkillsHotkeys({
    onFocusSearch: () => searchRef.current?.focus(),
    onNewSkill: () => actions.open(),
    // Radix handles Escape for the lightbox itself; this is the panel's half, so a keystroke that
    // reaches the page still closes the editor and nothing else.
    onEscape: () => {
      if (drawerKind === 'skill') closeDrawer();
    },
  });

  const onAttentionAction = (row: SkillAttentionRow) => {
    const skillId = row.action?.skillId;
    const entry = skillId ? entries.find((candidate) => candidate.skill.id === skillId) : undefined;
    if (entry) {
      actions.open(entry.skill, 'overview');
      return;
    }
    actions.openServers();
  };

  const bulkDelete = async (targets: SkillEntry[]) => {
    for (const entry of targets) {
      await actions.remove(entry.skill, skillDeleteImpact(entry));
    }
    setSelection([]);
  };

  return (
    <div className="relative mx-auto px-7 pb-12 pt-6">
      {actions.dialog}
      <SkillsHeader onNewSkill={() => actions.open()} onImportFiles={(files) => void actions.importFiles(files)} />

      {isError ? (
        <ErrorState
          title="The skill list could not be loaded"
          message="The server did not answer /api/skills."
          onRetry={runsWindow.refetch}
        />
      ) : isLoading ? (
        <LoadingState />
      ) : (
        <>
          <SkillKpiRow kpis={kpis} />

          <DefaultsCard status={seedStatus} />

          <div className="mb-4 grid gap-3.5 lg:grid-cols-[1.1fr_1fr]">
            <SkillMostUsedCard entries={mostUsed} />
            <SkillAttentionCard rows={attention} onAction={onAttentionAction} />
          </div>

          <SkillTabs counts={counts} />

          {tab === 'categories' ? (
            <SkillCategoriesTab
              entries={entries}
              onSelectCategory={(name) => {
                setCategory(name);
                setTab('installed');
              }}
            />
          ) : tab === 'history' ? (
            <SkillHistoryTab />
          ) : (
            <>
              <SkillFilterBar skills={skills} entries={entries} searchRef={searchRef} />

              {visible.length === 0 ? (
                <EmptyState
                  title={
                    skills.length > 0
                      ? 'No skills match these filters.'
                      : // Distinguish "this project has none" from "the Studio has none": with the
                        // scope on, a filtered-out list is not an empty install, and saying so is
                        // what stops a user thinking their skills were deleted.
                        allSkills.length > 0
                        ? 'No skills in this project.'
                        : 'No skills installed yet.'
                  }
                  subtitle={
                    skills.length > 0
                      ? 'Clear the filters to see the whole list.'
                      : allSkills.length > 0
                        ? 'Studio-wide skills and anything created before scoping live in Internal.'
                        : 'Create one, or import a definition from another Studio.'
                  }
                />
              ) : view === 'grid' ? (
                <SkillGrid entries={pageEntries} actions={actions} onToggleStar={(skillId) => toggleStar(skillId)} />
              ) : (
                <SkillTable
                  entries={pageEntries}
                  actions={actions}
                  selection={selection}
                  onToggleSelected={toggleSelected}
                  onToggleStar={(skillId) => toggleStar(skillId)}
                />
              )}

              {pages > 1 && (
                <Pagination
                  page={currentPage}
                  pageCount={pages}
                  onPage={setPage}
                  label="Skill pages"
                  className="mt-3"
                />
              )}
            </>
          )}

          <SkillBulkBar
            selected={selectedEntries}
            agents={agents}
            onExport={(targets) => targets.forEach((entry) => actions.exportSkill(entry.skill))}
            onGrant={(targets, chosen) => {
              for (const entry of targets) void actions.grantToAgents(entry.skill, chosen);
            }}
            onDelete={(targets) => void bulkDelete(targets)}
            onClear={() => setSelection([])}
          />
        </>
      )}
    </div>
  );
}

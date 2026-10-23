import { RotateCw, Search } from 'lucide-react';
import type { RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { ACTIVITY_RANGES } from '../activityCatalog';
import type { ActivityFacetOption, ActivityRange } from '../types';

/**
 * The header: range, search, live tail and the two exports.
 *
 * Project and environment selects appear only when the loaded window has at
 * least one tagged event. Nothing in this build writes those tags yet, so an
 * always-visible empty select would be a control that can only match nothing.
 */
export function ActivityHeader({
  range,
  onRange,
  search,
  onSearch,
  searchRef,
  live,
  onLive,
  onRefresh,
  onExport,
  projectOptions,
  environmentOptions,
  projectNames,
  selectedProjects,
  selectedEnvironments,
  onFacet,
  exporting,
}: {
  range: ActivityRange;
  onRange: (range: ActivityRange) => void;
  search: string;
  onSearch: (value: string) => void;
  searchRef: RefObject<HTMLInputElement>;
  live: boolean;
  onLive: (live: boolean) => void;
  onRefresh: () => void;
  onExport: (format: 'csv' | 'json') => void;
  projectOptions: ActivityFacetOption[];
  environmentOptions: ActivityFacetOption[];
  projectNames: Record<string, string>;
  selectedProjects: string[];
  selectedEnvironments: string[];
  onFacet: (facet: 'projects' | 'environments', values: string[]) => void;
  exporting: boolean;
}) {
  return (
    <>
      <PageHeader
        title="Activity"
        subtitle="Logging and observability across every tool, model and agent"
        actions={
          <>
            <Select
              value={range}
              onChange={(event) => onRange(event.target.value as ActivityRange)}
              aria-label="Time range"
              className="w-[150px]"
            >
              {ACTIVITY_RANGES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <Button
              className="font-semibold"
              variant="outline"
              size="sm"
              onClick={onRefresh}
              title="Refresh the window"
            >
              <RotateCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </Button>
            <Button
              className="font-semibold"
              variant="outline"
              size="sm"
              onClick={() => onExport('csv')}
              disabled={exporting}
            >
              Export CSV
            </Button>
            <Button
              className="font-semibold"
              variant="outline"
              size="sm"
              onClick={() => onExport('json')}
              disabled={exporting}
            >
              Export JSON
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[260px] flex-1 md:max-w-[520px]">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]"
            aria-hidden="true"
          />
          <Input
            ref={searchRef}
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder="Search: type:image status:error model:gemma >5s"
            aria-label="Search activity"
            className="pl-8 pr-9"
          />
          <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-[var(--border-c)] px-1 font-mono text-[10px] text-[var(--text-3)]">
            /
          </kbd>
        </div>

        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-1)]">
          <Switch checked={live} onChange={onLive} label="Live tail" />
          Live tail
          <span className="font-normal text-[var(--text-3)]">polls every 10 s</span>
        </div>

        {projectOptions.length > 0 && (
          <Select
            value={selectedProjects[0] ?? ''}
            onChange={(event) => onFacet('projects', event.target.value ? [event.target.value] : [])}
            aria-label="Project"
            className="w-[170px]"
          >
            <option value="">All projects</option>
            {projectOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {projectNames[option.value] ?? option.value}
              </option>
            ))}
          </Select>
        )}

        {environmentOptions.length > 0 && (
          <Select
            value={selectedEnvironments[0] ?? ''}
            onChange={(event) => onFacet('environments', event.target.value ? [event.target.value] : [])}
            aria-label="Environment"
            className="w-[170px]"
          >
            <option value="">All environments</option>
            {environmentOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        )}
      </div>
    </>
  );
}

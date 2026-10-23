import { SubTab } from '@/components/ui/field';
import type { ServersTab } from '../types';

/**
 * The tab strip, with real per-tab counts.
 *
 * `SubTab`, not the mock's pill `.seg` — the repo standard the Models, Video, Audio, Code
 * and Integrations headers already use. The counts are live: Runtimes is every service,
 * Dependencies is the modalities that have lost their provider, and Activity is how many
 * transitions were recorded.
 */
export function ServerTabs({
  tab,
  onTab,
  serverCount,
  brokenCount,
  eventCount,
}: {
  tab: ServersTab;
  onTab: (tab: ServersTab) => void;
  serverCount: number;
  brokenCount: number;
  eventCount: number;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-1 border-b border-[var(--border-c)]">
      <SubTab active={tab === 'runtimes'} onClick={() => onTab('runtimes')}>
        Runtimes <span className="text-[var(--text-3)]">{serverCount}</span>
      </SubTab>
      <SubTab active={tab === 'dependencies'} onClick={() => onTab('dependencies')}>
        Dependencies
        {brokenCount > 0 && <span className="text-[var(--red)]">{brokenCount}</span>}
      </SubTab>
      <SubTab active={tab === 'activity'} onClick={() => onTab('activity')}>
        Activity <span className="text-[var(--text-3)]">{eventCount}</span>
      </SubTab>
    </div>
  );
}

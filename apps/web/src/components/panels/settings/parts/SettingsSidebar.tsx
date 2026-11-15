import { Info, KeyRound, Palette, Server, HardDrive, Smartphone, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useSettingsStore } from '@/stores/settingsStore';
import { SETTINGS_CATEGORIES } from '../settingsCatalog';
import type { SettingsCategoryId } from '../types';

/**
 * The section nav.
 *
 * Each entry carries a **real** badge — the current theme, the runtime count, whether the
 * models directory has moved, how many cloud keys are stored — rather than the mock's
 * hardware literals. A badge that is not known yet is absent rather than shown as a zero,
 * which is the same rule the figures follow.
 *
 * Plain buttons with `aria-current`, matching `SubTab`: this app's panel nav is buttons, not
 * a roving-tabindex `tablist`, and introducing one here would be the only place in the repo
 * that works differently.
 */
const ICONS: Record<SettingsCategoryId, LucideIcon> = {
  appearance: Palette,
  runtimes: Server,
  storage: HardDrive,
  cloud: KeyRound,
  mobile: Smartphone,
  about: Info,
};

export function SettingsSidebar({ badges }: { badges: Record<SettingsCategoryId, string | undefined> }) {
  const category = useSettingsStore((state) => state.category);
  const setCategory = useSettingsStore((state) => state.setCategory);

  return (
    <nav aria-label="Settings sections" className="flex flex-col gap-1 lg:sticky lg:top-5">
      {SETTINGS_CATEGORIES.map((entry) => {
        const Icon = ICONS[entry.id];
        const active = category === entry.id;
        const badge = badges[entry.id];

        return (
          <button
            key={entry.id}
            type="button"
            aria-current={active ? 'true' : undefined}
            onClick={() => setCategory(entry.id)}
            className={cn(
              'flex cursor-pointer items-center gap-2.5 rounded-[10px] px-3.5 py-2.5 text-left text-[13.5px] font-medium transition-colors',
              active
                ? 'bg-[rgba(124,92,255,0.12)] font-semibold text-[var(--accent)]'
                : 'text-[var(--text-2)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]',
            )}
          >
            <Icon size={16} aria-hidden="true" className="flex-none" />
            <span className="min-w-0 flex-1 truncate">{entry.label}</span>
            {badge && (
              <span
                className={cn(
                  'flex-none rounded-full px-1.5 py-px text-[11px] font-semibold',
                  active ? 'bg-[var(--accent)] text-white' : 'bg-[var(--bg-3)] text-[var(--text-2)]',
                )}
              >
                {badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

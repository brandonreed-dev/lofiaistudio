import { cn } from '@/lib/utils';
import { THEME_OPTIONS } from '../../settingsCatalog';
import { SettingsRow } from '../SettingsRow';
import { SettingsSectionCard } from '../SettingsSectionCard';
import type { SettingsSectionProps } from '../../types';

/**
 * Appearance: the theme.
 *
 * The choice is applied to the shell **immediately** — pressing Dark should look like Dark —
 * while the stored value only changes when the page is saved, which is what the unsaved bar
 * is reporting. The shell owns theming (`Layout`), so there is no theme button in the header;
 * this row is the one control for it.
 */
export function AppearanceSection({ draft, patch, visibleRows }: SettingsSectionProps) {
  return (
    <SettingsSectionCard id="appearance" title="Appearance" badge={draft.theme}>
      <SettingsRow
        id="theme"
        label="Theme"
        description="Light, dark, or follow this machine. Applied immediately, saved with the rest."
        visible={visibleRows.has('theme')}
      >
        <div className="inline-flex rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5">
          {THEME_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={draft.theme === option.value}
              title={option.hint}
              onClick={() => patch({ theme: option.value })}
              className={cn(
                'cursor-pointer rounded border-0 px-3 py-[5px] text-[12.5px] font-medium capitalize transition-colors',
                draft.theme === option.value
                  ? 'bg-[var(--bg-4)] text-[var(--text-0)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text-0)]',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </SettingsRow>

      {draft.theme === 'system' && (
        <SettingsRow
          id="custom-theme"
          label="System accent"
          description="Used only while the theme follows this machine. The surface stays readable; only the accent changes."
          visible={visibleRows.has('custom-theme')}
        >
          <div className="flex items-center gap-2">
            <input
              type="color"
              aria-label="System accent colour"
              value={draft.customTheme?.accent ?? '#7c5cff'}
              onChange={(event) => patch({ customTheme: { accent: event.target.value } })}
              className="h-8 w-12 cursor-pointer rounded border border-[var(--border-c)] bg-transparent p-0.5"
            />
            <code className="text-[11.5px] text-[var(--text-2)]">{draft.customTheme?.accent ?? 'default'}</code>
            {draft.customTheme && (
              <button
                type="button"
                onClick={() => patch({ customTheme: null })}
                className="cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2 py-1 text-[11.5px] font-semibold text-[var(--text-1)] hover:bg-[var(--bg-3)]"
              >
                Reset
              </button>
            )}
          </div>
        </SettingsRow>
      )}
    </SettingsSectionCard>
  );
}

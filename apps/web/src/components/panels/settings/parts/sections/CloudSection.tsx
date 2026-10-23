import { CloudProvidersSection as CloudProviderRows } from '@/components/panels/integrations/parts/CloudProvidersSection';
import { CLOUD_ROW } from '../../settingsCatalog';
import { SettingsRow } from '../SettingsRow';
import { SettingsSectionCard } from '../SettingsSectionCard';
import type { SettingsSectionProps } from '../../types';

/**
 * Cloud providers.
 *
 * The grid is the Integrations panel's own component, unchanged: the directory over six
 * sources lives there, and Settings embeds only the cloud rows so this page keeps its key
 * management without nesting a whole panel inside another panel's card. **Configure** still
 * routes to `openDrawer('integration', rowId, 'credentials')`, so there is one editor, not two.
 */
export function CloudSection({
  visibleRows,
  badge,
}: Pick<SettingsSectionProps, 'visibleRows'> & {
  badge?: string | undefined;
}) {
  return (
    <SettingsSectionCard id="cloud" title="Cloud providers" badge={badge} badgeTone="muted">
      <SettingsRow
        id={CLOUD_ROW.id}
        label={CLOUD_ROW.label}
        description={CLOUD_ROW.description}
        visible={visibleRows.has(CLOUD_ROW.id)}
      >
        <span className="text-xs text-[var(--text-3)]">Configured in Integrations</span>
      </SettingsRow>

      <div className="pt-4">
        <CloudProviderRows />
      </div>
    </SettingsSectionCard>
  );
}

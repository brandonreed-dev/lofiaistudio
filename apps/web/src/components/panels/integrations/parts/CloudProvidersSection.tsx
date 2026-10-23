import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useIntegrationActions } from '../hooks/useIntegrationActions';
import { useIntegrationSources } from '../hooks/useIntegrationSources';
import { IntegrationGrid } from './IntegrationGrid';
import type { IntegrationActionId, IntegrationRow } from '../types';

/**
 * The cloud-provider rows, for the Settings page.
 *
 * Settings embeds *this* rather than the whole panel: the panel is a directory over
 * six sources with its own header, figures and filters, and dropping all of that
 * inside another panel's card was the oddity the redesign removed. Configure still
 * goes through `openDrawer('integration', rowId)`, so Settings and the Integrations
 * page open the same editor — there is one mechanism, not two.
 */
export function CloudProvidersSection() {
  const openDrawer = useOrchestrationStore((state) => state.openDrawer);
  const actions = useIntegrationActions();
  const { directory, loading } = useIntegrationSources(actions.validations);
  const cloudRows = directory.rows.filter((row) => row.kind === 'cloud');

  const handleAction = (row: IntegrationRow, action: IntegrationActionId) => {
    if (action === 'configure') {
      openDrawer('integration', row.id, 'credentials');
      return;
    }
    if (action === 'validate') void actions.validate(row);
  };

  if (loading && cloudRows.length === 0) {
    return <p className="text-[13px] text-[var(--text-2)]">Loading providers…</p>;
  }

  return <IntegrationGrid rows={cloudRows} results={actions.results} busyId={actions.busyId} onAction={handleAction} />;
}

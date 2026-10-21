import { downloadBlob } from './downloadFile';

/**
 * Download the Dashboard's chart series as a CSV.
 *
 * The CSV itself is built by `buildDashboardCsv` in the panel's pure helpers
 * (and tested there); this only owns the file/blob concern, so the panel does
 * not hand-roll an anchor element.
 */
export function exportDashboardCsv(csv: string, metric: string, range: string): void {
  const stamp = new Date().toISOString().slice(0, 10);
  downloadBlob(csv, 'text/csv', `dashboard-${metric}-${range}-${stamp}.csv`);
}

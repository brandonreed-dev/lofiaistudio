import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportDashboardCsv } from './dashboardExport';
import * as downloadFile from './downloadFile';

/**
 * The Dashboard's CSV export.
 *
 * The CSV body is `buildDashboardCsv`'s job (tested beside the panel's helpers); this only owns the
 * file, so what is pinned is the name — the metric, the range and the date, which is what makes two
 * exports in one session distinguishable in a downloads folder.
 */
describe('exportDashboardCsv', () => {
  afterEach(() => vi.restoreAllMocks());

  it('names the file after the metric, the range and today', () => {
    const downloadBlob = vi.spyOn(downloadFile, 'downloadBlob').mockImplementation(() => {});

    exportDashboardCsv('a,b\n1,2', 'messages', '30d');

    const [content, mime, filename] = downloadBlob.mock.calls[0]!;
    expect(content).toBe('a,b\n1,2');
    expect(mime).toBe('text/csv');
    expect(filename).toMatch(/^dashboard-messages-30d-\d{4}-\d{2}-\d{2}\.csv$/);
  });
});

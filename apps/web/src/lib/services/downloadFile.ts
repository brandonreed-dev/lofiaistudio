/**
 * One browser file-download helper.
 *
 * The Activity export had the only copy of this; the Dashboard's CSV export
 * needs the same behaviour (Blob → object URL → anchor → revoke), so it moved
 * here rather than becoming a second copy.
 */
export function downloadBlob(content: string, mimeType: string, filename: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

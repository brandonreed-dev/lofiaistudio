import { useEffect, useState } from 'react';
import type { LicenseFacts } from '@lofiaistudio/shared';
import { Check, Copy, Download, ExternalLink, X } from 'lucide-react';
import { saveBlob } from '@/lib/services/downloadFile';
import { LICENSE_DOWNLOAD_FILENAME, REPOSITORY_URL } from '../../licenseCatalog';
import { hasLicenseText, licenseTextBlob, normalizeLicenseText } from '../../licenseHelpers';

/**
 * The licence text, as the server read it.
 *
 * Escape is handled **here** rather than by a panel hotkey hook, because this overlay is the one
 * the user is looking at (the rule that each component owns Escape for what it renders — the
 * `SettingsDiagnosticsDialog` precedent).
 *
 * When the file could not be read the dialog does not show a disabled Copy: it says what
 * happened and points at the repository, because a dead end is worse than an explanation.
 *
 * Download builds its own `text/plain` blob rather than reusing `ui/dialog.tsx`'s
 * `triggerDownload`, which `JSON.stringify`s its content — right for an export, wrong for a
 * licence, where it would wrap the text in quotes and escape every newline.
 */
export function LicenseTextDialog({ facts, onClose }: { facts: LicenseFacts; onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  const text = hasLicenseText(facts) && facts.licenseText ? normalizeLicenseText(facts.licenseText) : null;

  const copy = () => {
    if (!text) return;
    void navigator.clipboard?.writeText(text).then(
      () => setCopied(true),
      () => undefined,
    );
  };

  const download = () => {
    if (!text) return;
    void saveBlob(LICENSE_DOWNLOAD_FILENAME, licenseTextBlob(text)).catch((error) => {
      console.error('Failed to download the licence text:', error);
    });
  };

  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-black/60 p-5">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="license-text-title"
        className="flex max-h-[88vh] w-[min(720px,94vw)] flex-col overflow-hidden rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[0_30px_80px_rgba(0,0,0,0.45)]"
      >
        <div className="flex items-center gap-3 border-b border-[var(--border-c)] px-5 py-4">
          <h2 id="license-text-title" className="flex-1 text-base font-bold">
            {facts.spdx} licence
          </h2>
          <button
            type="button"
            aria-label="Close the licence text"
            className="cursor-pointer rounded-md border-0 bg-transparent p-1.5 text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)]"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {text ? (
            <pre className="m-0 overflow-x-auto rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] px-3.5 py-3 text-[12px] leading-[1.6] whitespace-pre-wrap text-[var(--text-1)]">
              {text}
            </pre>
          ) : (
            <div className="rounded-[10px] border border-dashed border-[var(--border-c)] bg-[var(--bg-2)] px-3.5 py-3 text-[13px] leading-[1.6] text-[var(--text-2)]">
              The server could not read a <code>LICENSE</code> file from this install, so there is no text to show. The
              licence is still {facts.spdx} — the file in the repository is the authoritative copy.
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-[var(--border-c)] px-5 py-3.5">
          <p className="flex-1 text-xs text-[var(--text-3)]">
            {facts.copyrightHolder ? `Copyright ${facts.copyrightHolder}.` : 'The copyright line could not be read.'}
          </p>

          {text ? (
            <>
              <button
                type="button"
                onClick={copy}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)]"
              >
                {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={download}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff]"
              >
                <Download size={14} aria-hidden="true" />
                Download {LICENSE_DOWNLOAD_FILENAME}
              </button>
            </>
          ) : (
            <a
              href={REPOSITORY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white no-underline transition-colors hover:bg-[#8c6cff]"
            >
              <ExternalLink size={14} aria-hidden="true" />
              Read it on GitHub
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

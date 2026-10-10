import { PageHeader } from '@/components/ui/feedback';

export function LicensePanel() {
  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <PageHeader title="License" subtitle="License information and community support" />
      <div className="grid grid-cols-2 gap-5">
        {/* ─── COMMUNITY ─────────────────────────────── */}
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="mr-2"
              >
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              Community
            </div>
            <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]">
              Free
            </span>
          </div>
          <div className="p-4">
            <p className="mb-4 text-sm leading-[1.6] text-[var(--text-1)]">
              LoFi AI Studio is licensed under the <strong>MIT</strong> License.
            </p>
            <p className="mb-4 text-sm leading-[1.6] text-[var(--text-1)]">
              The full license text is available in the project's{' '}
              <code className="rounded bg-[var(--bg-3)] px-1.5 py-0.5 text-[13px]">LICENSE</code> file at the root of
              the repository.
            </p>

            <div className="mt-4 border-t border-[var(--border-c)] pt-4">
              <div className="mb-3 text-sm font-semibold">Support the project</div>
              <p className="mb-3 text-[13px] text-[var(--text-2)]">
                If you find LoFi AI Studio valuable, consider donating to support ongoing development:
              </p>
              <div className="flex flex-wrap gap-2.5">
                <a
                  href="https://www.patreon.com/cw/BrandonReed_Dev"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] no-underline"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" className="mr-1.5">
                    <path d="M14.82 2.41c3.96 0 7.18 3.24 7.18 7.21 0 3.96-3.22 7.18-7.18 7.18-3.97 0-7.21-3.22-7.21-7.18 0-3.97 3.24-7.21 7.21-7.21M2 21.6h3.5V2.41H2V21.6Z" />
                  </svg>
                  Patreon
                </a>
                <a
                  href="https://buymeacoffee.com/brandonreeg"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors no-underline"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" className="mr-1.5">
                    <path d="M2 21.5h20l-1.5-12H3.5L2 21.5ZM5.5 7.5h13l-.5-4h-12l-.5 4Z" />
                    <path d="M8 7.5V5c0-1.1.9-2 2-2h4a2 2 0 0 1 2 2v2.5" />
                  </svg>
                  Buy Me a Coffee
                </a>
                <a
                  href="https://www.paypal.me/brandonreeddev"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] no-underline"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="#003087">
                    <path d="M5.9,16C8.06,14.34 9.68,12.33 9.68,10C9.68,7.68 8.06,5.68 5.9,4H6V16M5.9,13l-2.89,1L4.84,10L2.93,9"></path>
                    <path d="M12 17c-.45 0 .9-1 1.35-1s0 0 0 0h6v-4H11C9 12 5 18 5 18v8l8-7z"></path>
                    <path d="M17,6c-.45,0 .9-1 1.35-1s0 0 0 0h6V2H17C16.55,2 17,6 17,6Z"></path>
                  </svg>
                  Paypal
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* ─── ENTERPRISE ───────────────────────────── */}
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="mr-2"
              >
                <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
                <line x1="8" y1="21" x2="16" y2="21" />
                <line x1="12" y1="17" x2="12" y2="21" />
              </svg>
              Enterprise
            </div>
            <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)]">
              Commercial
            </span>
          </div>
          <div className="p-4">
            <div className="mt-4 pt-4">
              <div className="mb-3 text-sm font-semibold">Contact for Business Purposes</div>
              <a
                href="mailto:brandonreed.dev@gmail.com"
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] inline-flex items-center no-underline"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="mr-1.5"
                >
                  <rect x="2" y="4" width="20" height="16" rx="2" />
                  <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                </svg>
                brandonreed.dev@gmail.com
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

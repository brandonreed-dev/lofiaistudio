import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { LicenseFacts } from '@lofiaistudio/shared';
import { apiFail, apiOk, http, installMsw, server } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { axeViolations, describeViolations } from '@/test/axe';
import { LicensePanel } from './LicensePanel';

/**
 * The License panel.
 *
 * The wire is MSW's, so the read is the real contract — and what is pinned beyond the rendering
 * is mostly what the panel **refuses** to show: no price, no licence-key field, no activation
 * button, and a `'—'` where the server reported nothing. Those are the parts a redesign can
 * quietly get wrong by copying a mock.
 *
 * Both axe scans run against `document.body` rather than the render container, because the
 * licence dialog is an overlay (`test/axe.ts` documents that a container-scoped scan can pass
 * silently) and because the Servers pass found a heading-order failure that only the second,
 * dialog-open scan could see.
 */

const FACTS: LicenseFacts = {
  spdx: 'MIT',
  name: 'lofiaistudio',
  version: '0.1.0',
  copyrightHolder: 'Brandon Reed & LoFi AI Studio Contributors',
  repositoryUrl: 'https://github.com/brandonreed-dev/lofiaistudio',
  homepageUrl: 'https://lofiaistudio.com',
  licensePath: 'C:/repo/LICENSE',
  licenseText: 'MIT License\n\nPermission is hereby granted, free of charge…\n',
};

installMsw(http.get('/api/license', () => apiOk(FACTS)));

/** `scrollIntoView` is not implemented by jsdom (the repo stubs it the same way in the assistant dock). */
Element.prototype.scrollIntoView = () => {};

const writeText = vi.fn(() => Promise.resolve());
Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

let createObjectURL: ReturnType<typeof vi.fn>;
let anchorClick: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  writeText.mockClear();
  createObjectURL = vi.fn(() => 'blob:mock');
  URL.createObjectURL = createObjectURL as unknown as typeof URL.createObjectURL;
  anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(
    <Wrapper>
      <LicensePanel />
    </Wrapper>,
  );
}

/** The panel has rendered the server's facts once the manifest version is on screen. */
async function ready() {
  await waitFor(() => {
    expect(screen.getByText('0.1.0')).toBeDefined();
  });
}

/** The text of one KPI card. */
function kpi(id: string): string {
  return document.querySelector(`[data-kpi="${id}"]`)?.textContent ?? '';
}

describe('LicensePanel', () => {
  it('renders the four figures the server reported', async () => {
    renderPanel();
    await ready();

    expect(kpi('licence')).toContain('MIT');
    expect(kpi('edition')).toContain('Community');
    expect(kpi('build')).toContain('0.1.0');
    expect(kpi('outbound')).toContain('None');
    // Each figure says what it is made of — the Settings KPI rule.
    expect(kpi('outbound')).toContain('No telemetry');
  });

  it('shows the holder and the file the server actually read', async () => {
    renderPanel();
    await ready();

    expect(screen.getByText('Brandon Reed & LoFi AI Studio Contributors')).toBeDefined();
    expect(screen.getByText('C:/repo/LICENSE')).toBeDefined();
    // MIT has no expiry, and the panel says so rather than showing a made-up issue date.
    expect(screen.getByText('Perpetual')).toBeDefined();
  });

  it('says what it does not offer, in the panel rather than only in the docs', async () => {
    renderPanel();
    await ready();

    expect(screen.getByText(/no licence key, activation step or expiry/i)).toBeDefined();

    // No licence-key field, no activation or upgrade control, and no price anywhere.
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /activate|upgrade|switch plan/i })).toBeNull();
    expect(document.body.textContent).not.toMatch(/\$\d/);
  });

  it('links to the real support pages, and to the real repository', async () => {
    renderPanel();
    await ready();

    const patreon = screen.getByRole('link', { name: 'Patreon' });
    expect(patreon.getAttribute('href')).toBe('https://www.patreon.com/cw/BrandonReed_Dev');
    expect(patreon.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByRole('link', { name: 'Buy me a coffee' }).getAttribute('href')).toBe(
      'https://buymeacoffee.com/brandonreeg',
    );
    expect(screen.getByRole('link', { name: 'PayPal' }).getAttribute('href')).toBe(
      'https://www.paypal.me/brandonreeddev',
    );
    expect(screen.getByRole('link', { name: /View on GitHub/ }).getAttribute('href')).toContain('github.com');
  });

  it('offers the commercial address as a mailto', async () => {
    renderPanel();
    await ready();

    const links = screen.getAllByRole('link', { name: /brandonreed\.dev@gmail\.com/ });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link.getAttribute('href')).toBe('mailto:brandonreed.dev@gmail.com');
  });

  it('moves the reader to the support buttons the header promised', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /Support the project/ }));

    expect(document.activeElement?.id).toBe('license-support');
  });

  it('shows the licence text the server read, and closes on Escape', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /View MIT licence/ }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Permission is hereby granted');
    expect(dialog.textContent).toContain('Copyright Brandon Reed');

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('copies the licence as the file has it', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /View MIT licence/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Copy' }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(FACTS.licenseText);
    });
    // The button reports what happened rather than leaving the reader guessing.
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeDefined();
  });

  it('downloads plain text, not the JSON envelope a generic export would produce', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /View MIT licence/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Download LICENSE/ }));

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]?.[0] as Blob;
    expect(blob.type).toBe('text/plain;charset=utf-8');
    expect(anchorClick).toHaveBeenCalled();
  });

  it('says what happened when the server cannot read the files', async () => {
    server.use(http.get('/api/license', () => apiFail('no manifest', 500)));
    renderPanel();

    // The facts that are true of the project survive; the rest reads as unknown.
    expect(await screen.findByText(/could not report this build/i)).toBeDefined();
    await waitFor(() => {
      expect(kpi('build')).toContain('—');
    });
    expect(kpi('licence')).toContain('MIT');
    expect(screen.getByText(/could not read a LICENSE file/i)).toBeDefined();

    // …and the dialog is a route out rather than a dead end.
    fireEvent.click(screen.getByRole('button', { name: /View MIT licence/ }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('could not read');
    expect(screen.getByRole('link', { name: /Read it on GitHub/ })).toBeDefined();
  });

  it('has no accessibility violations', async () => {
    renderPanel();
    await ready();

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });

  it('has no accessibility violations with the licence dialog open', async () => {
    renderPanel();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: /View MIT licence/ }));
    await screen.findByRole('dialog');

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});

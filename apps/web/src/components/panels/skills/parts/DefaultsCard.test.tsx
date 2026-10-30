import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DefaultsCard } from './DefaultsCard';
import type { SeedStatus } from '@/lib/queries/seed';

const STATUS = (overrides: Partial<SeedStatus> = {}): SeedStatus => ({
  enabled: true,
  dir: '/repo/defaults',
  report: {
    at: '2026-10-01T09:00:00.000Z',
    dir: '/repo/defaults',
    changed: true,
    issues: [],
    results: [
      { kind: 'skill', id: 'seed.text.summarize', outcome: 'imported' },
      { kind: 'skill', id: 'seed.text.rewrite', outcome: 'kept-local-edits' },
      { kind: 'workflow', id: 'seed.workflow.ask', outcome: 'unchanged' },
    ],
  },
  ...overrides,
});

describe('DefaultsCard', () => {
  it('renders nothing when bundling is off', () => {
    // The ordinary case for a packaged install: a card announcing "no defaults" on every launch is
    // noise, so the whole surface stays out of the panel.
    const { container } = render(<DefaultsCard status={{ enabled: false, dir: null, report: null }} />);

    expect(container.firstChild).toBeNull();
  });

  it('renders nothing before the first pass has run', () => {
    const { container } = render(<DefaultsCard status={{ enabled: true, dir: '/repo/defaults', report: null }} />);

    expect(container.firstChild).toBeNull();
  });

  it('counts what the bundle did, in the order that matters', () => {
    render(<DefaultsCard status={STATUS()} />);

    expect(screen.getByText('Defaults from the Studio')).toBeTruthy();
    expect(screen.getByText('1 imported')).toBeTruthy();
    expect(screen.getByText('1 kept your edits')).toBeTruthy();
    expect(screen.getByText('1 in step')).toBeTruthy();
    // The path is shown so a reader can find the content, and truncated in the element's title.
    expect(screen.getByTitle('/repo/defaults')).toBeTruthy();
  });

  it('lists what changed and what the bundle stopped managing', () => {
    render(<DefaultsCard status={STATUS()} />);

    // "unchanged" is not worth listing; the two that a user would ask about are.
    expect(screen.getByText(/seed\.text\.summarize/)).toBeTruthy();
    expect(screen.getByText(/seed\.text\.rewrite/)).toBeTruthy();
    expect(screen.queryByText(/seed\.workflow\.ask/)).toBeNull();
  });

  it('surfaces a broken default file, which is otherwise invisible', () => {
    // A bundle issue means a shipped file was skipped: the app looks fine and the Activity row scrolls
    // away, so this is the only place a reader would notice.
    render(
      <DefaultsCard
        status={STATUS({
          report: {
            ...STATUS().report!,
            issues: [{ file: 'skills/seed.broken.json', message: 'is not valid JSON' }],
          },
        })}
      />,
    );

    expect(screen.getByText('skills/seed.broken.json: is not valid JSON')).toBeTruthy();
  });

  it('says so when there was nothing to apply', () => {
    render(
      <DefaultsCard
        status={STATUS({
          report: { at: '2026-10-01T09:00:00.000Z', dir: null, changed: false, issues: [], results: [] },
        })}
      />,
    );

    expect(screen.getByText('Nothing to apply.')).toBeTruthy();
  });
});

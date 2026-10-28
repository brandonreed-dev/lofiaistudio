import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { Webhook, Workflow } from '@lofiaistudio/shared';
import { apiFail, apiOk, http, installMsw, server } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { axeViolations, describeViolations } from '@/test/axe';
import { TriggersView } from './TriggersView';

installMemoryStorage();

/**
 * The Triggers view owns two reads, one poll, and three writes.
 *
 * The behaviours pinned here are the ones a user would notice if they broke: a failed read
 * must not look like an empty list, a refused write must not look like it worked, and the
 * empty state must point at the panel that actually creates a schedule (Jobs — the schedules
 * moved out of Tasks in migration 0001).
 */

const WORKFLOWS: Workflow[] = [
  {
    id: 'wf-1',
    name: 'Runtime Health Check',
    description: '',
    project: 'General',
    category: 'General',
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    nodes: [],
    edges: [],
  },
];

const WEBHOOKS: Webhook[] = [
  {
    id: 'wh-1',
    name: 'GitHub push',
    workflowId: 'wf-1',
    token: 'tok_abc',
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

const TASKS = [
  {
    id: 'ts-1',
    name: 'Nightly digest',
    workflowId: 'wf-1',
    cron: '0 3 * * *',
    enabled: true,
    nextRunAt: '2026-02-01T03:00:00.000Z',
    lastStatus: 'completed',
  },
  { id: 'ts-2', name: 'Paused sweep', cron: '*/30 * * * *', enabled: false },
];

const listWebhooks = () => http.get('/api/webhooks', () => apiOk(WEBHOOKS));
const listTasks = () => http.get('/api/taskSchedules', () => apiOk(TASKS));

installMsw(
  listWebhooks(),
  listTasks(),
  http.get('/api/workflows', () => apiOk(WORKFLOWS)),
  http.post('/api/webhooks', async ({ request }) => apiOk({ id: 'wh-new', ...(await request.json()) })),
  http.put('/api/webhooks/:id', async ({ request }) => apiOk({ ...(await request.json()) })),
  http.delete('/api/webhooks/:id', () => apiOk({ deleted: true })),
);

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<TriggersView />, { wrapper: Wrapper });
}

const lastToast = () => useOrchestrationStore.getState().toasts.at(-1)?.message;

beforeEach(() => {
  localStorage.clear();
  useOrchestrationStore.setState({ toasts: [] });
});

describe('TriggersView — reading', () => {
  it('lists webhooks and schedule triggers with their real state', async () => {
    renderView();

    expect(await screen.findByText('GitHub push')).toBeTruthy();
    // The user's own vocabulary: a live webhook is "active", and so is an enabled schedule.
    expect(screen.getAllByText('active')).toHaveLength(2);
    expect(screen.getByText('Nightly digest')).toBeTruthy();
    expect(screen.getByText('0 3 * * *')).toBeTruthy();
    expect(screen.getByText('paused')).toBeTruthy();
    // Two schedules, one enabled.
    expect(screen.getByText('1 active · auto-refreshing')).toBeTruthy();
  });

  it('reports a failed read instead of claiming there is nothing configured', async () => {
    server.use(http.get('/api/webhooks', () => apiFail('webhook store is down')));

    renderView();

    expect(await screen.findByText('Could not load triggers')).toBeTruthy();
    expect(screen.getByText('webhook store is down')).toBeTruthy();
    // The empty state must not be reachable while the read has failed.
    expect(screen.queryByText(/No webhooks configured/)).toBeNull();

    // Retry re-reads, and succeeding now shows the rows.
    server.use(listWebhooks());
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('GitHub push')).toBeTruthy();
    expect(screen.queryByText('Could not load triggers')).toBeNull();
  });

  it('points an empty schedule list at the Jobs panel', async () => {
    server.use(http.get('/api/taskSchedules', () => apiOk([])));

    renderView();

    expect(await screen.findByText(/No schedule triggers configured/)).toBeTruthy();
    expect(screen.getByText(/Create one in the Jobs panel/)).toBeTruthy();
  });

  it('has no accessibility violations', async () => {
    renderView();
    await screen.findByText('GitHub push');

    const violations = await axeViolations(document.body);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});

describe('TriggersView — writing', () => {
  it('creates a webhook with the token the server needs', async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.post('/api/webhooks', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return apiOk({ id: 'wh-new', ...body });
      }),
    );

    renderView();
    await screen.findByText('GitHub push');

    fireEvent.click(screen.getByRole('button', { name: /Add webhook/ }));
    fireEvent.change(screen.getByLabelText('Webhook name'), { target: { value: 'Deploy hook' } });
    fireEvent.change(screen.getByLabelText('Workflow'), { target: { value: 'wf-1' } });
    fireEvent.click(screen.getByRole('button', { name: /Create webhook/ }));

    await waitFor(() => expect(lastToast()).toBe('Webhook "Deploy hook" created'));
    expect(body).toMatchObject({ name: 'Deploy hook', workflowId: 'wf-1', enabled: true });
    // A webhook without a token is unreachable, so the panel mints one rather than
    // leaving the server to invent an address nobody can call.
    expect(typeof body!.token).toBe('string');
    expect((body!.token as string).length).toBe(32);
  });

  it('sends the flipped flag when a webhook is toggled', async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.put('/api/webhooks/:id', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return apiOk(body);
      }),
    );

    renderView();
    await screen.findByText('GitHub push');

    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));

    await waitFor(() => expect(body).toMatchObject({ id: 'wh-1', enabled: false }));
    // The row follows the write, and the button now offers the other direction.
    expect(await screen.findByRole('button', { name: 'Enable' })).toBeTruthy();
  });

  it('keeps the row and says so when the toggle is refused', async () => {
    server.use(http.put('/api/webhooks/:id', () => apiFail('nope', 403)));

    renderView();
    await screen.findByText('GitHub push');

    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));

    await waitFor(() => expect(lastToast()).toBe('Could not disable "GitHub push"'));
    // A refused write must not move the switch: the server still thinks it is enabled.
    expect(screen.getByRole('button', { name: 'Disable' })).toBeTruthy();
  });

  it('keeps the row and says so when a delete is refused', async () => {
    server.use(http.delete('/api/webhooks/:id', () => apiFail('nope', 403)));

    renderView();
    await screen.findByText('GitHub push');

    fireEvent.click(screen.getByTitle('Delete'));

    await waitFor(() => expect(lastToast()).toBe('Could not delete the webhook'));
    expect(screen.getByText('GitHub push')).toBeTruthy();
  });
});

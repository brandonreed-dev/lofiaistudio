import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AddChannelDialog } from './AddChannelDialog';

const { hooks, mutate } = vi.hoisted(() => ({
  hooks: { agents: [{ id: 'a1', name: 'JAYNE' }] },
  mutate: { test: vi.fn(), create: vi.fn() },
}));

vi.mock('@/lib/queries/channels', () => ({
  useCreateChannel: () => ({ mutate: mutate.create, isPending: false }),
  useTestDraftToken: () => ({ mutate: mutate.test, isPending: false }),
}));
vi.mock('@/lib/queries/collections', () => ({ useCollection: () => ({ data: hooks.agents }) }));

function renderDialog(overrides: Partial<Parameters<typeof AddChannelDialog>[0]> = {}) {
  const props = { initialPlatform: 'telegram' as const, onClose: vi.fn(), onConnected: vi.fn(), ...overrides };
  render(<AddChannelDialog {...props} />);
  return props;
}

/** Drive the dialog to a verified state. */
function verify(token = '123456789:AAHsecret') {
  mutate.test.mockImplementationOnce((_input: unknown, options: { onSuccess: (r: unknown) => void }) =>
    options.onSuccess({ success: true, identity: '@my_bot' }),
  );
  fireEvent.change(screen.getByLabelText('Bot token'), { target: { value: token } });
  fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
}

describe('AddChannelDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hooks.agents = [{ id: 'a1', name: 'JAYNE' }];
  });

  it('renders the fields the flow needs', () => {
    renderDialog();

    expect(screen.getByRole('heading', { name: 'Add channel' })).toBeTruthy();
    expect(screen.getByLabelText('Platform')).toBeTruthy();
    expect(screen.getByLabelText('Bot token')).toBeTruthy();
    expect(screen.getByLabelText('Channel name')).toBeTruthy();
    expect(screen.getByLabelText('Agent')).toBeTruthy();
    expect(screen.getByLabelText('Behavior')).toBeTruthy();
    expect(screen.getByLabelText('Behavior')).toHaveProperty('value', 'approval');
  });

  it('will not save until the token has been verified', () => {
    renderDialog();

    fireEvent.change(screen.getByLabelText('Channel name'), { target: { value: 'Brandon DM' } });

    expect(screen.getByRole('button', { name: 'Save channel' }).hasAttribute('disabled')).toBe(true);
    expect(mutate.create).not.toHaveBeenCalled();
  });

  it('verifies the token and then saves the channel', () => {
    const props = renderDialog();

    verify();
    expect(mutate.test).toHaveBeenCalledWith({ token: '123456789:AAHsecret', platform: 'telegram' }, expect.anything());
    expect(screen.getByText(/Connected as @my_bot/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Channel name'), { target: { value: 'Brandon DM' } });
    mutate.create.mockImplementationOnce((_input: unknown, options: { onSuccess: (c: unknown) => void }) =>
      options.onSuccess({ id: 'c1', name: 'Brandon DM' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save channel' }));

    expect(mutate.create).toHaveBeenCalledWith(
      {
        platform: 'telegram',
        name: 'Brandon DM',
        botToken: '123456789:AAHsecret',
        // Sent for every platform; the server ignores them where they mean nothing.
        appToken: '',
        homeserverUrl: '',
        agentIds: ['a1'],
        behavior: 'approval',
        enabled: true,
      },
      expect.anything(),
    );
    expect(props.onConnected).toHaveBeenCalledWith(expect.stringContaining('Brandon DM saved'));
  });

  it('shows the failure and its hint, and keeps Save disabled', () => {
    renderDialog();
    mutate.test.mockImplementationOnce((_input: unknown, options: { onSuccess: (r: unknown) => void }) =>
      options.onSuccess({
        success: false,
        code: 'invalid-token',
        error: 'Unauthorized',
        hint: 'Copy it again from @BotFather.',
      }),
    );

    fireEvent.change(screen.getByLabelText('Bot token'), { target: { value: 'bad' } });
    fireEvent.change(screen.getByLabelText('Channel name'), { target: { value: 'Nope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));

    expect(screen.getByText('Unauthorized')).toBeTruthy();
    expect(screen.getByText('Copy it again from @BotFather.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save channel' }).hasAttribute('disabled')).toBe(true);
  });

  it('drops the verification when the token is edited again', () => {
    renderDialog();
    verify();
    expect(screen.getByText(/Connected as/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Bot token'), { target: { value: '123456789:AAHsecret2' } });

    expect(screen.queryByText(/Connected as/)).toBeNull();
  });

  it('reports a save failure', () => {
    const props = renderDialog();
    verify();
    fireEvent.change(screen.getByLabelText('Channel name'), { target: { value: 'Brandon DM' } });
    mutate.create.mockImplementationOnce((_input: unknown, options: { onError: () => void }) => options.onError());
    fireEvent.click(screen.getByRole('button', { name: 'Save channel' }));

    expect(props.onConnected).toHaveBeenCalledWith('Could not save the channel.');
  });

  it('cancels without saving', () => {
    const props = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(mutate.create).not.toHaveBeenCalled();
  });

  it('explains itself when there are no agents to pick', () => {
    hooks.agents = [];
    renderDialog();

    expect(screen.queryByLabelText('Agent')).toBeNull();
    expect(screen.getByText(/default text model/)).toBeTruthy();
  });

  it('offers the platforms with a relay, and marks the webhook-only ones', () => {
    renderDialog();

    const platform = screen.getByLabelText('Platform') as HTMLSelectElement;
    expect(platform.value).toBe('telegram');

    const option = (value: string) => Array.from(platform.options).find((entry) => entry.value === value);
    // Telegram and Slack can connect from a loopback build …
    expect(option('slack')?.disabled).toBe(false);
    expect(option('slack')?.textContent).not.toContain('coming soon');
    // … WhatsApp and Teams need a public webhook, so they stay disabled and say so.
    expect(option('whatsapp')?.disabled).toBe(true);
    expect(option('whatsapp')?.textContent).toContain('coming soon');
  });

  it('asks Slack for both tokens, and says which is which', () => {
    renderDialog({ initialPlatform: 'slack' });

    expect(screen.getByLabelText('Bot token')).toBeTruthy();
    expect(screen.getByLabelText('App-level token')).toBeTruthy();
    // The two are not interchangeable, and the hints name where each one lives.
    expect(screen.getByText(/xoxb-/)).toBeTruthy();
    expect(screen.getByText(/connections:write/)).toBeTruthy();
  });
});

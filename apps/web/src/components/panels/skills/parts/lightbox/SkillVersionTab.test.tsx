import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Skill } from '@lofiaistudio/shared';
import { SkillVersionTab } from './SkillVersionTab';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * The Versions tab.
 *
 * Two rules carry it: publishing is a deliberate act (so the tab says when the buffer is dirty and the
 * snapshot would therefore miss the edits), and a restore writes the *whole* body back — the server
 * applies a merge-patch that can say "explicitly empty", which is why nothing here merges.
 */
const useSkillVersions = vi.hoisted(() => vi.fn());
const publish = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false }));
const restore = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false }));
vi.mock('@/lib/queries/skillVersions', () => ({
  useSkillVersions,
  usePublishSkillVersion: () => publish,
  useRestoreSkillVersion: () => restore,
}));

function skill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: 's1',
    name: 'Summarise',
    category: 'Text',
    description: '',
    cost: 'Free',
    enabled: true,
    ...overrides,
  } as Skill;
}

function version(id: string, skillId: string, versionNumber: number, note?: string) {
  return { id, skillId, versionNumber, note, createdAt: '2026-10-15T09:00:00.000Z' };
}

function setup(versions: unknown[] = [], props: { dirty?: boolean } = {}) {
  useSkillVersions.mockReturnValue({ data: versions });
  const pushToast = vi.fn();
  useOrchestrationStore.setState({ pushToast });
  render(<SkillVersionTab skill={skill()} dirty={props.dirty ?? false} />);
  return { pushToast };
}

beforeEach(() => {
  publish.mutateAsync.mockReset().mockResolvedValue({});
  publish.isPending = false;
  restore.mutateAsync.mockReset().mockResolvedValue({});
  restore.isPending = false;
});

describe('SkillVersionTab', () => {
  it('says nothing has been published yet', () => {
    setup([]);

    expect(screen.getByText(/No version has been published yet/)).toBeTruthy();
  });

  it('lists only this skill\u2019s versions, newest first, and marks the newest', () => {
    setup([version('v1', 's1', 1, 'first cut'), version('v2', 's1', 2), version('other', 's2', 9, 'someone else')]);

    expect(screen.getByText('v2')).toBeTruthy();
    expect(screen.getByText('v1')).toBeTruthy();
    expect(screen.queryByText('v9')).toBeNull();
    expect(screen.getByText('No note')).toBeTruthy();
    expect(screen.getByText('newest')).toBeTruthy();
  });

  it('stays quiet when the buffer is saved', () => {
    setup([], { dirty: false });

    expect(screen.queryByText(/You have unsaved edits/)).toBeNull();
  });

  it('shows the unsaved-edits warning when the editor is dirty', () => {
    setup([version('v1', 's1', 1)], { dirty: true });

    expect(screen.getByText(/You have unsaved edits/)).toBeTruthy();
  });

  it('publishes with the note, clears it, and names the version it created', async () => {
    const { pushToast } = setup([version('v1', 's1', 1)]);

    fireEvent.change(screen.getByLabelText('Version note'), { target: { value: 'tightened the prompt' } });
    fireEvent.click(screen.getByText('Publish version'));

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('Published v2 of Summarise'));
    expect(publish.mutateAsync).toHaveBeenCalledWith({ skillId: 's1', note: 'tightened the prompt' });
    expect((screen.getByLabelText('Version note') as HTMLInputElement).value).toBe('');
  });

  it('reports a failed publish instead of clearing the note', async () => {
    const { pushToast } = setup();
    publish.mutateAsync.mockRejectedValue(new Error('skill is unchanged'));

    fireEvent.change(screen.getByLabelText('Version note'), { target: { value: 'keep me' } });
    fireEvent.click(screen.getByText('Publish version'));

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('skill is unchanged'));
    // The note survives, so the failed publish can be retried without retyping it.
    expect((screen.getByLabelText('Version note') as HTMLInputElement).value).toBe('keep me');
  });

  it('restores a chosen version and says which one', async () => {
    const { pushToast } = setup([version('v1', 's1', 1), version('v2', 's1', 2)]);

    fireEvent.click(screen.getAllByText('Restore')[1]!);

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('Restored v1 of Summarise'));
    expect(restore.mutateAsync).toHaveBeenCalledWith({ skillId: 's1', versionId: 'v1' });
  });

  it('reports a failed restore', async () => {
    const { pushToast } = setup([version('v1', 's1', 1)]);
    restore.mutateAsync.mockRejectedValue(new Error('version is gone'));

    fireEvent.click(screen.getByText('Restore'));

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('version is gone'));
  });
});

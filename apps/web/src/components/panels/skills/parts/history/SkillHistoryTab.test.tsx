import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { SkillRun } from '@lofiaistudio/shared';
import { apiOk, http, installMsw } from '@/test/msw';
import { queryDefaults } from '@/lib/queryClient';
import { SkillHistoryTab } from './SkillHistoryTab';

const RUNS: SkillRun[] = Array.from({ length: 11 }, (_, index) => ({
  id: `run-${index}`,
  skillId: 'skill-1',
  skillName: `Skill ${index}`,
  trigger: index % 2 === 0 ? 'panel' : 'agent',
  status: index === 3 ? 'failed' : 'completed',
  startedAt: new Date(Date.now() - index * 60_000).toISOString(),
  durationMs: 120 + index,
  ...(index === 3 ? { error: 'Endpoint refused' } : {}),
}));

installMsw(http.get('/api/skillRuns', () => apiOk(RUNS)));

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient({ defaultOptions: queryDefaults })}>{children}</QueryClientProvider>
  );
}

describe('SkillHistoryTab', () => {
  it('lists the recorded runs with their trigger, status and duration', async () => {
    render(<SkillHistoryTab />, { wrapper });

    expect(await screen.findByText('Skill 0')).toBeTruthy();
    expect(screen.getAllByText('Panel').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Agent').length).toBeGreaterThan(0);
    expect(screen.getByText('Endpoint refused')).toBeTruthy();
    expect(screen.getAllByText('Completed').length).toBeGreaterThan(0);
  });

  it('pages ten at a time and searches the whole list', async () => {
    render(<SkillHistoryTab />, { wrapper });
    await screen.findByText('Skill 0');

    expect(screen.queryByText('Skill 10')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    await waitFor(() => expect(screen.getByText('Skill 10')).toBeTruthy());

    fireEvent.change(screen.getByLabelText('Search skill runs'), { target: { value: 'Skill 10' } });
    await waitFor(() => expect(screen.queryByText('Skill 0')).toBeNull());
    expect(screen.getByText('Skill 10')).toBeTruthy();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { VectorCollection } from '@lofiaistudio/shared';
import { ChatRagDialog } from './ChatRagDialog';

const { vectors } = vi.hoisted(() => ({
  vectors: { collections: [] as VectorCollection[], isLoading: false },
}));

vi.mock('@/lib/queries/vectors', () => ({
  useVectorCollections: () => ({ data: vectors.collections, isLoading: vectors.isLoading }),
}));

function collection(overrides: Partial<VectorCollection> = {}): VectorCollection {
  return {
    id: 'c1',
    name: 'Release notes',
    sourceId: 'lofiaistudio',
    path: 'notes',
    modelId: 'embed',
    runtime: 'ollama',
    dimensions: 768,
    metric: 'cosine',
    chunkChars: 1000,
    chunkOverlap: 100,
    status: 'idle',
    filesIndexed: 1,
    chunks: 12,
    bytes: 100,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

describe('ChatRagDialog', () => {
  beforeEach(() => {
    vectors.collections = [];
    vectors.isLoading = false;
  });

  it('toggles an indexed collection and disables an empty one', () => {
    vectors.collections = [collection(), collection({ id: 'c2', name: 'Empty', chunks: 0 })];
    const onToggle = vi.fn();
    render(<ChatRagDialog open onClose={() => {}} selected={[]} onToggle={onToggle} />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Use Release notes' }));

    expect(onToggle).toHaveBeenCalledWith('c1');
    expect((screen.getByRole('checkbox', { name: 'Use Empty' }) as HTMLInputElement).disabled).toBe(true);
  });

  it('points at Storage when no collection exists', () => {
    render(<ChatRagDialog open onClose={() => {}} selected={[]} onToggle={() => {}} />);

    expect(screen.getByText(/Storage → Vectors/)).toBeTruthy();
  });
});

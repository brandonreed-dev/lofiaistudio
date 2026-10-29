import { EmptyState } from '@/components/ui';
import { btnSecondary } from '../shared/buttons';
import { PostCard } from './PostCard';
import type { PostRow } from '../../types';

/**
 * The queue, with three distinct empty states.
 *
 * "Nothing queued yet" is a first-run greeting; "no post matches this search" is clearable; "the read
 * failed" is a fault with a retry. Collapsing them is how a failed fetch ends up looking like an empty
 * queue — the bug `TriggersView` had across five separate catches.
 */
export function PostQueue({
  rows,
  total,
  busy,
  error,
  search,
  refusalFor,
  onRetry,
  onClearSearch,
  onPublish,
  onEdit,
  onDelete,
  onCompose,
}: {
  rows: PostRow[];
  total: number;
  busy: boolean;
  error?: string;
  search: string;
  /** Why a row cannot be published, or `undefined` when it can. */
  refusalFor: (row: PostRow) => string | undefined;
  onRetry: () => void;
  onClearSearch: () => void;
  onPublish: (row: PostRow) => void;
  onEdit: (postId: string) => void;
  onDelete: (row: PostRow) => void;
  onCompose: () => void;
}) {
  if (error) {
    return (
      <EmptyState
        title="Could not read the queue"
        subtitle={error}
        action={
          <button type="button" className={btnSecondary} onClick={onRetry}>
            Retry
          </button>
        }
      />
    );
  }

  if (total === 0) {
    return (
      <EmptyState
        title="Nothing queued yet"
        subtitle="Write a post, choose the accounts it should reach, and save it as a draft, schedule it, or publish it now."
        action={
          <button type="button" className={btnSecondary} onClick={onCompose}>
            Write a post
          </button>
        }
      />
    );
  }

  if (rows.length === 0) {
    return (
      <EmptyState
        title="No post matches this search"
        {...(search ? { subtitle: `Nothing matched “${search}”.` } : {})}
        action={
          <button type="button" className={btnSecondary} onClick={onClearSearch}>
            Clear search
          </button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {rows.map((row) => {
        const refusal = refusalFor(row);
        return (
          <PostCard
            key={row.post.id}
            row={row}
            busy={busy}
            {...(refusal ? { refusal } : {})}
            onPublish={onPublish}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        );
      })}
    </div>
  );
}

import { ExternalLink, Pencil, Rocket, Trash2 } from 'lucide-react';
import { relativeTime } from '@/components/ui';
import { btnDanger, btnGhost, btnSecondary, card } from '../shared/buttons';
import { SocialStatusBadge } from '../shared/SocialBadges';
import type { PostRow } from '../../types';

/**
 * One post in the queue.
 *
 * The row shows **what happened per target**, not just a status word: a `partial` post is only honest
 * if the network that refused it is named beside the one that accepted it. Published links are the
 * real URLs the platform returned, so "view it" goes where the post actually is.
 */
export function PostCard({
  row,
  busy,
  refusal,
  onPublish,
  onEdit,
  onDelete,
}: {
  row: PostRow;
  busy: boolean;
  /** Why this post cannot be published, or `undefined` when it can. */
  refusal?: string;
  onPublish: (row: PostRow) => void;
  onEdit: (postId: string) => void;
  onDelete: (row: PostRow) => void;
}) {
  const { post } = row;
  const canPublish = !refusal && !busy;

  return (
    <div className={`${card} flex flex-col gap-2.5 p-4`}>
      <div className="flex items-start gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold text-[var(--text-0)]">{post.name}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[var(--text-3)]">
            {row.targetLabels.map((label) => (
              <span key={label} className="rounded-full bg-[var(--bg-2)] px-2 py-0.5">
                {label}
              </span>
            ))}
          </div>
        </div>
        <SocialStatusBadge label={row.statusLabel} tone={row.statusTone} />
      </div>

      <p className="line-clamp-3 whitespace-pre-wrap text-[13px] text-[var(--text-1)]">{post.body || '—'}</p>

      {post.results.length > 0 && (
        <ul className="flex flex-col gap-1">
          {post.results.map((result) => (
            <li key={result.accountId} className="flex items-start gap-1.5 text-[11.5px]">
              <span className={result.status === 'published' ? 'text-[var(--green)]' : 'text-[var(--red)]'}>
                {result.status === 'published' ? '●' : '⚠'}
              </span>
              <span className="min-w-0 flex-1 text-[var(--text-2)]">
                {row.targetLabels[post.targetAccountIds.indexOf(result.accountId)] ?? result.accountId}:{' '}
                {result.error ?? 'accepted'}
              </span>
              {result.externalUrl && (
                <a
                  href={result.externalUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex shrink-0 items-center gap-1 text-[var(--accent)] hover:underline"
                >
                  View <ExternalLink size={11} />
                </a>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--text-3)]">
        <span className="truncate">
          {row.timing ? `${post.publishedAt ? 'Published' : 'Due'} ${relativeTime(row.timing)}` : 'Not scheduled'}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          className={btnGhost}
          onClick={() => onEdit(post.id)}
          disabled={busy || post.status === 'publishing'}
        >
          <Pencil size={12} /> Edit
        </button>
        <button
          type="button"
          className={btnSecondary}
          onClick={() => onPublish(row)}
          disabled={!canPublish}
          title={refusal}
        >
          <Rocket size={12} />
          {post.status === 'failed' || post.status === 'partial' ? 'Retry' : 'Publish now'}
        </button>
        <button
          type="button"
          className={btnDanger}
          onClick={() => onDelete(row)}
          disabled={busy || post.status === 'publishing'}
          aria-label={`Delete ${post.name}`}
        >
          <Trash2 size={12} />
        </button>
      </div>
    </div>
  );
}

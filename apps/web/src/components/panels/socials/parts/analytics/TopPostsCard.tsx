import type { SocialAnalytics } from '@lofiaistudio/shared';
import { btnGhost, card } from '../shared/buttons';
import { downloadTopPosts } from '../../socialAnalyticsHelpers';
import { formatCount } from '../../socialsHelpers';

/**
 * The posts that did best, with a CSV of exactly these rows.
 *
 * Four columns and a total, because three of them are counts the platform reported and the fourth is
 * their sum. No "engagement rate", and no revenue: neither platform returns the denominator.
 */
export function TopPostsCard({
  engagement,
  windowDays,
}: {
  engagement: SocialAnalytics['engagement'];
  windowDays: number;
}) {
  return (
    <section className={`${card} p-4`} aria-label="Top posts">
      <header className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-[13.5px] font-semibold">Top posts</h2>
          <p className="text-[11.5px] text-[var(--text-3)]">
            {engagement.rows.length === 0
              ? 'No published post has reported a count in this window.'
              : `${engagement.rows.length} post${engagement.rows.length === 1 ? '' : 's'} · ${formatCount(engagement.likes)} likes · ${formatCount(engagement.replies)} replies · ${formatCount(engagement.reposts)} reposts`}
          </p>
        </div>
        {engagement.rows.length > 0 && (
          <button type="button" className={btnGhost} onClick={() => downloadTopPosts(engagement.rows, windowDays)}>
            Export CSV
          </button>
        )}
      </header>

      {engagement.rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px]">
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                <th scope="col" className="py-1 pr-3 font-semibold">
                  Post
                </th>
                <th scope="col" className="py-1 pr-3 text-right font-semibold">
                  Likes
                </th>
                <th scope="col" className="py-1 pr-3 text-right font-semibold">
                  Replies
                </th>
                <th scope="col" className="py-1 pr-3 text-right font-semibold">
                  Reposts
                </th>
                <th scope="col" className="py-1 text-right font-semibold">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {engagement.rows.map((row) => (
                <tr key={row.postId} className="border-t border-[var(--border-c)]">
                  <td className="max-w-[280px] py-1.5 pr-3">
                    <span className="block truncate text-[var(--text-0)]">{row.name}</span>
                    <span className="text-[11px] text-[var(--text-3)]">
                      {row.publishedAt ? new Date(row.publishedAt).toLocaleDateString() : '—'}
                      {/* Coverage, per row: a post that only one network reported says so. */}
                      {` · ${row.reportingAccounts} target${row.reportingAccounts === 1 ? '' : 's'} reported`}
                    </span>
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{row.likes}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{row.replies}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{row.reposts}</td>
                  <td className="py-1.5 text-right font-semibold tabular-nums">{row.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

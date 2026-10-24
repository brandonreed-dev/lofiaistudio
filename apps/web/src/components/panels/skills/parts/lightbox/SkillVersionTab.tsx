import { useState } from 'react';
import type { Skill } from '@lofiaistudio/shared';
import { usePublishSkillVersion, useRestoreSkillVersion, useSkillVersions } from '@/lib/queries/skillVersions';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * The Versions tab.
 *
 * Publishing is a deliberate act — saving edits the skill, publishing snapshots it — which is why
 * this collection is never pruned and why the button lives here rather than on every save.
 *
 * A restore writes the **whole** editable body back, including clearing a field the version never
 * had (the server applies a merge-patch that can say "explicitly empty"), so an old version restores
 * the skill as it was rather than merging it with the present.
 */
export function SkillVersionTab({ skill, dirty }: { skill: Skill; dirty: boolean }) {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const { data: allVersions = [] } = useSkillVersions();
  const publish = usePublishSkillVersion();
  const restore = useRestoreSkillVersion();
  const [note, setNote] = useState('');

  const versions = allVersions
    .filter((version) => version.skillId === skill.id)
    .sort((a, b) => b.versionNumber - a.versionNumber);
  const newest = versions[0];

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] p-3.5">
        <div className="mb-2 text-[13px] font-semibold">Publish the current definition</div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="What changed? (optional)"
            aria-label="Version note"
            className="h-8 min-w-[220px] flex-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 text-[13px] outline-none"
          />
          <button
            type="button"
            disabled={publish.isPending}
            onClick={() =>
              void publish
                .mutateAsync({ skillId: skill.id, note })
                .then(() => {
                  setNote('');
                  pushToast(`Published v${(newest?.versionNumber ?? 0) + 1} of ${skill.name}`);
                })
                .catch((error: unknown) =>
                  pushToast(error instanceof Error ? error.message : 'Could not publish the version'),
                )
            }
            className="h-8 cursor-pointer rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white disabled:opacity-50"
          >
            Publish version
          </button>
        </div>
        {dirty && (
          <div className="mt-2 text-[12px] text-[var(--amber)]">
            You have unsaved edits — publishing snapshots the <b>saved</b> skill, so save first.
          </div>
        )}
      </div>

      {versions.length === 0 ? (
        <div className="text-[13px] text-[var(--text-2)]">
          No version has been published yet. A version is a snapshot you can restore, and nothing prunes it.
        </div>
      ) : (
        <div className="flex flex-col">
          {versions.map((version) => (
            <div
              key={version.id}
              className="flex flex-wrap items-center gap-2 border-t border-[var(--border-c)] py-2.5 first:border-t-0"
            >
              <span className="rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-1.5 py-px font-mono text-[11.5px] font-semibold">
                v{version.versionNumber}
              </span>
              <span className="text-[13px]">{version.note ?? 'No note'}</span>
              {version.id === newest?.id && (
                <span className="rounded-xl bg-[rgba(16,185,129,0.14)] px-2 py-0.5 text-[11px] font-semibold text-[var(--green)]">
                  newest
                </span>
              )}
              <span className="ml-auto text-[12px] text-[var(--text-3)]">
                {new Date(version.createdAt).toLocaleString()}
              </span>
              <button
                type="button"
                disabled={restore.isPending}
                onClick={() =>
                  void restore
                    .mutateAsync({ skillId: skill.id, versionId: version.id })
                    .then(() => pushToast(`Restored v${version.versionNumber} of ${skill.name}`))
                    .catch((error: unknown) =>
                      pushToast(error instanceof Error ? error.message : 'Could not restore the version'),
                    )
                }
                className="h-7 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold disabled:opacity-50"
              >
                Restore
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

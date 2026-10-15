import { useState } from 'react';
import { Brain, CalendarPlus, ListChecks, Minimize2, PenLine } from 'lucide-react';
import type { EmailAISummary } from '@lofiaistudio/shared';

interface SummaryCardProps {
  cachedSummary: EmailAISummary | null;
  onSummarize: () => void;
  onDraftReply: () => void;
  onExtractTasks: () => void;
  onAddToCalendar: () => void;
  onShorten: () => void;
  summarizing: boolean;
}

/**
 * The on-device summary card from the mock: bullets + action items +
 * deadlines, with the Draft/Tasks/Calendar/Shorter chip row underneath.
 */
export function SummaryCard({
  cachedSummary,
  onSummarize,
  onDraftReply,
  onExtractTasks,
  onAddToCalendar,
  onShorten,
  summarizing,
}: SummaryCardProps) {
  const [shortened, setShortened] = useState(false);

  if (!cachedSummary) {
    return (
      <div className="mb-4 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3.5 py-3">
        <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.04em] text-[var(--accent)]">
          <Brain size={13} /> Summary · On-device
        </div>
        <p className="text-[13px] text-[var(--text-2)]">Summarized on-device — nothing leaves your machine.</p>
        <button
          onClick={onSummarize}
          disabled={summarizing}
          className="mt-2 inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:opacity-50"
        >
          <Brain size={12} />
          {summarizing ? 'Summarizing…' : 'Summarize'}
        </button>
      </div>
    );
  }

  const bullets = shortened ? cachedSummary.bullets.slice(0, 1) : cachedSummary.bullets;

  return (
    <div className="mb-4 rounded-[10px] border border-[var(--border-c)] border-l-[3px] border-l-[var(--accent)] bg-[var(--bg-1)] px-3.5 py-3">
      <div className="mb-1 text-xs font-semibold uppercase tracking-[0.04em] text-[var(--accent)]">
        ✦ Summary · On-device
      </div>
      {bullets.length > 0 && (
        <ul className="m-0 list-disc pl-[18px] text-[13px] leading-[1.55] text-[var(--text-1)]">
          {bullets.map((bullet, i) => (
            <li key={i}>{bullet}</li>
          ))}
        </ul>
      )}
      {cachedSummary.actionItems.length > 0 && (
        <div className="mt-1.5 text-[13px]">
          <strong>Action items:</strong>
          <ul className="m-0 list-disc pl-[18px] text-[13px]">
            {cachedSummary.actionItems.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      {cachedSummary.deadlines.length > 0 && (
        <div className="mt-1.5 text-[13px]">
          <strong>Deadlines:</strong>
          <ul className="m-0 list-disc pl-[18px] text-[13px]">
            {cachedSummary.deadlines.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <button
          onClick={onDraftReply}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-c)] bg-[var(--bg-2)] px-3 text-xs font-medium text-[var(--text-1)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
        >
          <PenLine size={12} /> Draft reply
        </button>
        <button
          onClick={onExtractTasks}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-c)] bg-[var(--bg-2)] px-3 text-xs font-medium text-[var(--text-1)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
        >
          <ListChecks size={12} /> Extract tasks
        </button>
        <button
          onClick={onAddToCalendar}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-c)] bg-[var(--bg-2)] px-3 text-xs font-medium text-[var(--text-1)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
        >
          <CalendarPlus size={12} /> Add to calendar
        </button>
        <button
          onClick={() => {
            setShortened((prev) => !prev);
            onShorten();
          }}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-c)] bg-[var(--bg-2)] px-3 text-xs font-medium text-[var(--text-1)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
        >
          <Minimize2 size={12} /> {shortened ? 'Show all' : 'Shorter'}
        </button>
      </div>
    </div>
  );
}

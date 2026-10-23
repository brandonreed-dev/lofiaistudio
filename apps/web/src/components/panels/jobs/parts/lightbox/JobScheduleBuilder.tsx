import { CRON_FIELD_LIMITS } from '@lofiaistudio/shared';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { JOB_FREQUENCIES } from '../../jobCatalog';
import type { JobFrequency, JobScheduleSpec } from '../../types';

/**
 * The schedule controls.
 *
 * Every numeric input is clamped to `CRON_FIELD_LIMITS` — the table the parser enforces — so the
 * builder cannot compose an expression the server would reject. The minute cap is the one that
 * matters: `cron-parser` *accepts* a step above 59 but it does not mean what it reads as, which
 * is why "every 4 hours" is written in the hour field rather than as a 240-minute step.
 *
 * A weekly job keeps at least one day: `composeCron` falls back to Monday for an empty list, and
 * a silent fallback is worse than a button that will not switch off.
 */

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function JobScheduleBuilder({
  spec,
  onChange,
}: {
  spec: JobScheduleSpec;
  onChange: (spec: JobScheduleSpec) => void;
}) {
  const set = (patch: Partial<JobScheduleSpec>) => onChange({ ...spec, ...patch });
  const everyMax = spec.frequency === 'minutes' ? CRON_FIELD_LIMITS.minute.max : CRON_FIELD_LIMITS.hour.max;
  const timed = spec.frequency === 'daily' || spec.frequency === 'weekly' || spec.frequency === 'monthly';

  return (
    <div className="flex flex-col gap-3">
      <Field label="Frequency">
        <Select value={spec.frequency} onChange={(event) => set({ frequency: event.target.value as JobFrequency })}>
          {JOB_FREQUENCIES.map((frequency) => (
            <option key={frequency.id} value={frequency.id}>
              {frequency.label}
            </option>
          ))}
        </Select>
      </Field>

      {spec.frequency === 'minutes' || spec.frequency === 'hours' ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Every" hint={`1–${everyMax}`}>
            <Input
              type="number"
              min={1}
              max={everyMax}
              value={spec.every}
              onChange={(event) => set({ every: clamp(Number(event.target.value), 1, everyMax) })}
            />
          </Field>
          {spec.frequency === 'hours' ? (
            <Field label="At minute" hint={`0–${CRON_FIELD_LIMITS.minute.max}`}>
              <Input
                type="number"
                min={0}
                max={CRON_FIELD_LIMITS.minute.max}
                value={spec.atMinute}
                onChange={(event) =>
                  set({ atMinute: clamp(Number(event.target.value), 0, CRON_FIELD_LIMITS.minute.max) })
                }
              />
            </Field>
          ) : null}
        </div>
      ) : null}

      {timed ? (
        <Field label="At time">
          <Input type="time" value={spec.atTime} onChange={(event) => set({ atTime: event.target.value })} />
        </Field>
      ) : null}

      {spec.frequency === 'weekly' ? (
        <Field label="On days" hint="At least one">
          <div className="flex flex-wrap gap-1">
            {WEEKDAYS.map((label, index) => {
              const active = spec.days.includes(index);
              const lastOne = active && spec.days.length === 1;
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={active}
                  disabled={lastOne}
                  title={lastOne ? 'A weekly job needs at least one day' : undefined}
                  className={cn(
                    'h-7 min-w-[40px] cursor-pointer rounded-md border text-[12px] transition-colors disabled:cursor-not-allowed',
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                      : 'border-[var(--border-c)] bg-[var(--bg-2)] text-[var(--text-1)] hover:bg-[var(--bg-3)]',
                  )}
                  onClick={() =>
                    set({ days: active ? spec.days.filter((day) => day !== index) : [...spec.days, index] })
                  }
                >
                  {label}
                </button>
              );
            })}
          </div>
        </Field>
      ) : null}

      {spec.frequency === 'monthly' ? (
        <Field label="Day of month" hint={`1–${CRON_FIELD_LIMITS.dayOfMonth.max}`}>
          <Input
            type="number"
            min={1}
            max={CRON_FIELD_LIMITS.dayOfMonth.max}
            value={spec.dayOfMonth}
            onChange={(event) =>
              set({ dayOfMonth: clamp(Number(event.target.value), 1, CRON_FIELD_LIMITS.dayOfMonth.max) })
            }
          />
        </Field>
      ) : null}

      {spec.frequency === 'custom' ? (
        <Field label="Cron expression" hint="minute hour day-of-month month day-of-week">
          <Input
            value={spec.expression}
            placeholder="0 6 * * *"
            onChange={(event) => set({ expression: event.target.value })}
          />
        </Field>
      ) : null}
    </div>
  );
}

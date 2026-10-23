import { Cpu, Image, Layers, Music, Plug, Server, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { MODALITIES, type Modality } from '@lofiaistudio/shared';
import { cn } from '@/lib/utils';
import {
  PROCESS_STATE_META,
  SERVER_STATUS_META,
  SERVICE_COLOURS,
  SERVICE_ICONS,
  type ServerIcon,
} from '../../runtimeCatalog';
import type { ServerRow, ServerStatus } from '../../types';

/**
 * The small pieces every row renders: the icon tile, the status chip and the capability
 * chips.
 *
 * Kept together so the grid card, the lightbox header and the conflict banner cannot drift —
 * a service that reads "Crashed" in one place and "Offline" in another is how a panel starts
 * lying.
 */

const ICONS: Record<ServerIcon, LucideIcon> = {
  cpu: Cpu,
  layers: Layers,
  server: Server,
  image: Image,
  audio: Music,
  sliders: SlidersHorizontal,
  plug: Plug,
};

export function ServiceAvatar({ service, size = 40 }: { service: ServerRow['service']; size?: number }) {
  const Icon = ICONS[SERVICE_ICONS[service]];
  return (
    <div
      aria-hidden="true"
      className="grid shrink-0 place-items-center rounded-xl text-white"
      style={{ width: size, height: size, background: SERVICE_COLOURS[service] }}
    >
      <Icon size={Math.round(size * 0.45)} />
    </div>
  );
}

const TONE_CLASS: Record<'ok' | 'wr' | 'er' | 'mut', string> = {
  ok: 'bg-[rgba(18,163,107,0.12)] text-[var(--green)]',
  wr: 'bg-[rgba(217,130,43,0.14)] text-[var(--amber)]',
  er: 'bg-[rgba(229,72,77,0.12)] text-[var(--red)]',
  mut: 'bg-[var(--bg-3)] text-[var(--text-2)]',
};

/** The derived status, in the panel's own vocabulary. */
export function ServerStatusChip({ status }: { status: ServerStatus }) {
  const meta = SERVER_STATUS_META[status];
  return (
    <span className={cn('rounded-full px-2.5 py-0.5 text-[11px] font-semibold', TONE_CLASS[meta.tone])}>
      {meta.label}
    </span>
  );
}

/** The *process* state, shown beside the status when supervision is on. */
export function ProcessStateChip({ state }: { state: keyof typeof PROCESS_STATE_META }) {
  const meta = PROCESS_STATE_META[state];
  return (
    <span className={cn('rounded-full px-2.5 py-0.5 text-[11px] font-semibold', TONE_CLASS[meta.tone])}>
      {meta.label}
    </span>
  );
}

/** The modalities a service advertises, from `/api/providers` — never a guess. */
export function ModalityChips({ modalities }: { modalities: Modality[] }) {
  if (modalities.length === 0) return null;
  return (
    <>
      {modalities.map((modality) => (
        <span
          key={modality}
          className="rounded-full border border-[var(--border-c)] px-2.5 py-0.5 text-[11.5px] text-[var(--text-2)]"
        >
          {MODALITIES[modality].label}
        </span>
      ))}
    </>
  );
}

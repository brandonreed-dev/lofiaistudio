import type { DashboardRange, Modality } from '@lofiaistudio/shared';
import type { DashboardMetric, KpiTone } from './types';

/** The range pills, in the mock's order. */
export const RANGE_OPTIONS: ReadonlyArray<{ value: DashboardRange; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: '90d', label: '90d' },
];

/** The chart's metric switch. Tokens are measured only where a runtime reports them. */
export const METRIC_OPTIONS: ReadonlyArray<{ value: DashboardMetric; label: string }> = [
  { value: 'requests', label: 'Requests' },
  { value: 'tokens', label: 'Tokens' },
  { value: 'computeMs', label: 'Compute' },
  { value: 'assets', label: 'Assets' },
];

/** Chart/legend colours per modality, matching the rest of the app's palette. */
export const MODALITY_META: Record<Modality, { label: string; color: string }> = {
  text: { label: 'Text', color: 'var(--accent)' },
  image: { label: 'Image', color: 'var(--amber)' },
  audio: { label: 'Audio', color: 'var(--pink)' },
  video: { label: 'Video', color: 'var(--green)' },
  '3d': { label: '3D', color: 'var(--blue)' },
};

/** KPI accent colours (the mock's eight-card palette). */
export const TONE_COLOR: Record<KpiTone, string> = {
  accent: 'var(--accent)',
  green: 'var(--green)',
  cyan: 'var(--accent-2)',
  amber: 'var(--amber)',
  pink: 'var(--pink)',
  blue: 'var(--blue)',
};

/** Tone → badge/dot colour, for activity and status rows. */
export const STATUS_TONE_COLOR: Record<string, string> = {
  green: 'var(--green)',
  purple: 'var(--accent)',
  cyan: 'var(--accent-2)',
  amber: 'var(--amber)',
  pink: 'var(--pink)',
  red: 'var(--red)',
  neutral: 'var(--text-2)',
};

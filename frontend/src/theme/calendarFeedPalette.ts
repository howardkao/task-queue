import type { CSSProperties } from 'react';
import { colors, radius, shadow } from './tokens';

/**
 * Calendar feed colors: bg, title (`border`), meta + card stroke (`foreground`).
 * HSL channels only (no hsl() wrapper) — matches :root in index.css.
 */
export type CalendarFeedColorId =
  | 'high'
  | 'med'
  | 'low'
  | 'sage'
  | 'lavender'
  | 'teal'
  | 'warm'
  | 'neutral'
  | 'rose'
  | 'sky'
  | 'grayscale';

export type CalendarFeedPaletteEntry = {
  id: CalendarFeedColorId;
  label: string;
  /** Card background */
  bg: string;
  /** Event title color */
  border: string;
  /** Meta text and 1px card border (stroke) */
  foreground: string;
};

export const CALENDAR_FEED_PALETTE: Record<CalendarFeedColorId, Omit<CalendarFeedPaletteEntry, 'id' | 'label'>> = {
  high: { bg: '0 60% 85%', border: '0 60% 30%', foreground: '0 72% 58%' },
  med: { bg: '38 70% 82%', border: '30 60% 28%', foreground: '38 92% 50%' },
  low: { bg: '210 45% 84%', border: '210 50% 28%', foreground: '210 60% 55%' },
  sage: { bg: '145 30% 92%', border: '145 25% 28%', foreground: '145 22% 80%' },
  lavender: { bg: '260 35% 94%', border: '260 30% 30%', foreground: '260 25% 82%' },
  teal: { bg: '180 30% 92%', border: '180 28% 26%', foreground: '180 22% 80%' },
  warm: { bg: '30 20% 93%', border: '30 15% 35%', foreground: '30 14% 82%' },
  neutral: { bg: '218.18 25.58% 91.57%', border: '217.24 31.87% 17.84%', foreground: '217.14 22.58% 81.76%' },
  rose: { bg: '330 38% 93%', border: '330 32% 30%', foreground: '330 28% 82%' },
  sky: { bg: '205 48% 91%', border: '205 55% 28%', foreground: '205 38% 80%' },
  grayscale: { bg: '0 0% 94%', border: '0 0% 36%', foreground: '0 0% 80%' },
};

const FEED_COLOR_ROWS: [CalendarFeedColorId, string][] = [
  ['high', 'Priority high'],
  ['med', 'Priority med'],
  ['low', 'Priority low'],
  ['sage', 'Sage'],
  ['lavender', 'Lavender'],
  ['teal', 'Teal'],
  ['warm', 'Warm sand'],
  ['neutral', 'Neutral'],
  ['rose', 'Rose'],
  ['sky', 'Sky'],
  ['grayscale', 'Grayscale'],
];

/** All palette entries (feeds may still store high/med/low from before). */
export const CALENDAR_FEED_COLOR_OPTIONS: CalendarFeedPaletteEntry[] = FEED_COLOR_ROWS.map(
  ([id, label]) => ({ id, label, ...CALENDAR_FEED_PALETTE[id] }),
);

const PICKER_EXCLUDED: Set<CalendarFeedColorId> = new Set(['high', 'med', 'low']);

/** Calendar settings color swatches only (priority tiers reserved for task cards). */
export const CALENDAR_FEED_PICKER_OPTIONS: CalendarFeedPaletteEntry[] =
  CALENDAR_FEED_COLOR_OPTIONS.filter((o) => !PICKER_EXCLUDED.has(o.id));

const PALETTE_IDS = new Set<string>(
  (Object.keys(CALENDAR_FEED_PALETTE) as CalendarFeedColorId[]).map((k) => k),
);

/** Old Google-style hex presets → closest semantic id */
const LEGACY_HEX_TO_ID: Record<string, CalendarFeedColorId> = {
  '#4285f4': 'low',
  '#ea4335': 'high',
  '#34a853': 'sage',
  '#fbbc04': 'med',
  '#ff6d01': 'warm',
  '#a142f4': 'lavender',
  '#e91e63': 'rose',
  '#00bcd4': 'teal',
};

export function normalizeFeedColorId(stored: string | undefined | null): CalendarFeedColorId {
  if (!stored) return 'neutral';
  if (PALETTE_IDS.has(stored)) return stored as CalendarFeedColorId;
  const hex = stored.trim().toLowerCase();
  return LEGACY_HEX_TO_ID[hex] ?? 'neutral';
}

export function hsl(channels: string): string {
  return `hsl(${channels})`;
}

export function hslAlpha(channels: string, alpha: number): string {
  return `hsl(${channels} / ${alpha})`;
}

/**
 * Zone hues. Zones usually all come from one background calendar, so the feed color alone
 * would paint every zone the same. Each zone instead gets a stable hue from its title.
 * `fg` is the label and progress color, `deep` the Now card title, `stripe` the Next card accent.
 */
const ZONE_HUES = [
  { bg: '#E2F2F1', covered: '#B9DFDC', now: '#CBE8E6', fg: '#1F6B66', deep: '#0B3A37', stripe: '#86C9C4' }, // teal
  { bg: '#EFEAF9', covered: '#D6C8F1', now: '#E0D6F4', fg: '#58479A', deep: '#2A1F55', stripe: '#B9A8E6' }, // lavender
  { bg: '#F6EEE0', covered: '#E8D3AD', now: '#EEDFC4', fg: '#7A5216', deep: '#3D2905', stripe: '#DDBF86' }, // sand
  { bg: '#E5F3EA', covered: '#BDE2CA', now: '#D0EBDA', fg: '#256A40', deep: '#123D24', stripe: '#8CCBA4' }, // green
  { bg: '#E8EFFB', covered: '#C3D7F7', now: '#D3E2FA', fg: '#2C5AA0', deep: '#102A52', stripe: '#8FB3EA' }, // blue
  { bg: '#EAEBF0', covered: '#CDD1DC', now: '#DADDE6', fg: '#4A5266', deep: '#1F2433', stripe: '#AAB0C0' }, // night
] as const;

function zoneHue(title: string | undefined | null) {
  let hash = 0;
  for (const char of (title ?? '').trim().toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return ZONE_HUES[hash % ZONE_HUES.length];
}

export function getZoneChrome(zone: { title?: string | null }) {
  const hue = zoneHue(zone.title);
  return {
    background: hue.bg,
    currentBackground: hue.now,
    coveredBackground: hue.covered,
    titleColor: hue.fg,
    deepColor: hue.deep,
    stripeColor: hue.stripe,
  };
}

const FOREGROUND_EVENT_PALETTE: Record<CalendarFeedColorId, { tint: string; border: string; bar: string; title: string; meta: string }> = {
  rose: { tint: '#F7D3E2', border: '#E3A3BF', bar: '#C2477A', title: '#4F1029', meta: '#7A2F50' },
  warm: { tint: '#F7DCAF', border: '#DDB06A', bar: '#B46E0E', title: '#3F2604', meta: '#6E4609' },
  sky: { tint: '#CFE2F8', border: '#9DC0EA', bar: '#2F6FC0', title: '#0E2D57', meta: '#2C4F80' },
  sage: { tint: '#CDEBD8', border: '#93CBA8', bar: '#2E8A55', title: '#0F3B22', meta: '#2F5E43' },
  lavender: { tint: '#DED3F6', border: '#B7A4E6', bar: '#6C51B8', title: '#2A1B5C', meta: '#4E3F86' },
  teal: { tint: '#C8EAE7', border: '#8DCBC6', bar: '#1F8A84', title: '#0B3A37', meta: '#2B5E5A' },
  neutral: { tint: '#D8DEE8', border: '#AEB8C8', bar: '#4A5568', title: '#1F2A3C', meta: '#3E4A5E' },
  grayscale: { tint: '#E2E2E2', border: '#BDBDBD', bar: '#616161', title: '#212121', meta: '#4A4A4A' },
  high: { tint: '#F8D4D1', border: '#E8A39C', bar: '#C2453A', title: '#4D120D', meta: '#7A2E27' },
  med: { tint: '#F7DCAF', border: '#DDB06A', bar: '#B46E0E', title: '#3F2604', meta: '#6E4609' },
  low: { tint: '#CFE2F8', border: '#9DC0EA', bar: '#2F6FC0', title: '#0E2D57', meta: '#2C4F80' },
};

const QUIET_EVENT_PALETTE = {
  tint: 'rgba(250,249,246,0.72)',
  border: 'rgba(26,29,36,0.07)',
  bar: '#AEB5C2',
  title: '#4A5060',
  meta: '#676D7C',
};

export function getCalendarEventChrome(storedColor: string | undefined | null, free = false, quiet = false) {
  const p = quiet ? QUIET_EVENT_PALETTE : FOREGROUND_EVENT_PALETTE[normalizeFeedColorId(storedColor)];
  return {
    background: free ? colors.translucentSurface : p.tint,
    border: free ? `1px dashed ${colors.dashedBorder}` : `1px solid ${p.border}`,
    titleColor: p.title,
    titleWeight: quiet ? 500 : 650,
    metaColor: p.meta,
    borderRadius: quiet ? 5 : 6,
    boxShadow: free ? 'none' : `inset 3px 0 0 ${p.bar}`,
    barColor: p.bar,
  };
}

export function getCalendarEventAccent(storedColor: string | undefined | null, quiet = false) {
  if (quiet) return { tint: colors.slate, bar: QUIET_EVENT_PALETTE.bar, title: colors.slateText };
  const { tint, bar, title } = FOREGROUND_EVENT_PALETTE[normalizeFeedColorId(storedColor)];
  return { tint, bar, title };
}

export function getPlacedTaskCalendarChrome(vital = false) {
  return {
    background: colors.surface,
    border: vital ? `1.5px solid ${colors.coral}` : `1px solid ${colors.controlBorder}`,
    titleColor: colors.ink,
    metaColor: colors.ink2,
    borderRadius: radius.button,
    boxShadow: shadow.card,
  };
}

export function getCalendarFeedSwatchStyle(id: CalendarFeedColorId): CSSProperties {
  const chrome = getCalendarEventChrome(id);
  return { background: chrome.background, border: chrome.border };
}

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

/** The same feed color is used for events, zones and picker swatches. */
/**
 * Zone hues. Zones usually all come from one background calendar, so the feed color alone
 * would paint every zone the same. Each zone instead gets a stable hue from its title.
 * `fg` is the label and progress color, `deep` the Now card title, `stripe` the Next card accent.
 */
const ZONE_HUES = [
  { bg: '#E2F2F1', now: '#CBE8E6', fg: '#1F6B66', deep: '#0B3A37', stripe: '#86C9C4' }, // teal
  { bg: '#EFEAF9', now: '#E0D6F4', fg: '#58479A', deep: '#2A1F55', stripe: '#B9A8E6' }, // lavender
  { bg: '#F6EEE0', now: '#EEDFC4', fg: '#7A5216', deep: '#3D2905', stripe: '#DDBF86' }, // sand
  { bg: '#E5F3EA', now: '#D0EBDA', fg: '#256A40', deep: '#123D24', stripe: '#8CCBA4' }, // green
  { bg: '#E8EFFB', now: '#D3E2FA', fg: '#2C5AA0', deep: '#102A52', stripe: '#8FB3EA' }, // blue
  { bg: '#EAEBF0', now: '#DADDE6', fg: '#4A5266', deep: '#1F2433', stripe: '#AAB0C0' }, // night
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
    titleColor: hue.fg,
    deepColor: hue.deep,
    stripeColor: hue.stripe,
  };
}

/** Gray and default calendars read as the slate event blocks from the approved prototype. */
const SLATE_EVENT_IDS: Set<CalendarFeedColorId> = new Set(['neutral', 'grayscale']);

export function getCalendarEventChrome(storedColor: string | undefined | null, free = false) {
  const id = normalizeFeedColorId(storedColor);
  const p = CALENDAR_FEED_PALETTE[id];
  const [hue, saturation, lightness] = p.bg.split(' ');
  const [titleHue, titleSaturation, titleLightness] = p.border.split(' ');
  const slate = SLATE_EVENT_IDS.has(id);
  return {
    background: free ? colors.translucentSurface : slate ? colors.slate : hsl(p.bg),
    border: free ? `1px dashed ${colors.dashedBorder}` : `1px solid ${slate ? colors.slateBorder : hsl(`${hue} ${saturation} ${parseFloat(lightness) - 12}%`)}`,
    titleColor: slate ? colors.slateText : hsl(`${titleHue} ${titleSaturation} ${Math.min(parseFloat(titleLightness), 22)}%`),
    metaColor: colors.slateMeta,
    borderRadius: radius.chip,
  };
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

/** Visual-pass design tokens. */
export const colors = {
  paper: '#F4F3EF',
  surface: '#FFFFFF',
  line: '#E3E0D9',
  lineSoft: '#ECE9E3',
  lineStrong: '#D3CFC6',
  controlBorder: '#8A8478',
  ink: '#1A1D24',
  ink2: '#4A5060',
  ink3: '#676D7C',
  coral: '#D9534A',
  coralSolid: '#BF3F35',
  coralTint: '#FCEBE9',
  coralDeep: '#A3322A',
  amber: '#9A5B00',
  red: '#B42318',
  slate: '#E4E8EF',
  slateBorder: '#C6CEDB',
  slateText: '#1F2A3C',
  slateMeta: '#4A5568',
  placedRowTint: '#EDF0F5',
  quietHover: '#ECEAE4',
  segmentedTrack: '#E9E6E0',
  dashedBorder: '#7D8796',
  hourLine: 'rgba(26,29,36,0.07)',
  translucentSurface: 'rgba(255,255,255,0.65)',
  activeBadge: 'rgba(255,255,255,0.20)',
  dragPreview: 'rgba(26,29,36,0.12)',
} as const;

export const radius = { chip: 6, button: 8, card: 12, now: 16, pill: 999 } as const;
export const shadow = {
  card: '0 1px 3px rgba(26,29,36,0.14)',
  segmented: '0 1px 2px rgba(26,29,36,0.12)',
} as const;
export const typeSize = {
  display: 22, now: 52, next: 28, section: 15, group: 13.5,
  body: 14.5, meta: 12, calendarTitle: 12.5, calendarMeta: 11, tag: 9.5,
} as const;
export const calendarSize = {
  toolbarWidth: 34, toolbarHeight: 32, toolbarIcon: 15,
  checkHit: 24, checkIcon: 14, star: 12, nowDot: 10, nowLine: 2,
  timeLabelMinHeight: 60,
} as const;

export const calendarToolbarButton = {
  width: calendarSize.toolbarWidth,
  height: calendarSize.toolbarHeight,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  border: `1px solid ${colors.controlBorder}`,
  borderRadius: radius.button,
  color: colors.ink2,
  background: colors.surface,
  flexShrink: 0,
} as const;

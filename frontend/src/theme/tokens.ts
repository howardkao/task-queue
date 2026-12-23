/** Visual-pass design tokens. */
export const colors = {
  paper: '#F4F3EF',
  surface: '#FFFFFF',
  line: '#E3E0D9',
  lineSoft: '#ECE9E3',
  lineStrong: '#D3CFC6',
  controlBorder: '#8A8478',
  weekLine: '#BFC3CC',
  ink: '#1A1D24',
  ink2: '#4A5060',
  ink3: '#676D7C',
  coral: '#D9534A',
  coralSolid: '#BF3F35',
  coralTint: '#FCEBE9',
  coralDeep: '#A3322A',
  amber: '#8F5400',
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

export const listSize = {
  inboxTitle: 16,
  investmentTitle: 15.5,
  captureRadius: 10,
  controlText: 13,
  inboxCardPadding: '12px 16px',
  inboxGap: 10,
  inboxInsetX: 16,
  inboxInsetY: 12,
  trashReserve: 40,
} as const;

/** Sidebar and editor sizing. */
export const sidebarSize = {
  groupRadius: 10, rowMinHeight: 44, rowPadding: '10px 12px',
  segmentPadding: 3, star: 13, mobileInput: 16, starGap: 4, inboxPadding: '4px 10px',
} as const;

/** Today layout and card dimensions. */
export const focusSize = {
  maxWidth: 1120, calendarMaxWidth: 460, calendarMinWidth: 400,
  gap: 16, cardGap: 14, phonePadding: 12,
  nowPadding: '26px 28px', nextPadding: '18px 22px', notesPadding: '16px 18px',
  taskPadding: '12px 14px', toolbarPadding: '10px 12px', buttonPadding: '6px 12px',
  inputPadding: '9px 12px', buttonGap: 8, contentGap: 10, smallGap: 4, rowGap: 12,
  label: 13, emptyText: 17, input: 16, progressHeight: 8, nextStripe: 6,
  notesTimeWidth: 64, labelSpacing: '0.08em',
} as const;

/** Local Tailwind color overrides for existing class-based editor controls. */
export const editorTheme = {
  '--radius': `${radius.button}px`,
  '--card': colors.surface,
  '--foreground': colors.ink,
  '--muted-foreground': colors.ink3,
  '--secondary': colors.quietHover,
  '--primary': colors.ink,
  '--primary-foreground': colors.surface,
  '--border': colors.line,
  '--input': colors.controlBorder,
  '--destructive': colors.red,
  '--destructive-foreground': colors.surface,
} as const;

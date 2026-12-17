import { colors, radius, typeSize } from '../../theme/tokens';
import type { CSSProperties } from 'react';

/** Task list card chrome (Boulder / Today sidebars). */
export const listCardStyle: CSSProperties = {
  border: '1px solid #E7E3DF',
  borderRadius: '8px',
  marginBottom: '6px',
  background: '#fff',
  overflow: 'hidden',
  transition: 'all 0.15s',
};

export const listCardInnerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: '10px',
  padding: '10px 12px',
};

export const listCardTitleStyle: CSSProperties = {
  fontSize: '13px',
  color: '#1D212B',
  fontWeight: 500,
};

/** Titles on the day grid (tasks + external events), smaller than list cards. */
export const calendarEventTitleStyle: CSSProperties = {
  color: colors.ink,
  fontSize: typeSize.calendarTitle,
  fontWeight: 600,
};

/** Shared surface for calendar blocks (timed + all-day). */
export const calendarEventCardChrome: CSSProperties = {
  border: `1px solid ${colors.line}`,
  borderRadius: radius.chip,
  background: colors.surface,
  boxSizing: 'border-box',
};

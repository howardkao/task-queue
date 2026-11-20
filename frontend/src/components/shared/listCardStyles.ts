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

export const listPlacedCardStyle: CSSProperties = {
  border: '1px solid #E7E3DF',
  background: '#F9F7F6',
  opacity: 0.7,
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

/** Checkmark complete control on list task cards (Today sidebar, etc.). */
export const listCardCompleteButtonStyle: CSSProperties = {
  // 40px tap target that still looks and lays out like a 24px box: the negative
  // margin gives the extra area back, and the inset outline draws the box.
  flexShrink: 0,
  width: '40px',
  height: '40px',
  margin: '-8px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: '14px',
  border: 'none',
  outline: '1px solid #d1d5db',
  outlineOffset: '-9px',
  touchAction: 'manipulation',
  background: 'transparent',
  color: '#9ca3af',
  fontSize: '12px',
  cursor: 'pointer',
  lineHeight: 1,
};

/** Titles on the day grid (tasks + external events), smaller than list cards. */
export const calendarEventTitleStyle: CSSProperties = {
  ...listCardTitleStyle,
  fontSize: '11px',
};

/** Shared surface for calendar blocks (timed + all-day): border, radius, background. */
export const calendarEventCardChrome: CSSProperties = {
  border: '1px solid #E7E3DF',
  borderRadius: '8px',
  background: 'rgb(255 255 255 / 0.82)',
  backdropFilter: 'blur(1px)',
  WebkitBackdropFilter: 'blur(1px)',
  boxSizing: 'border-box',
};

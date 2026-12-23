import { isWeekend, normalizeStart, stepVisibleDays } from '../components/TodayView/planDays';

/**
 * Calendar mirror sync window and Today view scroll bounds (local calendar days from "today").
 * Kept in one place so Firestore mirror rows and UI stay aligned.
 */
export const CALENDAR_RANGE_DAYS = 14;

function startOfLocalDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

/**
 * Keeps the visible range inside [today − CALENDAR_RANGE_DAYS, today + CALENDAR_RANGE_DAYS]
 * (inclusive on last visible day).
 */
export function clampStartDateForCalendarScroll(start: Date, visibleDayCount: number, showWeekends = true): Date {
  const today = startOfLocalDay(new Date());
  const minStart = new Date(today);
  minStart.setDate(minStart.getDate() - CALENDAR_RANGE_DAYS);

  const last = addCalendarDays(today, CALENDAR_RANGE_DAYS);
  const lastVisible = !showWeekends && isWeekend(last)
    ? stepVisibleDays(last, -1, false) : last;
  const maxStart = stepVisibleDays(lastVisible, -Math.max(visibleDayCount - 1, 0), showWeekends);
  const minVisible = normalizeStart(minStart, showWeekends);
  start = normalizeStart(start, showWeekends);

  const t = start.getTime();
  if (t < minVisible.getTime()) return minVisible;
  if (t > maxStart.getTime()) return maxStart;
  return start;
}

function addCalendarDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

/** True when the start date is already at the earliest allowed day (cannot scroll further back). */
export function isCalendarScrollAtPastLimit(start: Date, visibleDayCount: number, showWeekends = true): boolean {
  return (
    clampStartDateForCalendarScroll(stepVisibleDays(start, -1, showWeekends), visibleDayCount, showWeekends).getTime() ===
    start.getTime()
  );
}

/** True when the start date is already at the latest allowed day (cannot scroll further forward). */
export function isCalendarScrollAtFutureLimit(start: Date, visibleDayCount: number, showWeekends = true): boolean {
  return (
    clampStartDateForCalendarScroll(stepVisibleDays(start, 1, showWeekends), visibleDayCount, showWeekends).getTime() ===
    start.getTime()
  );
}

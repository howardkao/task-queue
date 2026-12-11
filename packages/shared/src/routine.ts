import type { RecurrenceRule } from './recurrence.js';

/**
 * Routines are recurring tasks with a usual time of day: "Coach session, Tuesdays 10-11".
 * Each occurrence is one task document whose deadline is the occurrence's date and whose
 * placement starts at the usual time. Moving the placement moves only that occurrence.
 * An occurrence whose day passes without completion is skipped: the same document rolls
 * forward to the next occurrence on or after today and records the missed dates.
 */
export interface UsualTime {
  /** Hours after local midnight, e.g. 9.5 for 9:30. */
  startHour: number;
  /** Hours. */
  duration: number;
}

export interface RoutinePlacement {
  date: string;
  startHour: number;
  duration: number;
  allDay?: boolean;
}

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const UTC_MIDNIGHT = /^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.000)?Z$/;
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
/** Guards loops against a malformed rule; ~10 years of daily occurrences. */
const MAX_STEPS = 4000;

export function normalizeUsualTime(value: unknown): UsualTime | null {
  if (!value || typeof value !== 'object') return null;
  const { startHour, duration } = value as Record<string, unknown>;
  if (typeof startHour !== 'number' || typeof duration !== 'number') return null;
  if (!Number.isFinite(startHour) || !Number.isFinite(duration)) return null;
  if (startHour < 0 || startHour >= 24 || duration <= 0 || startHour + duration > 24) return null;
  return { startHour, duration };
}

/** Recurrence rules that a routine can follow: anything anchored to a date, not to completion. */
export function isRoutineRule(rule: RecurrenceRule | null | undefined): rule is RecurrenceRule {
  return !!rule && !!rule.freq && rule.freq !== 'periodically';
}

/**
 * The calendar day a deadline falls on. Date-only deadlines are stored as UTC midnight,
 * so those read as their UTC date; deadlines with a time read as their local date.
 */
export function deadlineDayKey(
  deadline: string | null | undefined,
  dayKeyForInstant: (instant: Date) => string = localDayKey,
): string | null {
  if (!deadline) return null;
  const s = deadline.trim();
  if (DAY_KEY.test(s)) return s;
  const utc = UTC_MIDNIGHT.exec(s);
  if (utc) return utc[1];
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return dayKeyForInstant(d);
}

/** How a routine occurrence's date is stored as a deadline (date-only, UTC midnight). */
export function dayKeyToDeadline(dayKey: string): string {
  return `${dayKey}T00:00:00.000Z`;
}

export function localDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDayKey(dayKey: string): Date | null {
  const m = DAY_KEY.exec(dayKey);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatUtcDayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addUtcDays(d: Date, n: number): Date {
  const next = new Date(d);
  next.setUTCDate(next.getUTCDate() + n);
  return next;
}

function nextWeekdayAfter(from: Date, days: string[]): Date {
  const targets = days
    .map((day) => WEEKDAYS.indexOf(day))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b);
  if (targets.length === 0) return addUtcDays(from, 7);
  const current = from.getUTCDay();
  const later = targets.find((t) => t > current);
  return addUtcDays(from, later !== undefined ? later - current : 7 - current + targets[0]);
}

/**
 * The next occurrence date after `dayKey`, by calendar-date arithmetic (no time zones).
 * Returns null for rules that are not date-anchored or for a malformed day key.
 */
export function nextOccurrenceDayKey(rule: RecurrenceRule | null | undefined, dayKey: string): string | null {
  if (!isRoutineRule(rule)) return null;
  const base = parseDayKey(dayKey);
  if (!base) return null;
  const interval = Math.max(1, Math.floor(rule.interval || 1));

  switch (rule.freq) {
    case 'daily':
      return formatUtcDayKey(addUtcDays(base, interval));
    case 'weekly':
      return formatUtcDayKey(
        rule.days && rule.days.length > 0 ? nextWeekdayAfter(base, rule.days) : addUtcDays(base, 7),
      );
    case 'monthly': {
      const next = new Date(base);
      next.setUTCMonth(next.getUTCMonth() + interval);
      return formatUtcDayKey(next);
    }
    case 'yearly': {
      const next = new Date(base);
      next.setUTCFullYear(next.getUTCFullYear() + interval);
      return formatUtcDayKey(next);
    }
    case 'custom': {
      if (rule.customUnit === 'monthly') {
        const next = new Date(base);
        next.setUTCMonth(next.getUTCMonth() + interval);
        return formatUtcDayKey(next);
      }
      if (rule.days && rule.days.length > 0) {
        // Same week as the base first; only jump `interval` weeks after the last chosen day.
        const targets = rule.days.map((day) => WEEKDAYS.indexOf(day)).filter((i) => i >= 0);
        const laterThisWeek = targets.some((t) => t > base.getUTCDay());
        const jumped = laterThisWeek ? base : addUtcDays(base, 7 * (interval - 1));
        return formatUtcDayKey(nextWeekdayAfter(jumped, rule.days));
      }
      return formatUtcDayKey(addUtcDays(base, 7 * interval));
    }
    default:
      return null;
  }
}

/**
 * Where a routine occurrence goes on the planner: the usual time on the occurrence's date.
 */
export function routinePlacement(dayKey: string, usualTime: UsualTime): RoutinePlacement {
  return { date: dayKey, startHour: usualTime.startHour, duration: usualTime.duration };
}

export interface RoutineRollForward {
  /** The first occurrence on or after today. */
  dayKey: string;
  /** Occurrence dates that passed without completion, oldest first. */
  skipped: string[];
}

/**
 * Whether a routine occurrence has passed and, if so, where it rolls to. An occurrence
 * counts as passed only once both its scheduled date and the day it was moved to (if any)
 * are before today, so moving Tuesday's session to Thursday keeps it alive until Friday.
 */
export function rollRoutineForward(
  rule: RecurrenceRule | null | undefined,
  occurrenceDayKey: string,
  placementDayKey: string | null | undefined,
  todayKey: string,
): RoutineRollForward | null {
  if (!isRoutineRule(rule)) return null;
  const lastLiveDay = placementDayKey && placementDayKey > occurrenceDayKey ? placementDayKey : occurrenceDayKey;
  if (lastLiveDay >= todayKey) return null;

  const skipped = [occurrenceDayKey];
  let key = occurrenceDayKey;
  for (let i = 0; i < MAX_STEPS; i++) {
    const next = nextOccurrenceDayKey(rule, key);
    if (!next || next <= key) return null;
    if (next >= todayKey) return { dayKey: next, skipped };
    skipped.push(next);
    key = next;
  }
  return null;
}

/** Skip a routine placed today, keeping its recurrence anchored to the scheduled day. */
export function skipRoutineOnDay(
  rule: RecurrenceRule | null | undefined,
  occurrenceDayKey: string,
  todayKey: string,
): RoutineRollForward | null {
  const today = parseDayKey(todayKey);
  if (!today) return null;
  const tomorrow = formatUtcDayKey(addUtcDays(today, 1));
  const rolled = rollRoutineForward(rule, occurrenceDayKey, todayKey, tomorrow);
  const dayKey = rolled?.dayKey ?? nextOccurrenceDayKey(rule, occurrenceDayKey);
  if (!dayKey || dayKey < tomorrow) return null;
  return { dayKey, skipped: [...new Set([...(rolled?.skipped ?? []), todayKey])] };
}

/**
 * Occurrence dates strictly after `afterDayKey` through `throughDayKey`, for showing
 * upcoming routine occurrences that have no task document yet.
 */
export function projectOccurrences(
  rule: RecurrenceRule | null | undefined,
  afterDayKey: string,
  throughDayKey: string,
): string[] {
  const out: string[] = [];
  if (!isRoutineRule(rule)) return out;
  let key = afterDayKey;
  for (let i = 0; i < MAX_STEPS; i++) {
    const next = nextOccurrenceDayKey(rule, key);
    if (!next || next <= key || next > throughDayKey) break;
    out.push(next);
    key = next;
  }
  return out;
}

/**
 * The placement a routine occurrence should have after an edit to its usual time or date.
 * The occurrence follows its usual slot unless it was moved to another day, which is
 * treated as a deliberate choice for that occurrence and kept.
 */
export function placementAfterRoutineEdit(args: {
  previousDayKey: string | null;
  nextDayKey: string | null;
  usualTime: UsualTime | null;
  placement: RoutinePlacement | null | undefined;
}): RoutinePlacement | null | undefined {
  const { previousDayKey, nextDayKey, usualTime, placement } = args;
  if (!usualTime || !nextDayKey) return undefined;
  const movedToAnotherDay = !!placement && !!previousDayKey && placement.date !== previousDayKey;
  if (movedToAnotherDay) return undefined;
  return routinePlacement(nextDayKey, usualTime);
}

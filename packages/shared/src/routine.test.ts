import { describe, expect, it } from 'vitest';
import { calculateNextOccurrence } from './recurrence.js';
import {
  deadlineDayKey,
  nextOccurrenceDayKey,
  normalizeUsualTime,
  placementAfterRoutineEdit,
  projectOccurrences,
  rollRoutineForward,
  skipRoutineOnDay,
} from './routine.js';

// 2026-12-01 is a Tuesday.
const TUESDAYS = { freq: 'weekly' as const, days: ['tue'] };

describe('deadlineDayKey', () => {
  it('reads date-only and UTC-midnight deadlines as their calendar date', () => {
    expect(deadlineDayKey('2026-12-01')).toBe('2026-12-01');
    expect(deadlineDayKey('2026-12-01T00:00:00.000Z')).toBe('2026-12-01');
  });

  it('returns null for missing or invalid deadlines', () => {
    expect(deadlineDayKey(null)).toBeNull();
    expect(deadlineDayKey('nope')).toBeNull();
  });
});

describe('nextOccurrenceDayKey', () => {
  it('steps weekly by calendar day regardless of time zone', () => {
    expect(nextOccurrenceDayKey(TUESDAYS, '2026-12-01')).toBe('2026-12-08');
    expect(nextOccurrenceDayKey({ freq: 'weekly', days: ['tue', 'thu'] }, '2026-12-01')).toBe('2026-12-03');
    expect(nextOccurrenceDayKey({ freq: 'weekly', days: ['tue', 'thu'] }, '2026-12-03')).toBe('2026-12-08');
  });

  it('steps daily, monthly and yearly', () => {
    expect(nextOccurrenceDayKey({ freq: 'daily' }, '2026-12-31')).toBe('2027-01-01');
    expect(nextOccurrenceDayKey({ freq: 'monthly', interval: 2 }, '2026-11-15')).toBe('2027-01-15');
    expect(nextOccurrenceDayKey({ freq: 'yearly' }, '2026-12-01')).toBe('2027-12-01');
  });

  it('keeps every-other-week days in the same week before jumping', () => {
    const rule = { freq: 'custom' as const, customUnit: 'weekly' as const, interval: 2, days: ['mon', 'wed'] };
    expect(nextOccurrenceDayKey(rule, '2026-11-30')).toBe('2026-12-02');
    expect(nextOccurrenceDayKey(rule, '2026-12-02')).toBe('2026-12-14');
  });

  it('does not apply to completion-based recurrence', () => {
    expect(nextOccurrenceDayKey({ freq: 'periodically', interval: 3 }, '2026-12-01')).toBeNull();
  });
});

describe('calculateNextOccurrence for date-only deadlines', () => {
  it('keeps the weekday of a weekly deadline', () => {
    expect(calculateNextOccurrence(TUESDAYS, '2026-12-01T00:00:00.000Z')).toBe('2026-12-08T00:00:00.000Z');
  });
});

describe('rollRoutineForward', () => {
  it('leaves an occurrence alone through its day', () => {
    expect(rollRoutineForward(TUESDAYS, '2026-12-01', '2026-12-01', '2026-12-01')).toBeNull();
  });

  it('rolls a missed occurrence to the next one and records it as skipped', () => {
    expect(rollRoutineForward(TUESDAYS, '2026-12-01', '2026-12-01', '2026-12-02')).toEqual({
      dayKey: '2026-12-08',
      skipped: ['2026-12-01'],
    });
  });

  it('records every missed occurrence after a long gap', () => {
    expect(rollRoutineForward(TUESDAYS, '2026-12-01', null, '2026-12-16')).toEqual({
      dayKey: '2026-12-22',
      skipped: ['2026-12-01', '2026-12-08', '2026-12-15'],
    });
  });

  it('lands on today when today is an occurrence day', () => {
    expect(rollRoutineForward(TUESDAYS, '2026-12-01', null, '2026-12-08')).toEqual({
      dayKey: '2026-12-08',
      skipped: ['2026-12-01'],
    });
  });

  it('keeps an occurrence moved to a later day alive until that day passes', () => {
    expect(rollRoutineForward(TUESDAYS, '2026-12-01', '2026-12-03', '2026-12-03')).toBeNull();
    expect(rollRoutineForward(TUESDAYS, '2026-12-01', '2026-12-03', '2026-12-04')?.dayKey).toBe('2026-12-08');
  });
});

describe('projectOccurrences', () => {
  it('lists upcoming dates after the current occurrence', () => {
    expect(projectOccurrences(TUESDAYS, '2026-12-01', '2026-12-22')).toEqual([
      '2026-12-08',
      '2026-12-15',
      '2026-12-22',
    ]);
  });
});

describe('skipRoutineOnDay', () => {
  it('moves a routine scheduled today to its next occurrence', () => {
    expect(skipRoutineOnDay(TUESDAYS, '2026-12-08', '2026-12-08')).toEqual({
      dayKey: '2026-12-15',
      skipped: ['2026-12-08'],
    });
  });

  it('moves past today when a rescheduled occurrence would otherwise roll onto today', () => {
    expect(skipRoutineOnDay(TUESDAYS, '2026-12-01', '2026-12-08')).toEqual({
      dayKey: '2026-12-15',
      skipped: ['2026-12-01', '2026-12-08'],
    });
  });

  it('records the placement day when an occurrence was moved ahead of its scheduled day', () => {
    expect(skipRoutineOnDay(TUESDAYS, '2026-12-08', '2026-12-07')).toEqual({
      dayKey: '2026-12-15',
      skipped: ['2026-12-07'],
    });
  });
});

describe('placementAfterRoutineEdit', () => {
  const usualTime = { startHour: 10, duration: 1 };

  it('places the occurrence at its usual time', () => {
    expect(
      placementAfterRoutineEdit({ previousDayKey: '2026-12-01', nextDayKey: '2026-12-01', usualTime, placement: null }),
    ).toEqual({ date: '2026-12-01', startHour: 10, duration: 1 });
  });

  it('follows a changed date when the occurrence was on its scheduled day', () => {
    expect(
      placementAfterRoutineEdit({
        previousDayKey: '2026-12-01',
        nextDayKey: '2026-12-02',
        usualTime,
        placement: { date: '2026-12-01', startHour: 14, duration: 1 },
      }),
    ).toEqual({ date: '2026-12-02', startHour: 10, duration: 1 });
  });

  it('keeps an occurrence that was moved to another day', () => {
    expect(
      placementAfterRoutineEdit({
        previousDayKey: '2026-12-01',
        nextDayKey: '2026-12-01',
        usualTime,
        placement: { date: '2026-12-03', startHour: 14, duration: 1 },
      }),
    ).toBeUndefined();
  });
});

describe('normalizeUsualTime', () => {
  it('accepts a slot inside the day and rejects anything else', () => {
    expect(normalizeUsualTime({ startHour: 9.5, duration: 1 })).toEqual({ startHour: 9.5, duration: 1 });
    expect(normalizeUsualTime({ startHour: 23.5, duration: 1 })).toBeNull();
    expect(normalizeUsualTime({ startHour: 9, duration: 0 })).toBeNull();
    expect(normalizeUsualTime(null)).toBeNull();
  });
});

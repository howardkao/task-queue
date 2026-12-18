import { describe, expect, it } from 'vitest';
import { activityMatchesPlacedTask, applyDailyPlanningChange, emptyDailyPlanningRecord, normalizeDayPlan } from './dailyPlanning.js';

describe('daily planning record', () => {
  it('keeps a separate revision for each real change and ignores a repeated save', () => {
    const initial = emptyDailyPlanningRecord('user', 'household', '2026-09-30');
    const plan = { note: 'Interview practice', activities: [{ id: 'practice', title: 'Voice drill', startMinute: 900, durationMinutes: 30 }] };
    const first = applyDailyPlanningChange(initial, { kind: 'plan', value: plan }, 'app', '2026-09-30T03:00:00.000Z');
    const repeated = applyDailyPlanningChange(first, { kind: 'plan', value: plan }, 'mcp', '2026-09-30T03:01:00.000Z');
    const revised = applyDailyPlanningChange(first, { kind: 'plan', value: { ...plan, note: 'Practice if the drive happens' } }, 'mcp', '2026-09-30T03:02:00.000Z');
    expect(first.version).toBe(1);
    expect(repeated).toBe(first);
    expect(revised.revisions.map((entry) => entry.plan?.note)).toEqual(['Interview practice', 'Practice if the drive happens']);
    expect(revised.version).toBe(2);
  });

  it('rejects impossible placement while allowing an unplaced activity', () => {
    expect(normalizeDayPlan({ note: '', activities: [{ id: 'a', title: 'Explore', startMinute: null, durationMinutes: null }] }).activities).toHaveLength(1);
    expect(() => normalizeDayPlan({ note: '', activities: [{ id: 'a', title: 'Late work', startMinute: 1430, durationMinutes: 30 }] })).toThrow('past midnight');
  });
});

it('preserves valid task links and omits invalid links', () => {
  const activity = { id: 'a', title: 'Read', startMinute: 600, durationMinutes: 30 };
  for (const taskId of ['', ' ', 'x'.repeat(101), undefined]) {
    expect(normalizeDayPlan({ note: '', activities: [{ ...activity, taskId }] }).activities[0]).toEqual(activity);
  }
  expect(normalizeDayPlan({ note: '', activities: [{ ...activity, taskId: 'task' }] }).activities[0]).toEqual({ ...activity, taskId: 'task' });
});

it('dedupes linked activities only when ID and placement agree, and unlinked by title', () => {
  const date = '2026-12-12';
  const activity = { id: 'a', title: 'Read', taskId: 'task', startMinute: 600, durationMinutes: 30 };
  const task = { id: 'task', title: 'Renamed', placement: { date, startHour: 10, duration: 0.5 } };
  expect(activityMatchesPlacedTask(activity, task, date)).toBe(true);
  expect(activityMatchesPlacedTask({ ...activity, startMinute: 601 }, task, date)).toBe(false);
  expect(activityMatchesPlacedTask({ ...activity, durationMinutes: 60 }, task, date)).toBe(false);
  expect(activityMatchesPlacedTask({ ...activity, startMinute: null }, task, date)).toBe(false);
  expect(activityMatchesPlacedTask(activity, { ...task, id: 'other', title: 'Read' }, date)).toBe(false);
  expect(activityMatchesPlacedTask({ ...activity, taskId: undefined }, { ...task, title: ' READ ' }, date)).toBe(true);
});

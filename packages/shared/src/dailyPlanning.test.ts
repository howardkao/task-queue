import { describe, expect, it } from 'vitest';
import { applyDailyPlanningChange, emptyDailyPlanningRecord, normalizeDayPlan } from './dailyPlanning.js';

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

import { decodePlacementOnDay } from './taskPlacement.js';
import type { RoutinePlacement } from './routine.js';

export interface PlannedActivity {
  id: string;
  title: string;
  taskId?: string;
  /** Minutes after local midnight. Null means chosen for the day but not placed yet. */
  startMinute: number | null;
  durationMinutes: number | null;
}

export interface DayPlan {
  note: string;
  activities: PlannedActivity[];
}

export interface DayRetro {
  summary: string;
  carryForward: string;
}

export interface DayRevision {
  version: number;
  kind: 'plan' | 'retro';
  source: 'app' | 'mcp';
  changedAt: string;
  plan?: DayPlan;
  retro?: DayRetro;
}

export interface DailyPlanningRecord {
  date: string;
  ownerUid: string;
  householdId: string;
  version: number;
  plan: DayPlan | null;
  retro: DayRetro | null;
  revisions: DayRevision[];
  updatedAt: string;
}

export function assertDayKey(date: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Date must be YYYY-MM-DD');
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error('Invalid calendar date');
  }
}

export function planningDayId(uid: string, date: string): string {
  assertDayKey(date);
  return `${uid}_${date}`;
}

export function normalizeDayPlan(input: DayPlan): DayPlan {
  const note = input.note.trim();
  if (note.length > 4000) throw new Error('Plan note is too long');
  if (!Array.isArray(input.activities) || input.activities.length > 30) {
    throw new Error('A day can contain at most 30 planned activities');
  }
  const seen = new Set<string>();
  const activities = input.activities.map((activity) => {
    const id = activity.id.trim();
    const title = activity.title.trim();
    if (!id || id.length > 100 || seen.has(id)) throw new Error('Activity IDs must be unique');
    seen.add(id);
    if (!title || title.length > 180) throw new Error('Activity title must be 1–180 characters');
    const startMinute = activity.startMinute;
    const durationMinutes = activity.durationMinutes;
    if (startMinute !== null && (!Number.isInteger(startMinute) || startMinute < 0 || startMinute >= 1440)) {
      throw new Error('Activity start must be a minute within the day');
    }
    if (durationMinutes !== null && (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 720)) {
      throw new Error('Activity duration must be 5–720 minutes');
    }
    if (startMinute !== null && durationMinutes === null) {
      throw new Error('A placed activity needs a duration');
    }
    if (startMinute !== null && durationMinutes !== null && startMinute + durationMinutes > 1440) {
      throw new Error('Activity cannot extend past midnight');
    }
    return { id, title, startMinute, durationMinutes,
      ...(typeof activity.taskId === 'string' && activity.taskId.trim() && activity.taskId.length <= 100
        ? { taskId: activity.taskId } : {}),
    };
  });
  return { note, activities };
}

export function normalizeDayRetro(input: DayRetro): DayRetro {
  const summary = input.summary.trim();
  const carryForward = input.carryForward.trim();
  if (summary.length > 4000 || carryForward.length > 2000) {
    throw new Error('Retrospective text is too long');
  }
  return { summary, carryForward };
}

export function emptyDailyPlanningRecord(
  ownerUid: string,
  householdId: string,
  date: string,
): DailyPlanningRecord {
  assertDayKey(date);
  return { date, ownerUid, householdId, version: 0, plan: null, retro: null, revisions: [], updatedAt: '' };
}

export function applyDailyPlanningChange(
  current: DailyPlanningRecord,
  change: { kind: 'plan'; value: DayPlan } | { kind: 'retro'; value: DayRetro },
  source: DayRevision['source'],
  changedAt: string,
): DailyPlanningRecord {
  const value = change.kind === 'plan' ? normalizeDayPlan(change.value) : normalizeDayRetro(change.value);
  const previous = change.kind === 'plan' ? current.plan : current.retro;
  if (JSON.stringify(previous) === JSON.stringify(value)) return current;
  const version = current.version + 1;
  const revision: DayRevision = change.kind === 'plan'
    ? { version, kind: 'plan', source, changedAt, plan: value as DayPlan }
    : { version, kind: 'retro', source, changedAt, retro: value as DayRetro };
  return {
    ...current,
    version,
    plan: change.kind === 'plan' ? value as DayPlan : current.plan,
    retro: change.kind === 'retro' ? value as DayRetro : current.retro,
    revisions: [...current.revisions, revision],
    updatedAt: changedAt,
  };
}

/** Whether a placed task represents this activity in the day timeline. */
export function activityMatchesPlacedTask(
  activity: PlannedActivity,
  task: { id: string; title: string; placement?: RoutinePlacement | null },
  date: string,
): boolean {
  const placement = decodePlacementOnDay(task.placement, date);
  if (!placement) return false;
  if (!activity.taskId) return activity.title.trim().toLowerCase() === task.title.trim().toLowerCase();
  return activity.taskId === task.id && !placement.allDay &&
    activity.startMinute === Math.round(placement.startHour * 60) &&
    activity.durationMinutes === Math.round(placement.duration * 60);
}

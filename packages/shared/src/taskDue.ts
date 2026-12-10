import { deadlineDayKey } from './routine.js';

const MS_PER_DAY = 86_400_000;

export function getTaskDueInfo(deadline: string | null | undefined, todayKey: string) {
  const dayKey = deadlineDayKey(deadline);
  if (!dayKey) return null;

  const day = new Date(`${dayKey}T00:00:00Z`);
  const today = Date.parse(`${todayKey}T00:00:00Z`);
  if (!Number.isFinite(day.getTime()) || !Number.isFinite(today) || day.toISOString().slice(0, 10) !== dayKey) return null;

  // Compare calendar days, so daylight saving transitions don't affect the tier.
  const daysUntilDue = (day.getTime() - today) / MS_PER_DAY;
  if (daysUntilDue < 0) return { daysUntilDue, status: 'overdue', prefix: 'Overdue · ' } as const;
  if (daysUntilDue <= 7) {
    const prefix = daysUntilDue === 0 ? 'Today · ' : daysUntilDue === 1 ? 'Tomorrow · ' : '';
    return { daysUntilDue, status: 'due', prefix } as const;
  }
  return { daysUntilDue, status: 'later', prefix: '' } as const;
}

export function sortTasksByDueTier<T>(
  tasks: readonly T[],
  getDueInfo: (task: T) => ReturnType<typeof getTaskDueInfo>,
): T[] {
  return tasks.map((task) => {
    const due = getDueInfo(task);
    return { task, rank: due && due.status !== 'later' ? due.daysUntilDue : 8 };
  }).sort((a, b) => a.rank - b.rank).map(({ task }) => task);
}

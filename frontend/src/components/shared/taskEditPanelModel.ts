import type { Task, RecurrenceRule, Classification, Priority, TaskSize, UsualTime } from '../../types';

export const ALL_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export const DAY_LABELS: Record<string, string> = {
  mon: 'M',
  tue: 'T',
  wed: 'W',
  thu: 'Th',
  fri: 'F',
  sat: 'Sa',
  sun: 'Su',
};

export type RecurrenceMode = '' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'periodically' | 'custom';

const INDEX_TO_DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function normalizeRecurrence(rec: RecurrenceRule | null): RecurrenceRule | null {
  if (!rec) return null;

  switch (rec.freq) {
    case 'weekly':
      return rec.days && rec.days.length > 0
        ? { freq: 'weekly', days: [...rec.days] }
        : { freq: 'weekly' };
    case 'monthly':
      return { freq: 'monthly' };
    case 'yearly':
      return { freq: 'yearly' };
    case 'periodically':
      return {
        freq: 'periodically',
        interval: rec.interval || 1,
        periodUnit: rec.periodUnit || 'days',
      };
    case 'custom': {
      const normalized: RecurrenceRule = {
        freq: 'custom',
        customUnit: rec.customUnit || 'weekly',
        interval: rec.interval || 1,
      };
      if ((rec.customUnit || 'weekly') === 'weekly' && rec.days && rec.days.length > 0) {
        normalized.days = [...rec.days];
      }
      return normalized;
    }
    case 'daily':
    default:
      return { freq: 'daily' };
  }
}

export function recurrenceEquals(a: RecurrenceRule | null, b: RecurrenceRule | null): boolean {
  return JSON.stringify(normalizeRecurrence(a)) === JSON.stringify(normalizeRecurrence(b));
}

export function dayOfWeekFromDate(dateStr: string): string {
  try {
    return INDEX_TO_DAY[new Date(dateStr + 'T12:00:00').getDay()];
  } catch {
    return 'mon';
  }
}

export function recurrenceToMode(rec: RecurrenceRule | null): RecurrenceMode {
  const normalized = normalizeRecurrence(rec);
  if (!normalized) return '';
  return normalized.freq as RecurrenceMode;
}

export function parseDeadline(deadline: string | null): { date: string; time: string } {
  if (!deadline) return { date: '', time: '' };
  const s = deadline.trim();

  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return { date: s, time: '' };
  }

  const utcMidnight = /^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.000)?Z$/.exec(s);
  if (utcMidnight) {
    return { date: utcMidnight[1], time: '' };
  }

  try {
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return { date: '', time: '' };
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const date = `${y}-${m}-${day}`;
    const h = d.getHours();
    const min = d.getMinutes();
    const sec = d.getSeconds();
    const ms = d.getMilliseconds();
    if (h === 0 && min === 0 && sec === 0 && ms === 0) {
      return { date, time: '' };
    }
    const time = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    return { date, time };
  } catch {
    return { date: '', time: '' };
  }
}

export interface EditableTaskState {
  title: string;
  notes: string;
  /** @deprecated Use vital + size instead. */
  classification: Classification;
  /** @deprecated Use vital instead. */
  priority: Priority;
  /** @deprecated Use investmentId instead. */
  projectId: string | null;
  deadline: string | null;
  recurrence: RecurrenceRule | null;
  usualTime: UsualTime | null;
  responsibleUids: string[];
  excludeFromFamily: boolean;
  familyPinned: boolean;
  // v2 fields
  vital: boolean | null;
  size: TaskSize | null;
  investmentId: string | null;
  initiativeId: string | null;
}

export function buildEditableState(task: Task): EditableTaskState {
  const { date, time } = parseDeadline(task.deadline);
  const deadlineStr = date ? (time ? `${date}T${time}` : date) : null;
  const recurrence = normalizeRecurrence(task.recurrence);
  return {
    title: task.title,
    notes: task.notes,
    classification: task.classification,
    priority: task.priority || 'low',
    projectId: task.projectId || null,
    deadline: deadlineStr,
    recurrence,
    usualTime: task.usualTime ?? null,
    responsibleUids: task.responsibleUids,
    excludeFromFamily: task.excludeFromFamily,
    familyPinned: task.familyPinned,
    vital: task.vital,
    size: task.size,
    investmentId: task.investmentId,
    initiativeId: task.initiativeId,
  };
}

export const USUAL_DURATION_OPTIONS_MIN = [15, 30, 45, 60, 90, 120, 180] as const;

/** 'HH:MM' for a time input, or '' when there is no usual time. */
export function usualStartToInput(usualTime: UsualTime | null | undefined): string {
  if (!usualTime) return '';
  const totalMin = Math.round(usualTime.startHour * 60);
  return `${String(Math.floor(totalMin / 60)).padStart(2, '0')}:${String(totalMin % 60).padStart(2, '0')}`;
}

export function inputsToUsualTime(start: string, durationMin: number): UsualTime | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(start);
  if (!m) return null;
  const startHour = Number(m[1]) + Number(m[2]) / 60;
  const duration = durationMin / 60;
  if (startHour < 0 || startHour >= 24 || duration <= 0) return null;
  return { startHour, duration: Math.min(duration, 24 - startHour) };
}

export function usualTimeEquals(a: UsualTime | null, b: UsualTime | null): boolean {
  if (!a || !b) return a === b;
  return a.startHour === b.startHour && a.duration === b.duration;
}

export function formatUsualDuration(min: number): string {
  if (min < 60) return `${min} min`;
  const h = min / 60;
  return `${h} hr`;
}

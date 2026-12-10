import {
  applyDailyPlanningChange,
  emptyDailyPlanningRecord,
  planningDayId,
  type DailyPlanningRecord,
  type DayPlan,
  type DayRetro,
} from '@task-queue/shared';
import { db, OWNER_UID } from './firestore.js';

async function householdId(): Promise<string> {
  const user = await db.collection('users').doc(OWNER_UID).get();
  const id = user.data()?.householdId;
  if (typeof id !== 'string' || !id) throw new Error('Owner household is not configured');
  return id;
}

function fromData(data: FirebaseFirestore.DocumentData): DailyPlanningRecord {
  return {
    date: data.date,
    ownerUid: data.ownerUid,
    householdId: data.householdId,
    version: data.version ?? 0,
    plan: data.plan ?? null,
    retro: data.retro ?? null,
    revisions: data.revisions ?? [],
    updatedAt: data.updatedAt ?? '',
  };
}

export async function getDailyPlanningRecord(date: string): Promise<DailyPlanningRecord> {
  const id = await householdId();
  const snapshot = await db.collection('planningDays').doc(planningDayId(OWNER_UID, date)).get();
  return snapshot.exists ? fromData(snapshot.data()!) : emptyDailyPlanningRecord(OWNER_UID, id, date);
}

export async function getPrivateDayNotes(date: string) {
  planningDayId(OWNER_UID, date);
  const snapshot = await db.collection('dayNotes').doc(OWNER_UID).collection('entries')
    .where('date', '==', date).get();
  const entries = snapshot.docs.map(doc => doc.data()).sort((a, b) =>
    a.at.seconds - b.at.seconds || a.at.nanoseconds - b.at.nanoseconds,
  );
  return {
    label: 'Private day notes, not part of the shareable record',
    entries: entries.map(({ at, kind, text, taskId }) => ({
      at: at.toDate().toISOString(),
      kind,
      text,
      ...(taskId === undefined ? {} : { taskId }),
    })),
  };
}

async function saveChange(
  date: string,
  change: { kind: 'plan'; value: DayPlan } | { kind: 'retro'; value: DayRetro },
  expectedVersion: number,
): Promise<DailyPlanningRecord> {
  const id = await householdId();
  const ref = db.collection('planningDays').doc(planningDayId(OWNER_UID, date));
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists
      ? fromData(snapshot.data()!)
      : emptyDailyPlanningRecord(OWNER_UID, id, date);
    if (current.ownerUid !== OWNER_UID || current.householdId !== id || current.date !== date) {
      throw new Error('Planning record ownership mismatch');
    }
    if (current.version !== expectedVersion) {
      throw new Error('This day changed elsewhere. Read it again before saving.');
    }
    const next = applyDailyPlanningChange(current, change, 'mcp', new Date().toISOString());
    if (next !== current) transaction.set(ref, next);
    return next;
  });
}

export function saveDayPlan(date: string, plan: DayPlan, expectedVersion: number): Promise<DailyPlanningRecord> {
  return saveChange(date, { kind: 'plan', value: plan }, expectedVersion);
}

export function saveDayRetro(date: string, retro: DayRetro, expectedVersion: number): Promise<DailyPlanningRecord> {
  return saveChange(date, { kind: 'retro', value: retro }, expectedVersion);
}

export async function getDayCalendarContext(date: string): Promise<{
  calendarEvents: Array<{ title: string; start: string; end: string; busy: boolean; calendarName: string }>;
  placedTasks: Array<{ id: string; title: string; startHour: number; duration: number }>;
  note: string;
}> {
  planningDayId(OWNER_UID, date);
  const [calendarEvents, tasks] = await Promise.all([
    getDayCalendarEvents(date),
    db.collection('tasks').where('householdId', '==', await householdId()).get(),
  ]);
  const placedTasks = tasks.docs.flatMap((snapshot) => {
    const task = snapshot.data();
    if (task.status !== 'active' || task.placement?.date !== date) return [];
    const responsible = Array.isArray(task.responsibleUids) ? task.responsibleUids : task.assigneeUids;
    if (Array.isArray(responsible) && responsible.length > 0 && !responsible.includes(OWNER_UID)) return [];
    return [{
      id: snapshot.id,
      title: String(task.title ?? ''),
      startHour: Number(task.placement.startHour),
      duration: Number(task.placement.duration),
    }];
  });
  return {
    calendarEvents,
    placedTasks: placedTasks.sort((a, b) => a.startHour - b.startHour),
    note: 'Calendar events are a cached mirror refreshed when Task Queue syncs; verify unusual or recent changes in the calendar.',
  };
}

export async function getDayCalendarEvents(date: string): Promise<Array<{
  title: string; start: string; end: string; busy: boolean; calendarName: string;
}>> {
  planningDayId(OWNER_UID, date);
  const start = new Date(`${date}T00:00:00`);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const events = await db.collection('calendarMirrorEvents')
    .where('ownerUid', '==', OWNER_UID)
    .where('start', '<', end.toISOString())
    .orderBy('start')
    .get();
  const calendarEvents = events.docs.flatMap((snapshot) => {
    const event = snapshot.data();
    if (typeof event.start !== 'string' || typeof event.end !== 'string') return [];
    const eventStart = new Date(event.start);
    const eventEnd = new Date(event.end);
    if (eventEnd <= start || eventStart >= end) return [];
    return [{
      title: String(event.title ?? ''),
      start: event.start,
      end: event.end,
      busy: event.busy !== false,
      calendarName: String(event.calendarName ?? ''),
    }];
  });
  return calendarEvents.sort((a, b) => a.start.localeCompare(b.start));
}

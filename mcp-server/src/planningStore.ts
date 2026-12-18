import { ConflictError, type PlanningStore, type TaskLike } from '@task-queue/mcp-core';
import {
  decodeTaskTriage,
  normalizeUsualTime,
  planningDayId,
  type DailyPlanningRecord,
} from '@task-queue/shared';
import { db, OWNER_UID, FieldValue, Timestamp } from './firestore.js';

async function getOwnerHouseholdId(): Promise<string> {
  const user = await db.collection('users').doc(OWNER_UID).get();
  const id = user.data()?.householdId;
  if (typeof id !== 'string' || !id) throw new Error('Owner household is not configured');
  return id;
}

function planningDayRef(date: string) {
  return db.collection('planningDays').doc(planningDayId(OWNER_UID, date));
}

function snapshotToken(snapshot: FirebaseFirestore.DocumentSnapshot): string | null {
  if (!snapshot.exists) return null;
  const updateTime = snapshot.updateTime!;
  return `${updateTime.seconds}:${updateTime.nanoseconds}`;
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

export const planningStore: PlanningStore = {
  getOwnerHouseholdId,

  async getPlanningDay(date) {
    const snapshot = await planningDayRef(date).get();
    const data = snapshot.data();
    return { record: data ? fromData(data) : null, token: snapshotToken(snapshot) };
  },

  async savePlanningDay(date, next, token) {
    const ref = planningDayRef(date);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (snapshotToken(snapshot) !== token) throw new ConflictError();
      transaction.set(ref, next);
    });
  },

  async getTask(id) {
    const snapshot = await db.collection('tasks').doc(id).get();
    const data = snapshot.data();
    return { task: data ? { ...data, id } as TaskLike : null, token: snapshotToken(snapshot) };
  },

  async updateTaskPlacement(id, placement, token) {
    const ref = db.collection('tasks').doc(id);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists || snapshotToken(snapshot) !== token) throw new ConflictError();
      transaction.update(ref, { placement, updatedAt: FieldValue.serverTimestamp() });
    });
  },

  async listActiveHouseholdTasks() {
    const snapshot = await db.collection('tasks')
      .where('householdId', '==', await getOwnerHouseholdId())
      .where('status', '==', 'active')
      .get();
    return snapshot.docs.map((doc) => {
      const task = doc.data();
      const { vital } = decodeTaskTriage(task);
      return {
        id: doc.id,
        title: String(task.title ?? ''),
        status: task.status,
        vital,
        deadline: task.deadline instanceof Timestamp
          ? task.deadline.toDate().toISOString()
          : typeof task.deadline === 'string' ? task.deadline : null,
        recurrence: task.recurrence,
        placement: task.placement,
        usualTime: normalizeUsualTime(task.usualTime),
        responsibleUids: task.responsibleUids,
        assigneeUids: task.assigneeUids,
        ownerUid: task.ownerUid,
      };
    });
  },

  async listCalendarEvents(ownerUid, rangeStartIso, rangeEndIso) {
    const snapshot = await db.collection('calendarMirrorEvents')
      .where('ownerUid', '==', ownerUid)
      .where('start', '<', rangeEndIso)
      .orderBy('start')
      .get();
    const start = Date.parse(rangeStartIso);
    const end = Date.parse(rangeEndIso);
    return snapshot.docs.flatMap((doc) => {
      const event = doc.data();
      if (typeof event.start !== 'string' || typeof event.end !== 'string') return [];
      if (!(Date.parse(event.end) > start && Date.parse(event.start) < end)) return [];
      return [{
        title: String(event.title ?? ''),
        start: event.start,
        end: event.end,
        busy: event.busy !== false,
        calendarName: String(event.calendarName ?? ''),
      }];
    });
  },

  async listDayNotes(ownerUid, date) {
    const snapshot = await db.collection('dayNotes').doc(ownerUid).collection('entries')
      .where('date', '==', date).get();
    const entries = snapshot.docs.map(doc => doc.data()).sort((a, b) =>
      a.at.seconds - b.at.seconds || a.at.nanoseconds - b.at.nanoseconds,
    );
    return entries.map(({ at, kind, text, taskId }) => ({
      atIso: at.toDate().toISOString(),
      kind,
      text,
      ...(taskId === undefined ? {} : { taskId }),
    }));
  },
};

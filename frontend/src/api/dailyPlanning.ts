import {
  doc,
  getDoc,
  runTransaction,
  type DocumentData,
} from 'firebase/firestore';
import {
  applyDailyPlanningChange,
  emptyDailyPlanningRecord,
  planningDayId,
  type DailyPlanningRecord,
  type DayPlan,
  type DayRetro,
} from '@task-queue/shared';
import { auth, db } from '../firebase';
import { ensureUserHousehold } from './household';

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required');
  return uid;
}

function recordFromData(data: DocumentData): DailyPlanningRecord {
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
  const uid = requireUid();
  const householdId = await ensureUserHousehold(uid);
  const ref = doc(db, 'planningDays', planningDayId(uid, date));
  const snapshot = await getDoc(ref);
  return snapshot.exists() ? recordFromData(snapshot.data()) : emptyDailyPlanningRecord(uid, householdId, date);
}

async function saveChange(
  date: string,
  change: { kind: 'plan'; value: DayPlan } | { kind: 'retro'; value: DayRetro },
  expectedVersion: number,
): Promise<DailyPlanningRecord> {
  const uid = requireUid();
  const householdId = await ensureUserHousehold(uid);
  const ref = doc(db, 'planningDays', planningDayId(uid, date));
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists()
      ? recordFromData(snapshot.data())
      : emptyDailyPlanningRecord(uid, householdId, date);
    if (current.ownerUid !== uid || current.householdId !== householdId || current.date !== date) {
      throw new Error('Planning record ownership mismatch');
    }
    if (current.version !== expectedVersion) {
      throw new Error('This day changed elsewhere. Refresh it before saving.');
    }
    const next = applyDailyPlanningChange(current, change, 'app', new Date().toISOString());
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

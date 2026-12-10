import {
  collection,
  doc,
  addDoc,
  getDocs,
  getDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  Timestamp,
  serverTimestamp,
  increment,
  writeBatch,
  runTransaction,
  type DocumentData,
  type QueryConstraint,
} from 'firebase/firestore';
import {
  calculateNextOccurrence,
  dayKeyToDeadline,
  deadlineDayKey,
  decodePlacementOnDay,
  decodeTaskTriage,
  isRoutineRule,
  localDayKey,
  nextOccurrenceDayKey,
  normalizeUsualTime,
  ORDERED_CLASSIFICATIONS,
  placementAfterRoutineEdit,
  rollRoutineForward,
  routinePlacement,
  skipRoutineOnDay,
  sortTasksForList,
} from '@task-queue/shared';
import { auth, db } from '../firebase';
import type { Task, Classification, TaskSize, RecurrenceRule, FirestoreTimestampLike, UsualTime } from '../types';
import { addLogEntry } from './activityLog';
import { firestoreTimeToMs } from '../lib/firestoreTime';
import { ensureUserHousehold } from './household';
import { getTaskCreatorUid, getTaskResponsibleUids, isSharedTask } from '../taskPolicy';

const tasksRef = collection(db, 'tasks');
const investmentsRef = collection(db, 'investments');

function requireUser() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required');
  }
  return user;
}

export function getMeSortOrder(task: Task, uid: string): number {
  const v = task.sortOrderByAssignee[uid];
  if (typeof v === 'number') return v;
  return task.sortOrder || 0;
}

function toTask(id: string, data: DocumentData): Task {
  const creatorUid = (data.creatorUid as string | undefined) || (data.ownerUid as string | undefined);
  const responsibleUids =
    Array.isArray(data.responsibleUids)
      ? [...data.responsibleUids]
      : Array.isArray(data.assigneeUids)
        ? [...data.assigneeUids]
        : creatorUid
          ? [creatorUid]
          : [];
  const sortBase = typeof data.sortOrder === 'number' ? data.sortOrder : 0;
  const rawBy = data.sortOrderByAssignee;
  const sortOrderByAssignee: Record<string, number> =
    rawBy && typeof rawBy === 'object' && !Array.isArray(rawBy)
      ? Object.fromEntries(
          Object.entries(rawBy).filter(([, v]) => typeof v === 'number') as [string, number][],
        )
      : {};
  const rawPrivatePlacement = data.privatePlacementByUser;
  const privatePlacementByUser: Task['privatePlacementByUser'] =
    rawPrivatePlacement && typeof rawPrivatePlacement === 'object' && !Array.isArray(rawPrivatePlacement)
      ? Object.fromEntries(
          Object.entries(rawPrivatePlacement)
            .filter(([, value]) => value && typeof value === 'object' && !Array.isArray(value))
            .map(([uid, value]) => {
              const entry = value as Record<string, unknown>;
              return [
                uid,
                {
                  afterSharedTaskId: typeof entry.afterSharedTaskId === 'string' ? entry.afterSharedTaskId : null,
                  beforeSharedTaskId: typeof entry.beforeSharedTaskId === 'string' ? entry.beforeSharedTaskId : null,
                  order: typeof entry.order === 'number' ? entry.order : 0,
                },
              ];
            }),
        )
      : {};
  const sortOrderFamily = typeof data.sortOrderFamily === 'number' ? data.sortOrderFamily : sortBase;

  // v2 fields — derive from old fields if not yet migrated
  const classification = data.classification || 'unclassified';
  const { size, vital } = decodeTaskTriage(data);
  const investmentId: string | null = data.investmentId !== undefined ? (data.investmentId || null) : (data.projectId || null);
  const initiativeId: string | null = data.initiativeId || null;

  return {
    id,
    title: data.title || '',
    notes: data.notes || '',
    classification,
    status: data.status || 'active',
    priority: data.priority || 'low',
    deadline: data.deadline ? (data.deadline.toDate ? data.deadline.toDate().toISOString() : data.deadline) : null,
    recurrence: data.recurrence || null,
    projectId: data.projectId || null,
    sortOrder: sortBase,
    sortOrderFamily,
    sortOrderByAssignee,
    placement: data.placement || null,
    usualTime: normalizeUsualTime(data.usualTime),
    skippedOccurrences: Array.isArray(data.skippedOccurrences)
      ? data.skippedOccurrences.filter((d: unknown): d is string => typeof d === 'string')
      : [],
    completedAt: data.completedAt || null,
    lastOccurrenceCompletedAt: data.lastOccurrenceCompletedAt || null,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    creatorUid,
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : undefined,
    householdId: data.householdId ?? null,
    responsibleUids,
    assigneeUids: Array.isArray(data.assigneeUids) ? [...data.assigneeUids] : [],
    privatePlacementByUser,
    excludeFromFamily: data.excludeFromFamily === true,
    familyPinned: data.familyPinned === true,
    vital,
    inboxDeferCount: typeof data.inboxDeferCount === 'number' ? data.inboxDeferCount : 0,
    size,
    investmentId,
    initiativeId,
  };
}

type NewTask = {
  title: string;
  notes?: string;
  classification?: Classification;
  priority?: 'high' | 'med' | 'low';
  deadline?: string;
  projectId?: string;
  recurrence?: RecurrenceRule | null;
  lastOccurrenceCompletedAt?: FirestoreTimestampLike | null;
  usualTime?: UsualTime | null;
  placement?: Task['placement'];
  skippedOccurrences?: string[];
  assigneeUids?: string[];
  excludeFromFamily?: boolean;
  familyPinned?: boolean;
  // v2 fields
  vital?: boolean | null;
  size?: TaskSize | null;
  investmentId?: string | null;
  initiativeId?: string | null;
};

async function prepareNewTask(
  data: NewTask,
  uid: string,
  householdId: string,
  getInvestment: (id: string) => Promise<{ familyVisible: boolean } | undefined>,
  { successor = false }: { successor?: boolean } = {},
): Promise<DocumentData> {
  // Derive v1 classification from v2 size for backward compat
  const SIZE_TO_CLASSIFICATION: Record<string, Classification> = { L: 'boulder', M: 'rock', S: 'pebble' };
  const classification = data.classification || (data.size ? SIZE_TO_CLASSIFICATION[data.size] : 'unclassified');
  const sortOrder = await getTopSortOrder(classification, uid, householdId);
  const sortOrderFamily = await getTopSortOrderFamily(classification, householdId);

  // Derive v2 fields from v1 if not provided — default null (inbox) unless priority forces vital
  const vital: boolean | null =
    data.vital === true ? true
    : data.vital === false ? false
    : data.vital === null ? null
    : (data.priority === 'high' ? true : null);
  const classificationToSize: Partial<Record<Classification, 'L' | 'M' | 'S'>> = {
    boulder: 'L',
    rock: 'M',
    pebble: 'S',
  };
  const size = data.size !== undefined ? data.size : (data.classification ? (classificationToSize[data.classification] ?? null) : null);
  const investmentId = data.investmentId !== undefined ? (data.investmentId || null) : (data.projectId || null);
  const initiativeId = data.initiativeId || null;
  const investment = investmentId ? await getInvestment(investmentId) : undefined;
  const sharedTask = isSharedTask(
    {
      excludeFromFamily: data.excludeFromFamily === true,
      familyPinned: data.familyPinned === true,
    },
    investment,
  );
  const responsibleUids =
    data.assigneeUids !== undefined
      ? [...data.assigneeUids]
      : sharedTask
        ? []
        : [uid];

  // A recurring task's next occurrence keeps whoever was responsible for the last one.
  if (!successor && sharedTask && responsibleUids.some((responsibleUid) => responsibleUid !== uid)) {
    throw new Error('Shared task responsibility must be self-claimed');
  }

  if (!sharedTask && responsibleUids.length !== 1) {
    throw new Error('Private tasks belong only to the creator');
  }

  return {
    title: data.title.trim(),
    notes: data.notes || '',
    // v1 fields (backward compat)
    classification,
    status: 'active',
    priority: vital === true ? 'high' : (data.priority || 'low'),
    projectId: investmentId,
    // v2 fields
    vital,
    size,
    investmentId,
    initiativeId,
    // shared
    deadline: data.deadline ? Timestamp.fromDate(new Date(data.deadline)) : null,
    recurrence: data.recurrence || null,
    lastOccurrenceCompletedAt: data.lastOccurrenceCompletedAt || null,
    usualTime: normalizeUsualTime(data.usualTime),
    ...(data.placement ? { placement: data.placement } : {}),
    ...(data.skippedOccurrences?.length ? { skippedOccurrences: data.skippedOccurrences } : {}),
    creatorUid: uid,
    ownerUid: uid,
    householdId,
    responsibleUids,
    assigneeUids: responsibleUids,
    privatePlacementByUser: {},
    excludeFromFamily: data.excludeFromFamily === true,
    familyPinned: data.familyPinned === true,
    sortOrder,
    sortOrderFamily,
    sortOrderByAssignee: { [uid]: sortOrder },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function investmentVisibility(data: DocumentData | undefined) {
  return data && { familyVisible: data.familyVisible === true || data.visibility === 'shared' };
}

export async function createTask(data: NewTask): Promise<Task> {
  const user = requireUser();
  await ensureUserHousehold(user.uid);
  const householdId = (await getDoc(doc(db, 'users', user.uid))).data()?.householdId as string;
  const taskData = await prepareNewTask(data, user.uid, householdId, async (id) =>
    investmentVisibility((await getDoc(doc(investmentsRef, id))).data()),
  );
  const docRef = await addDoc(tasksRef, taskData);
  const task = toTask(docRef.id, { ...taskData, createdAt: Timestamp.now(), updatedAt: Timestamp.now() });

  logTaskCreation(task);
  return task;
}

function logTaskCreation(task: Task) {
  if (task.investmentId) {
    addLogEntry({
      projectId: task.investmentId,
      action: 'task_created',
      description: `Created task: "${task.title}"`,
      taskId: task.id,
    }).catch(() => {});
  }
}

export async function listTasks(filters?: {
  classification?: Classification;
  status?: string;
  projectId?: string;
}): Promise<Task[]> {
  const user = requireUser();
  await ensureUserHousehold(user.uid);
  const householdId = (await getDoc(doc(db, 'users', user.uid))).data()?.householdId as string;

  const constraints: QueryConstraint[] = [
    where('householdId', '==', householdId),
  ];

  if (filters?.status) {
    constraints.push(where('status', '==', filters.status));
  }

  const q = query(tasksRef, ...constraints);
  const snapshot = await getDocs(q);

  let tasks = snapshot.docs.map((d) => toTask(d.id, d.data()));

  if (filters?.classification) {
    tasks = tasks.filter((t) => t.classification === filters.classification);
  }
  if (filters?.projectId) {
    tasks = tasks.filter((t) => t.projectId === filters.projectId);
  }

  return sortTasksForList(tasks, (t) => firestoreTimeToMs(t.createdAt));
}

export async function getTask(id: string): Promise<Task> {
  requireUser();
  const d = await getDoc(doc(tasksRef, id));
  if (!d.exists()) throw new Error('Task not found');
  return toTask(d.id, d.data());
}

export async function updateTask(id: string, data: Partial<Task>): Promise<Task> {
  const user = requireUser();
  const currentTask = await getTask(id);
  const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };

  if (data.title !== undefined) updates.title = data.title;
  if (data.notes !== undefined) updates.notes = data.notes;
  if (data.classification !== undefined) {
    updates.classification = data.classification;
    if (ORDERED_CLASSIFICATIONS.has(data.classification) && data.sortOrder === undefined) {
      const user = requireUser();
      const householdId = (await getDoc(doc(db, 'users', user.uid))).data()?.householdId as string;
      updates.sortOrder = await getTopSortOrder(data.classification, user.uid, householdId);
      updates.sortOrderFamily = await getTopSortOrderFamily(data.classification, householdId);
      updates[`sortOrderByAssignee.${user.uid}`] = updates.sortOrder;
    }
  }
  if (data.status !== undefined) updates.status = data.status;
  if (data.priority !== undefined && data.priority !== null) updates.priority = data.priority;
  if (data.deadline !== undefined) {
    updates.deadline = data.deadline ? Timestamp.fromDate(new Date(data.deadline)) : null;
  }
  if (data.projectId !== undefined) updates.projectId = data.projectId;
  if (data.sortOrder !== undefined) updates.sortOrder = data.sortOrder;
  if (data.sortOrderFamily !== undefined) updates.sortOrderFamily = data.sortOrderFamily;
  if (data.placement !== undefined) updates.placement = data.placement;
  if (data.lastOccurrenceCompletedAt !== undefined) updates.lastOccurrenceCompletedAt = data.lastOccurrenceCompletedAt;
  if (data.recurrence !== undefined) {
    if (data.recurrence) {
      updates.recurrence = Object.fromEntries(
        Object.entries(data.recurrence).filter(([, v]) => v !== undefined),
      );
    } else {
      updates.recurrence = null;
    }
  }
  if (data.usualTime !== undefined) updates.usualTime = normalizeUsualTime(data.usualTime);
  if (data.placement === undefined && (data.usualTime !== undefined || data.deadline !== undefined || data.recurrence !== undefined)) {
    // A routine occurrence follows its usual slot when its time, date or rule changes,
    // unless it was moved to another day on purpose.
    const usualTime = data.usualTime !== undefined ? normalizeUsualTime(data.usualTime) : currentTask.usualTime ?? null;
    const recurrence = data.recurrence !== undefined ? data.recurrence : currentTask.recurrence;
    const deadline = data.deadline !== undefined ? data.deadline : currentTask.deadline;
    if (isRoutineRule(recurrence)) {
      const placement = placementAfterRoutineEdit({
        previousDayKey: deadlineDayKey(currentTask.deadline),
        nextDayKey: deadlineDayKey(deadline),
        usualTime,
        placement: currentTask.placement,
      });
      if (placement !== undefined) updates.placement = placement;
    }
  }
  const nextInvestmentId = data.investmentId !== undefined ? data.investmentId : currentTask.investmentId;
  const nextExcludeFromFamily = data.excludeFromFamily !== undefined ? data.excludeFromFamily : currentTask.excludeFromFamily;
  const nextFamilyPinned = data.familyPinned !== undefined ? data.familyPinned : currentTask.familyPinned;
  const currentInvestmentSnap = currentTask.investmentId ? await getDoc(doc(investmentsRef, currentTask.investmentId)) : null;
  const currentInvestment = currentInvestmentSnap?.exists()
    ? { familyVisible: currentInvestmentSnap.data().familyVisible === true || currentInvestmentSnap.data().visibility === 'shared' }
    : undefined;
  const nextInvestmentSnap = nextInvestmentId ? await getDoc(doc(investmentsRef, nextInvestmentId)) : null;
  const nextInvestment = nextInvestmentSnap?.exists()
    ? { familyVisible: nextInvestmentSnap.data().familyVisible === true || nextInvestmentSnap.data().visibility === 'shared' }
    : undefined;
  const wasShared = isSharedTask(currentTask, currentInvestment);
  const willBeShared = isSharedTask(
    { excludeFromFamily: nextExcludeFromFamily, familyPinned: nextFamilyPinned },
    nextInvestment,
  );

  const nextResponsibleUids =
    data.responsibleUids !== undefined
      ? [...data.responsibleUids]
      : data.assigneeUids !== undefined
        ? [...data.assigneeUids]
        : getTaskResponsibleUids(currentTask);

  if (willBeShared && nextResponsibleUids.some((uid) => uid !== user.uid)) {
    throw new Error('Shared task responsibility must be self-claimed');
  }

  if (data.responsibleUids !== undefined || data.assigneeUids !== undefined) {
    updates.responsibleUids = nextResponsibleUids;
    updates.assigneeUids = nextResponsibleUids;
  }
  if (data.privatePlacementByUser !== undefined) {
    updates.privatePlacementByUser = data.privatePlacementByUser;
  }
  if (data.excludeFromFamily !== undefined) {
    // Per policy: only the Creator can toggle excludeFromFamily
    if (getTaskCreatorUid(currentTask) !== user.uid) {
      throw new Error('Only the task creator can change sharing with family');
    }
    updates.excludeFromFamily = data.excludeFromFamily;
  }
  if (data.familyPinned !== undefined) updates.familyPinned = data.familyPinned;
  if (data.sortOrderByAssignee !== undefined) {
    updates.sortOrderByAssignee = data.sortOrderByAssignee;
  }

  // v2 fields
  if (data.vital !== undefined) {
    updates.vital = data.vital;
    // Keep v1 priority in sync
    updates.priority = data.vital === true ? 'high' : 'low';
  }
  if (data.size !== undefined) {
    updates.size = data.size;
    // Keep v1 classification in sync
    const SIZE_TO_CLASSIFICATION: Record<string, string> = { L: 'boulder', M: 'rock', S: 'pebble' };
    if (data.size && SIZE_TO_CLASSIFICATION[data.size]) {
      updates.classification = SIZE_TO_CLASSIFICATION[data.size];
    }
  }
  if (data.investmentId !== undefined) {
    updates.investmentId = data.investmentId;
    updates.projectId = data.investmentId; // Keep v1 in sync
  }
  if (data.initiativeId !== undefined) updates.initiativeId = data.initiativeId;

  if (wasShared !== willBeShared) {
    const resetResponsible = willBeShared ? [] : [getTaskCreatorUid(currentTask)];
    updates.responsibleUids = resetResponsible;
    updates.assigneeUids = resetResponsible;
    updates.privatePlacementByUser = {};
  }

  await updateDoc(doc(tasksRef, id), updates as any);
  return getTask(id);
}

export async function completeTask(id: string): Promise<{ changed: boolean; completed: Task; nextOccurrence: Task | null }> {
  const { uid } = requireUser();
  const ref = doc(tasksRef, id);
  const nextRef = doc(tasksRef);
  const now = Timestamp.now();
  const completedAt = now.toDate();
  const today = localDayKey(completedAt);
  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Task not found');
    const data = snap.data();
    const task = toTask(id, data);
    if (task.status === 'completed') {
      return { changed: false, completed: task, nextOccurrence: null };
    }

    const getInvestment = async (investmentId: string) =>
      investmentVisibility((await tx.get(doc(investmentsRef, investmentId))).data());
    const investment = task.investmentId ? await getInvestment(task.investmentId) : undefined;
    const implicitClaim = isSharedTask(task, investment) && getTaskResponsibleUids(task).length === 0;
    const completion = {
      status: 'completed',
      completedAt: now,
      ...(implicitClaim ? { responsibleUids: [uid], assigneeUids: [uid] } : {}),
    };

    let nextData: DocumentData | null = null;
    if (task.recurrence) {
      const householdId = (await tx.get(doc(db, 'users', uid))).data()?.householdId as string;
      const routine = nextRoutineOccurrence(task, today);
      const nextDeadline = routine
        ? dayKeyToDeadline(routine.dayKey)
        : calculateNextOccurrence(task.recurrence, task.deadline, completedAt);
      nextData = await prepareNewTask({
        title: task.title,
        notes: task.notes,
        classification: task.classification,
        priority: task.priority,
        deadline: nextDeadline || undefined,
        projectId: task.projectId || undefined,
        recurrence: task.recurrence,
        lastOccurrenceCompletedAt: now,
        usualTime: task.usualTime ?? null,
        ...(routine && task.usualTime
          ? {
              placement: routinePlacement(routine.dayKey, task.usualTime),
              skippedOccurrences: routine.skippedOccurrences,
            }
          : {}),
        assigneeUids: task.responsibleUids,
        excludeFromFamily: task.excludeFromFamily,
        familyPinned: task.familyPinned,
        vital: task.vital,
        size: task.size,
        investmentId: task.investmentId,
        initiativeId: task.initiativeId,
      }, uid, householdId, getInvestment, { successor: true });
      // The create rule requires the creator in the legacy assignee list, so add the
      // completer there. The canonical responsibility (responsibleUids) stays as it was.
      nextData.assigneeUids = [...new Set([...(nextData.assigneeUids as string[]), uid])];
    }

    tx.update(ref, { ...completion, updatedAt: serverTimestamp() });
    if (nextData) tx.set(nextRef, nextData);
    return {
      changed: true,
      completed: toTask(id, { ...data, ...completion, completedAt: completedAt.toISOString(), updatedAt: now }),
      nextOccurrence: nextData ? toTask(nextRef.id, { ...nextData, createdAt: now, updatedAt: now }) : null,
    };
  });

  const { completed, nextOccurrence } = result;
  const logProjectId = completed.investmentId || completed.projectId;
  if (result.changed && logProjectId) {
    addLogEntry({
      projectId: logProjectId,
      action: 'task_completed',
      description: `Completed task: "${completed.title}"`,
      taskId: id,
    }).catch(() => {});
  }
  if (nextOccurrence) logTaskCreation(nextOccurrence);
  return result;
}

const MAX_SKIPPED_OCCURRENCES = 50;

export function isRoutineTask(task: Task): boolean {
  return isRoutineRule(task.recurrence) && !!task.usualTime && !!deadlineDayKey(task.deadline);
}

/** Where a routine goes after this occurrence is completed: the next date on or after today. */
function nextRoutineOccurrence(task: Task, today: string): { dayKey: string; skippedOccurrences: string[] } | null {
  if (!isRoutineTask(task)) return null;
  const next = nextOccurrenceDayKey(task.recurrence, deadlineDayKey(task.deadline)!);
  if (!next) return null;
  const rolled = rollRoutineForward(task.recurrence, next, null, today);
  if (next < today && !rolled) throw new Error('Could not roll the routine forward to today.');
  const skipped = [...(task.skippedOccurrences ?? []), ...(rolled?.skipped ?? [])];
  return { dayKey: rolled?.dayKey ?? next, skippedOccurrences: skipped.slice(-MAX_SKIPPED_OCCURRENCES) };
}

/**
 * Routine occurrences whose day has passed without completion are skipped: each rolls
 * forward to its next date on or after today, at its usual time, and records the missed
 * dates. There is no backlog of missed sessions. Safe to call repeatedly and from more
 * than one device: each roll re-reads the task in a transaction.
 */
export async function rollRoutinesForward(tasks: Task[], today = localDayKey(new Date())): Promise<number> {
  requireUser();
  const due = tasks.filter((task) => {
    if (task.status !== 'active' || !isRoutineTask(task)) return false;
    return !!rollRoutineForward(task.recurrence, deadlineDayKey(task.deadline)!, task.placement?.date, today);
  });
  let rolled = 0;
  for (const candidate of due) {
    const ref = doc(tasksRef, candidate.id);
    const didRoll = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return false;
      const task = toTask(snap.id, snap.data());
      if (task.status !== 'active' || !isRoutineTask(task) || !task.usualTime) return false;
      const result = rollRoutineForward(task.recurrence, deadlineDayKey(task.deadline)!, task.placement?.date, today);
      if (!result) return false;
      const skipped = [...(task.skippedOccurrences ?? []), ...result.skipped].slice(-MAX_SKIPPED_OCCURRENCES);
      tx.update(ref, {
        deadline: Timestamp.fromDate(new Date(dayKeyToDeadline(result.dayKey))),
        placement: routinePlacement(result.dayKey, task.usualTime),
        skippedOccurrences: skipped,
        updatedAt: serverTimestamp(),
      });
      return true;
    });
    if (didRoll) rolled++;
  }
  return rolled;
}

/** Send back only the active occurrence still placed on the day the user saw. */
export async function sendTaskBackFromToday(id: string, today: string): Promise<boolean> {
  requireUser();
  const ref = doc(tasksRef, id);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return false;
    const task = toTask(snap.id, snap.data());
    if (task.status !== 'active' || !decodePlacementOnDay(task.placement, today)) return false;
    if (!isRoutineTask(task) || !task.usualTime) {
      tx.update(ref, { placement: null, updatedAt: serverTimestamp() });
      return true;
    }

    const result = skipRoutineOnDay(task.recurrence, deadlineDayKey(task.deadline)!, today);
    if (!result) throw new Error('Could not find the next routine occurrence.');
    const skipped = [...new Set([...(task.skippedOccurrences ?? []), ...result.skipped])];
    tx.update(ref, {
      deadline: Timestamp.fromDate(new Date(dayKeyToDeadline(result.dayKey))),
      placement: routinePlacement(result.dayKey, task.usualTime),
      skippedOccurrences: skipped.slice(-MAX_SKIPPED_OCCURRENCES),
      updatedAt: serverTimestamp(),
    });
    return true;
  });
}

export async function iceboxTask(id: string): Promise<Task> {
  requireUser();
  const task = await getTask(id);
  const result = await updateTask(id, { status: 'iceboxed' } as Partial<Task>);
  logIceboxedTask(task);
  return result;
}

function logIceboxedTask(task: Task): void {
  const logProjectId = task.investmentId || task.projectId;
  if (logProjectId) {
    addLogEntry({
      projectId: logProjectId,
      action: 'task_iceboxed',
      description: `Iceboxed task: "${task.title}"`,
      taskId: task.id,
    }).catch(() => {});
  }

}

export async function deleteTask(id: string): Promise<void> {
  requireUser();
  await deleteDoc(doc(tasksRef, id));
}

export type InboxDecision =
  | { action: 'triage'; vital: boolean; investmentId?: string }
  | { action: 'icebox' | 'next' | 'delete' };

export async function applyInboxDecision(task: Task, decision: InboxDecision): Promise<void> {
  if (decision.action === 'delete') return deleteTask(task.id);
  requireUser();
  // These decisions leave task responsibility, placement, and legacy fields intact.
  const ref = doc(tasksRef, task.id);
  if (decision.action === 'triage') {
    await updateDoc(ref, {
      vital: decision.vital,
      ...(decision.investmentId ? { investmentId: decision.investmentId } : {}),
      updatedAt: serverTimestamp(),
    });
  } else if (decision.action === 'icebox') {
    await updateDoc(ref, { status: 'iceboxed', updatedAt: serverTimestamp() });
    logIceboxedTask(task);
  } else {
    await updateDoc(ref, { inboxDeferCount: increment(1), updatedAt: serverTimestamp() });
  }
}

export type TaskReorderContext = 'me' | 'family';

export async function reorderPrivateTaskPlacements(
  order: Array<{
    id: string;
    afterSharedTaskId: string | null;
    beforeSharedTaskId: string | null;
    order: number;
  }>,
): Promise<void> {
  const user = requireUser();
  const batch = writeBatch(db);
  for (const item of order) {
    batch.update(doc(tasksRef, item.id), {
      [`privatePlacementByUser.${user.uid}`]: {
        afterSharedTaskId: item.afterSharedTaskId,
        beforeSharedTaskId: item.beforeSharedTaskId,
        order: item.order,
      },
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

export async function reorderTasks(
  order: Array<{ id: string; sortOrder: number }>,
  context: TaskReorderContext = 'me',
): Promise<void> {
  const user = requireUser();
  const batch = writeBatch(db);
  for (const item of order) {
    if (context === 'family') {
      batch.update(doc(tasksRef, item.id), {
        sortOrderFamily: item.sortOrder,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(doc(tasksRef, item.id), {
        sortOrder: item.sortOrder,
        [`sortOrderByAssignee.${user.uid}`]: item.sortOrder,
        updatedAt: serverTimestamp(),
      });
    }
  }
  await batch.commit();
}

async function getTopSortOrder(classification: string, uid: string, householdId: string): Promise<number> {
  try {
    const q = query(tasksRef, where('householdId', '==', householdId), where('status', '==', 'active'));
    const snapshot = await getDocs(q);
    const tasks = snapshot.docs
      .map((d) => toTask(d.id, d.data()))
      .filter((t) => t.classification === classification);
    if (tasks.length === 0) return 1000;
    tasks.sort((a, b) => getMeSortOrder(a, uid) - getMeSortOrder(b, uid));
    const minOrder = getMeSortOrder(tasks[0], uid);
    return minOrder - 1000;
  } catch {
    return -1000 + Math.random() * 100;
  }
}

async function getTopSortOrderFamily(classification: string, householdId: string): Promise<number> {
  try {
    const q = query(tasksRef, where('householdId', '==', householdId), where('status', '==', 'active'));
    const snapshot = await getDocs(q);
    const tasks = snapshot.docs
      .map((d) => toTask(d.id, d.data()))
      .filter((t) => t.classification === classification);
    if (tasks.length === 0) return 1000;
    tasks.sort((a, b) => (a.sortOrderFamily || 0) - (b.sortOrderFamily || 0));
    const minOrder = tasks[0].sortOrderFamily || 0;
    return minOrder - 1000;
  } catch {
    return -1000 + Math.random() * 100;
  }
}

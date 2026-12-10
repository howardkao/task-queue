import {
  calculateNextOccurrence,
  dayKeyToDeadline,
  deadlineDayKey,
  decodeTaskTriage,
  isRoutineRule,
  localDayKey,
  nextOccurrenceDayKey,
  normalizeUsualTime,
  ORDERED_CLASSIFICATIONS,
  placementAfterRoutineEdit,
  rollRoutineForward,
  sortTasksForList,
  type RecurrenceRule,
  type RoutinePlacement,
  type UsualTime,
} from '@task-queue/shared';
import { db, OWNER_UID, FieldValue, Timestamp } from './firestore.js';

const tasksRef = db.collection('tasks');
const logRef = db.collection('activityLog');

export type Classification = 'unclassified' | 'boulder' | 'rock' | 'pebble';
export type TaskSize = 'S' | 'M' | 'L';

export interface Task {
  id: string;
  title: string;
  notes: string;
  /** @deprecated Use vital + size instead. */
  classification: Classification;
  status: 'active' | 'completed' | 'iceboxed';
  /** @deprecated Use vital instead. */
  priority: 'high' | 'med' | 'low';
  deadline: string | null;
  recurrence: RecurrenceRule | null;
  placement: RoutinePlacement | null;
  usualTime: UsualTime | null;
  skippedOccurrences: string[];
  /** @deprecated Use investmentId instead. */
  projectId: string | null;
  sortOrder: number;
  sortOrderFamily: number;
  sortOrderByAssignee: Record<string, number>;
  completedAt: string | null;
  lastOccurrenceCompletedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  /** Canonical creator uid. */
  creatorUid?: string;
  /** Legacy field; mirrors creatorUid during migration. */
  ownerUid?: string;
  householdId?: string | null;
  /** Canonical responsible people for shared tasks. */
  responsibleUids: string[];
  /** Legacy field; mirrors responsibleUids during migration. */
  assigneeUids: string[];
  /**
   * Personal placement for private tasks inside Family investments.
   * Keyed by uid; value anchors the task between shared tasks.
   */
  privatePlacementByUser: Record<string, {
    afterSharedTaskId: string | null;
    beforeSharedTaskId: string | null;
    order: number;
  }>;
  /** When true, task stays off Family even if the investment is family-visible. */
  excludeFromFamily: boolean;
  /** Legacy field; deprecated by policy but kept for old data compatibility. */
  familyPinned: boolean;
  // v2 fields
  vital: boolean | null;
  inboxDeferCount: number;
  size: TaskSize | null;
  investmentId: string | null;
  initiativeId: string | null;
}

function tsToISO(ts: any): string | null {
  if (!ts) return null;
  if (ts.toDate) return ts.toDate().toISOString();
  if (ts._seconds !== undefined) return new Date(ts._seconds * 1000).toISOString();
  if (ts.seconds) return new Date(ts.seconds * 1000).toISOString();
  return null;
}

const investmentsRef = db.collection('investments');

function isInvestmentFamilyVisible(investmentData: any): boolean {
  return investmentData?.familyVisible === true || investmentData?.visibility === 'shared';
}

function isTaskShared(
  task: { excludeFromFamily: boolean; familyPinned: boolean },
  investmentFamilyVisible: boolean,
): boolean {
  if (task.excludeFromFamily) return false;
  if (investmentFamilyVisible) return true;
  return task.familyPinned === true;
}

function toTask(id: string, data: any): Task {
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
          Object.entries(rawBy).filter(([, value]) => typeof value === 'number') as [string, number][],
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
    placement: data.placement || null,
    usualTime: normalizeUsualTime(data.usualTime),
    skippedOccurrences: Array.isArray(data.skippedOccurrences)
      ? data.skippedOccurrences.filter((day: unknown): day is string => typeof day === 'string')
      : [],
    projectId: data.projectId || null,
    sortOrder: sortBase,
    sortOrderFamily: typeof data.sortOrderFamily === 'number' ? data.sortOrderFamily : sortBase,
    sortOrderByAssignee,
    completedAt: tsToISO(data.completedAt),
    lastOccurrenceCompletedAt: tsToISO(data.lastOccurrenceCompletedAt),
    createdAt: tsToISO(data.createdAt),
    updatedAt: tsToISO(data.updatedAt),
    creatorUid,
    ownerUid: creatorUid,
    householdId: data.householdId ?? null,
    responsibleUids,
    assigneeUids: responsibleUids,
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

async function getOwnerHouseholdId(): Promise<string> {
  const userSnap = await db.collection('users').doc(OWNER_UID).get();
  const householdId = userSnap.data()?.householdId;
  if (typeof householdId !== 'string' || householdId.length === 0) {
    throw new Error(`Owner ${OWNER_UID} is missing householdId`);
  }
  return householdId;
}

async function assertTaskInOwnerHousehold(id: string, data: FirebaseFirestore.DocumentData): Promise<void> {
  assertTaskHousehold(id, data, await getOwnerHouseholdId());
}

function assertTaskHousehold(id: string, data: FirebaseFirestore.DocumentData, householdId: string): void {
  if (data.householdId !== householdId) {
    throw new Error(`Task ${id} is outside owner household ${householdId}`);
  }
}

export async function listTasks(filters?: {
  classification?: string;
  status?: string;
  projectId?: string;
  staleThresholdDays?: number;
  // v2 filters
  vital?: boolean | null;
  size?: TaskSize;
  investmentId?: string | null;
  initiativeId?: string | null;
}): Promise<Task[]> {
  const householdId = await getOwnerHouseholdId();
  let q: FirebaseFirestore.Query = tasksRef.where('householdId', '==', householdId);

  if (filters?.status) {
    q = q.where('status', '==', filters.status);
  }

  const snapshot = await q.get();
  let tasks = snapshot.docs.map(d => toTask(d.id, d.data()));

  // v1 filters (backward compat)
  if (filters?.classification) {
    tasks = tasks.filter(t => t.classification === filters.classification);
  }
  if (filters?.projectId) {
    tasks = tasks.filter(t => t.projectId === filters.projectId);
  }
  if (filters?.staleThresholdDays) {
    const cutoff = Date.now() - filters.staleThresholdDays * 24 * 60 * 60 * 1000;
    tasks = tasks.filter(t => {
      if (!t.createdAt) return false;
      return new Date(t.createdAt).getTime() < cutoff;
    });
  }

  // v2 filters
  if (filters?.vital !== undefined) {
    tasks = tasks.filter(t => t.vital === filters.vital);
  }
  if (filters?.size !== undefined) {
    tasks = tasks.filter(t => t.size === filters.size);
  }
  if (filters?.investmentId !== undefined) {
    tasks = tasks.filter(t => t.investmentId === filters.investmentId);
  }
  if (filters?.initiativeId !== undefined) {
    tasks = tasks.filter(t => t.initiativeId === filters.initiativeId);
  }

  return sortTasksForList(tasks, (t) => (t.createdAt ? new Date(t.createdAt).getTime() : 0));
}

async function getTaskSnapshot(id: string) {
  const d = await tasksRef.doc(id).get();
  if (!d.exists) throw new Error('Task not found');
  const data = d.data();
  if (!data) throw new Error('Task data missing');
  await assertTaskInOwnerHousehold(d.id, data);
  return { snapshot: d, task: toTask(d.id, data) };
}

export async function getTask(id: string): Promise<Task> {
  return (await getTaskSnapshot(id)).task;
}

async function getTopSortOrder(classification: Classification): Promise<number> {
  try {
    const householdId = await getOwnerHouseholdId();
    const snapshot = await tasksRef
      .where('householdId', '==', householdId)
      .where('status', '==', 'active')
      .get();
    const tasks = snapshot.docs
      .map((doc) => toTask(doc.id, doc.data()))
      .filter((task) => task.classification === classification);

    if (tasks.length === 0) return 1000;

    tasks.sort((a, b) => a.sortOrder - b.sortOrder);
    const minOrder = tasks[0].sortOrder;
    return minOrder - 1000;
  } catch {
    return 500 + Math.random() * 100;
  }
}

async function getTopSortOrderFamily(classification: Classification): Promise<number> {
  try {
    const householdId = await getOwnerHouseholdId();
    const snapshot = await tasksRef
      .where('householdId', '==', householdId)
      .where('status', '==', 'active')
      .get();
    const tasks = snapshot.docs
      .map((doc) => toTask(doc.id, doc.data()))
      .filter((task) => task.classification === classification);

    if (tasks.length === 0) return 1000;

    tasks.sort((a, b) => a.sortOrderFamily - b.sortOrderFamily);
    const minOrder = tasks[0].sortOrderFamily;
    return minOrder - 1000;
  } catch {
    return 500 + Math.random() * 100;
  }
}

async function addLogEntry(entry: {
  projectId: string;
  action: string;
  description: string;
  taskId?: string;
}): Promise<void> {
  const householdId = await getOwnerHouseholdId();
  await logRef.add({
    ...entry,
    ownerUid: OWNER_UID,
    householdId,
    timestamp: FieldValue.serverTimestamp(),
  });
}

type NewTask = {
  title: string;
  notes?: string;
  classification?: string;
  priority?: string;
  deadline?: string;
  projectId?: string;
  recurrence?: RecurrenceRule | null;
  usualTime?: UsualTime | null;
  skippedOccurrences?: string[];
  lastOccurrenceCompletedAt?: any;
  excludeFromFamily?: boolean;
  familyPinned?: boolean;
  responsibleUids?: string[];
  // v2 fields
  vital?: boolean | null;
  size?: TaskSize | null;
  investmentId?: string | null;
  initiativeId?: string | null;
};

function routineDeadlineDayKey(usualTime: UsualTime | null, recurrence: RecurrenceRule | null, deadline: string | null): string | null {
  if (!usualTime) return null;
  if (!isRoutineRule(recurrence)) throw new Error('Usual time requires a date-based recurrence.');
  if (!deadline || Number.isNaN(Date.parse(deadline))) {
    throw new Error('Usual time requires a valid deadline.');
  }
  return deadlineDayKey(new Date(deadline).toISOString());
}

async function prepareNewTask(data: NewTask, context?: {
  householdId: string;
  getInvestmentVisibility: (id: string) => Promise<boolean>;
}): Promise<FirebaseFirestore.DocumentData> {
  const usualTime = data.usualTime ?? null;
  const recurrence = data.recurrence ?? null;
  const deadline = data.deadline ?? null;
  const placement = placementAfterRoutineEdit({
    previousDayKey: null,
    nextDayKey: routineDeadlineDayKey(usualTime, recurrence, deadline),
    usualTime,
    placement: null,
  });

  // Derive v1 classification from v2 size for backward compat
  const SIZE_TO_CLASSIFICATION: Record<string, Classification> = { L: 'boulder', M: 'rock', S: 'pebble' };
  const classification = (data.classification || (data.size ? SIZE_TO_CLASSIFICATION[data.size] : 'unclassified')) as Classification;
  const householdId = context?.householdId ?? await getOwnerHouseholdId();
  const sortOrder = await getTopSortOrder(classification);
  const sortOrderFamily = await getTopSortOrderFamily(classification);

  // Derive v2 fields from v1 if not provided — default null when untriaged
  const vital: boolean | null =
    data.vital === true ? true
    : data.vital === false ? false
    : data.vital === null ? null
    : (data.priority === 'high' ? true : null);
  const CLASSIFICATION_TO_SIZE_MAP: Record<string, TaskSize> = { boulder: 'L', rock: 'M', pebble: 'S' };
  const size: TaskSize | null = data.size !== undefined ? data.size : (CLASSIFICATION_TO_SIZE_MAP[classification] ?? null);
  const investmentId = data.investmentId !== undefined ? (data.investmentId || null) : (data.projectId || null);
  const initiativeId = data.initiativeId || null;
  const excludeFromFamily = data.excludeFromFamily === true;
  const familyPinned = data.familyPinned === true;

  // Determine if this task will be shared based on investment + flags
  const investmentFamilyVisible = investmentId
    ? context
      ? await context.getInvestmentVisibility(investmentId)
      : isInvestmentFamilyVisible((await investmentsRef.doc(investmentId).get()).data())
    : false;
  const shared = isTaskShared({ excludeFromFamily, familyPinned }, investmentFamilyVisible);

  // Per policy: shared tasks start with empty responsibleUids (Unassigned);
  // private tasks have the creator as the implicit responsible person.
  const responsibleUids =
    data.responsibleUids !== undefined
      ? [...data.responsibleUids]
      : shared
        ? []
        : [OWNER_UID];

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
    recurrence,
    ...(data.usualTime !== undefined ? { usualTime } : {}),
    ...(placement !== undefined ? { placement } : {}),
    ...(data.skippedOccurrences !== undefined ? { skippedOccurrences: data.skippedOccurrences } : {}),
    lastOccurrenceCompletedAt: data.lastOccurrenceCompletedAt || null,
    sortOrder,
    sortOrderFamily,
    sortOrderByAssignee: { [OWNER_UID]: sortOrder },
    creatorUid: OWNER_UID,
    ownerUid: OWNER_UID,
    householdId,
    responsibleUids,
    assigneeUids: responsibleUids,
    privatePlacementByUser: {},
    excludeFromFamily,
    familyPinned,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

function logTaskCreation(taskId: string, title: string, investmentId: string | null): void {
  if (investmentId) {
    addLogEntry({
      projectId: investmentId,
      action: 'task_created',
      description: `Created task: "${title}"`,
      taskId,
    }).catch(() => {});
  }
}

export async function createTask(data: NewTask): Promise<Task> {
  const taskData = await prepareNewTask(data);
  const ref = await tasksRef.add(taskData);
  logTaskCreation(ref.id, taskData.title, taskData.investmentId);
  return getTask(ref.id);
}

export async function updateTask(id: string, data: {
  title?: string;
  notes?: string;
  classification?: string;
  priority?: string;
  status?: string;
  deadline?: string | null;
  recurrence?: RecurrenceRule | null;
  usualTime?: UsualTime | null;
  placement?: RoutinePlacement | null;
  projectId?: string | null;
  sortOrder?: number;
  excludeFromFamily?: boolean;
  familyPinned?: boolean;
  responsibleUids?: string[];
  // v2 fields
  vital?: boolean | null;
  size?: TaskSize | null;
  investmentId?: string | null;
  initiativeId?: string | null;
}): Promise<Task> {
  const { snapshot, task: currentTask } = await getTaskSnapshot(id);
  const updates: any = { updatedAt: FieldValue.serverTimestamp() };
  const recurrence = data.recurrence === undefined ? currentTask.recurrence : data.recurrence;
  // Dropping the date-based recurrence ends the routine, so its usual time goes with it.
  const routineEnded = data.recurrence !== undefined && !isRoutineRule(recurrence) && data.usualTime === undefined;
  if (routineEnded && currentTask.usualTime) data = { ...data, usualTime: null };
  const usualTime = data.usualTime === undefined ? currentTask.usualTime : data.usualTime;
  const deadline = data.deadline === undefined ? currentTask.deadline : data.deadline;
  const scheduleEdit = data.usualTime !== undefined || data.recurrence !== undefined || data.deadline !== undefined;
  if (scheduleEdit) {
    const nextDayKey = routineDeadlineDayKey(usualTime, recurrence, deadline);
    if (data.placement === undefined) {
      const placement = placementAfterRoutineEdit({
        previousDayKey: deadlineDayKey(currentTask.deadline),
        nextDayKey,
        usualTime,
        placement: currentTask.placement,
      });
      if (placement !== undefined) updates.placement = placement;
    }
  }
  if (data.usualTime !== undefined) updates.usualTime = usualTime;
  if (data.recurrence !== undefined) updates.recurrence = recurrence;

  if (data.title !== undefined) updates.title = data.title;
  if (data.notes !== undefined) updates.notes = data.notes;
  if (data.classification !== undefined) {
    updates.classification = data.classification;
    if (ORDERED_CLASSIFICATIONS.has(data.classification) && data.sortOrder === undefined) {
      updates.sortOrder = await getTopSortOrder(data.classification as Classification);
      updates.sortOrderFamily = await getTopSortOrderFamily(data.classification as Classification);
      updates[`sortOrderByAssignee.${OWNER_UID}`] = updates.sortOrder;
    }
  }
  if (data.priority !== undefined && data.priority !== null) updates.priority = data.priority;
  if (data.status !== undefined) updates.status = data.status;
  if (data.deadline !== undefined) {
    updates.deadline = data.deadline ? Timestamp.fromDate(new Date(data.deadline)) : null;
  }
  if (data.projectId !== undefined) updates.projectId = data.projectId;
  if (data.sortOrder !== undefined) updates.sortOrder = data.sortOrder;
  if (data.placement !== undefined) updates.placement = data.placement;
  if ((data as any).lastOccurrenceCompletedAt !== undefined) updates.lastOccurrenceCompletedAt = (data as any).lastOccurrenceCompletedAt;
  if (data.excludeFromFamily !== undefined) updates.excludeFromFamily = data.excludeFromFamily;
  if (data.familyPinned !== undefined) updates.familyPinned = data.familyPinned;
  if (data.responsibleUids !== undefined) {
    updates.responsibleUids = data.responsibleUids;
    updates.assigneeUids = data.responsibleUids;
  }

  // v2 fields
  if (data.vital !== undefined) {
    updates.vital = data.vital;
    updates.priority = data.vital === true ? 'high' : 'low';
  }
  if (data.size !== undefined) {
    updates.size = data.size;
    const SIZE_TO_CLASSIFICATION: Record<string, string> = { L: 'boulder', M: 'rock', S: 'pebble' };
    if (data.size && SIZE_TO_CLASSIFICATION[data.size]) {
      updates.classification = SIZE_TO_CLASSIFICATION[data.size];
    }
  }
  if (data.investmentId !== undefined) {
    updates.investmentId = data.investmentId;
    updates.projectId = data.investmentId;
  }
  if (data.initiativeId !== undefined) updates.initiativeId = data.initiativeId;

  // Detect shared <-> private transitions and enforce policy rules
  const nextInvestmentId = data.investmentId !== undefined ? data.investmentId : currentTask.investmentId;
  const nextExcludeFromFamily = data.excludeFromFamily !== undefined ? data.excludeFromFamily : currentTask.excludeFromFamily;
  const nextFamilyPinned = data.familyPinned !== undefined ? data.familyPinned : currentTask.familyPinned;

  let currentInvestmentFamilyVisible = false;
  if (currentTask.investmentId) {
    const snap = await investmentsRef.doc(currentTask.investmentId).get();
    if (snap.exists) currentInvestmentFamilyVisible = isInvestmentFamilyVisible(snap.data());
  }
  let nextInvestmentFamilyVisible = false;
  if (nextInvestmentId) {
    if (nextInvestmentId === currentTask.investmentId) {
      nextInvestmentFamilyVisible = currentInvestmentFamilyVisible;
    } else {
      const snap = await investmentsRef.doc(nextInvestmentId).get();
      if (snap.exists) nextInvestmentFamilyVisible = isInvestmentFamilyVisible(snap.data());
    }
  }

  const wasShared = isTaskShared(currentTask, currentInvestmentFamilyVisible);
  const willBeShared = isTaskShared(
    { excludeFromFamily: nextExcludeFromFamily, familyPinned: nextFamilyPinned },
    nextInvestmentFamilyVisible,
  );

  if (wasShared !== willBeShared) {
    // Shared -> Private: clear responsible, set creator
    // Private -> Shared: clear responsible (starts Unassigned)
    const resetResponsible = willBeShared ? [] : [currentTask.creatorUid || OWNER_UID];
    updates.responsibleUids = resetResponsible;
    updates.assigneeUids = resetResponsible;
    updates.privatePlacementByUser = {};
  }

  if (scheduleEdit && (usualTime || currentTask.usualTime)) {
    await snapshot.ref.update(updates, { lastUpdateTime: snapshot.updateTime! });
  } else {
    await snapshot.ref.update(updates);
  }
  return getTask(id);
}

export type TaskReorderContext = 'me' | 'family';

export async function reorderTasks(
  order: Array<{ id: string; sortOrder: number }>,
  context: TaskReorderContext = 'me',
): Promise<void> {
  const batch = db.batch();
  for (const item of order) {
    if (context === 'family') {
      batch.update(tasksRef.doc(item.id), {
        sortOrderFamily: item.sortOrder,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      batch.update(tasksRef.doc(item.id), {
        sortOrder: item.sortOrder,
        [`sortOrderByAssignee.${OWNER_UID}`]: item.sortOrder,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  }
  await batch.commit();
}

export async function completeTask(id: string): Promise<{ completed: Task; nextOccurrence: Task | null }> {
  const ref = tasksRef.doc(id);
  const nextRef = tasksRef.doc();
  const now = Timestamp.now();
  const completedAt = now.toDate();
  const today = localDayKey(completedAt);
  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.data();
    if (!data) throw new Error('Task not found');
    const owner = await tx.get(db.collection('users').doc(OWNER_UID));
    const householdId = owner.data()?.householdId;
    if (typeof householdId !== 'string' || householdId.length === 0) {
      throw new Error(`Owner ${OWNER_UID} is missing householdId`);
    }
    assertTaskHousehold(id, data, householdId);
    const task = toTask(id, data);
    if (task.status === 'completed') {
      return { changed: false, completed: task, nextOccurrence: null };
    }

    const getInvestmentVisibility = async (investmentId: string) =>
      isInvestmentFamilyVisible((await tx.get(investmentsRef.doc(investmentId))).data());
    const investmentFamilyVisible = task.investmentId ? await getInvestmentVisibility(task.investmentId) : false;
    const implicitClaim = isTaskShared(task, investmentFamilyVisible) && task.responsibleUids.length === 0;
    const completion = {
      status: 'completed',
      completedAt: now,
      ...(implicitClaim ? { responsibleUids: [OWNER_UID], assigneeUids: [OWNER_UID] } : {}),
    };

    let nextData: FirebaseFirestore.DocumentData | null = null;
    const { recurrence, usualTime } = task;
    if (recurrence) {
      const occurrenceDay = deadlineDayKey(task.deadline);
      const routine = isRoutineRule(recurrence) && usualTime && occurrenceDay;
      let deadline: string | undefined;
      let skippedOccurrences: string[] | undefined;
      if (routine) {
        const next = nextOccurrenceDayKey(recurrence, occurrenceDay);
        if (next) {
          const rolled = rollRoutineForward(recurrence, next, null, today);
          if (next < today && !rolled) throw new Error('Could not roll the routine forward to today.');
          deadline = dayKeyToDeadline(rolled?.dayKey ?? next);
          skippedOccurrences = [...task.skippedOccurrences, ...(rolled?.skipped ?? [])].slice(-50);
        }
      } else {
        deadline = calculateNextOccurrence(recurrence, task.deadline, completedAt) || undefined;
      }

      if (!routine || deadline) {
        nextData = await prepareNewTask({
          title: task.title,
          notes: task.notes,
          classification: task.classification,
          priority: task.priority,
          deadline,
          projectId: task.projectId || undefined,
          recurrence,
          lastOccurrenceCompletedAt: now,
          ...(routine ? { usualTime, skippedOccurrences } : {}),
          excludeFromFamily: task.excludeFromFamily,
          familyPinned: task.familyPinned,
          responsibleUids: task.responsibleUids,
          vital: task.vital,
          size: task.size,
          investmentId: task.investmentId,
          initiativeId: task.initiativeId,
        }, { householdId, getInvestmentVisibility });
      }
    }

    tx.update(ref, { ...completion, updatedAt: FieldValue.serverTimestamp() });
    if (nextData) tx.create(nextRef, nextData);
    return {
      changed: true,
      completed: toTask(id, { ...data, ...completion, updatedAt: now }),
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
  if (nextOccurrence) logTaskCreation(nextOccurrence.id, nextOccurrence.title, nextOccurrence.investmentId);
  return { completed, nextOccurrence };
}

export async function iceboxTask(id: string): Promise<Task> {
  const task = await getTask(id);
  const result = await updateTask(id, { status: 'iceboxed' });

  const logProjectId = task.investmentId || task.projectId;
  if (logProjectId) {
    addLogEntry({
      projectId: logProjectId,
      action: 'task_iceboxed',
      description: `Iceboxed task: "${task.title}"`,
      taskId: task.id,
    }).catch(() => {});
  }

  return result;
}

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  applyDailyPlanningChange,
  activityMatchesPlacedTask,
  normalizeDayPlan,
  assertDayKey,
  dayKeyToDeadline,
  deadlineDayKey,
  decodePlacementOnDay,
  emptyDailyPlanningRecord,
  isTriaged,
  projectOccurrences,
  type DayPlan,
  type DayRetro,
  type RoutinePlacement,
} from '@task-queue/shared';
import { z } from 'zod';
import { nextDay, planningDates } from './planningDates.js';
import { ConflictError, type PlanningStore, type TaskCreator, type TaskLike } from './store.js';

export { ConflictError } from './store.js';
export type { CalendarEvent, DayNote, PlanningStore, TaskCreator, TaskLike } from './store.js';

const calendarNote = 'Calendar events are a cached mirror refreshed when Task Queue syncs; verify unusual or recent changes in the calendar.';
const conflictMessage = 'This day changed elsewhere. Read it again before saving.';

const moveConflictMessage = 'This task moved elsewhere. Read it again before moving it.';
const moveGuidance = 'When an approved plan changes a placed task’s time, link the activity with taskId and show the exact move_task calls in the same approval. Save the plan, then call move_task with the placement just read as expectedPlacement. If a move fails after saving the plan, report the remaining drift and ask for approval again.';
const clockSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const durationSchema = z.number().int().min(5).max(720).optional();
const taskIdSchema = z.string().min(1).max(100).refine(id => !id.includes('/') && id !== '.' && id !== '..');
const placementSchema = z.object({
  date: z.string(),
  start: clockSchema,
  durationMinutes: z.number().int(),
  allDay: z.boolean(),
});

function formatStart(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

function taskPlacement(day?: string, start?: string, duration?: number): RoutinePlacement {
  if (!day) throw new Error('A date is required for an unplaced task');
  assertDayKey(day);
  if (!start) throw new Error('A start time is required');
  const [hours, minutes] = start.split(':').map(Number);
  const startMinute = hours * 60 + minutes;
  if (duration === undefined || duration < 5 || duration > 720) throw new Error('Duration must be 5 to 720 minutes');
  if (startMinute + duration > 1440) throw new Error('Task cannot extend past midnight');
  return { date: day, startHour: startMinute / 60, duration: duration / 60 };
}

function placementSnapshot(placement: TaskLike['placement']): z.infer<typeof placementSchema> | null {
  if (!placement) return null;
  return {
    date: placement.date,
    start: formatStart(Math.round(placement.startHour * 60)),
    durationMinutes: Math.round(placement.duration * 60),
    allDay: decodePlacementOnDay(placement, placement.date)!.allDay,
  };
}

function planTaskDrift(plan: DayPlan | null, tasks: TaskLike[], date: string) {
  return (plan?.activities ?? []).flatMap(activity => {
    const task = tasks.find(task => task.id === activity.taskId);
    if (!task) return [];
    const taskPlacement = placementSnapshot(task.placement);
    if (activity.startMinute === null) {
      if (taskPlacement?.date !== date) return [];
    } else if (activityMatchesPlacedTask(activity, task, date)) {
      return [];
    }
    const activityPlacement = activity.startMinute === null ? null : {
      start: formatStart(activity.startMinute), durationMinutes: activity.durationMinutes,
    };
    return [{
      activityId: activity.id, taskId: task.id, title: activity.title,
      activity: activityPlacement, taskPlacement,
      suggestedMove: activityPlacement ? {
        taskId: task.id, date, ...activityPlacement, expectedPlacement: taskPlacement,
      } : null,
      ...(activityPlacement === null ? { note: 'Ask the user whether to unplace the task or leave its placement.' } : {}),
    }];
  });
}

export function registerAddTaskTool(
  server: McpServer,
  store: TaskCreator,
  { ownerUid }: { ownerUid: string },
): void {
  server.tool(
    'add_task',
    'Create a private task for the owner only after the user asks for or approves this exact task. Check that it does not already exist. If the call errors or times out, check again before retrying to avoid duplicates. If it belongs to a saved plan, link the returned taskId to the activity through save_day_plan.',
    {
      title: z.string().trim().min(1).max(500),
      notes: z.string().max(10000).optional(),
      vital: z.boolean().optional().describe('True = Vital, false = Other, omit for Inbox'),
      deadline: z.string().optional().describe('Due day as YYYY-MM-DD'),
      date: z.string().optional().describe('Placement date (YYYY-MM-DD), required with start'),
      start: clockSchema.optional().describe('HH:MM, required with placement date'),
      durationMinutes: durationSchema.describe('Placement duration in minutes, defaults to 30 when placed'),
    },
    async ({ title, notes = '', vital = null, deadline, date, start, durationMinutes }) => {
      if (deadline !== undefined) assertDayKey(deadline);
      const placement = date !== undefined || start !== undefined || durationMinutes !== undefined
        ? taskPlacement(date, start, durationMinutes ?? 30) : null;
      const { id } = await store.createTask({
        ownerUid, title, notes, vital, placement,
        deadline: deadline ? new Date(dayKeyToDeadline(deadline)) : null,
      });
      return { content: [{ type: 'text', text: JSON.stringify({
        taskId: id, title, triage: vital === null ? 'Inbox' : vital ? 'Vital' : 'Other',
        deadline: deadline ?? null, placement: placementSnapshot(placement),
      }, null, 2) }] };
    },
  );
}

export function registerPlanningTools(
  server: McpServer,
  store: PlanningStore,
  { ownerUid, timeZone }: { ownerUid: string; timeZone: string },
): void {
  const dates = planningDates(timeZone);

  function reviewDates(reviewDate?: string) {
    const date = reviewDate ?? dates.dayKey(new Date());
    return { date, planDate: nextDay(date) };
  }

  async function getDailyPlanningRecord(date: string) {
    assertDayKey(date);
    const [householdId, { record }] = await Promise.all([store.getOwnerHouseholdId(), store.getPlanningDay(date)]);
    return record ?? emptyDailyPlanningRecord(ownerUid, householdId, date);
  }

  async function getDayCalendarEvents(date: string) {
    const { start, end } = dates.range(date);
    if (start === end) return [];
    const events = await store.listCalendarEvents(ownerUid, start, end);
    return [...events].sort((a, b) => a.start.localeCompare(b.start));
  }

  async function getResponsibleTasks() {
    const tasks = await store.listActiveHouseholdTasks();
    return tasks.filter(task => task.status === 'active' && isResponsible(task));
  }

  function isResponsible(task: TaskLike) {
    const responsible = Array.isArray(task.responsibleUids) ? task.responsibleUids : task.assigneeUids;
    return !Array.isArray(responsible) || responsible.length === 0 || responsible.includes(ownerUid);
  }

  async function getDayCalendarContext(date: string, record: Awaited<ReturnType<typeof getDailyPlanningRecord>>) {
    const [calendarEvents, tasks] = await Promise.all([getDayCalendarEvents(date), getResponsibleTasks()]);
    const placedTasks = tasks.flatMap((task) => {
      const placement = decodePlacementOnDay(task.placement, date);
      if (!placement) return [];
      return [{
        id: task.id,
        title: task.title,
        startHour: Number(placement.startHour),
        duration: Number(placement.duration),
        placement: placementSnapshot(task.placement),
      }];
    });
    return {
      calendarEvents,
      placedTasks: placedTasks.sort((a, b) => a.startHour - b.startHour),
      planTaskDrift: planTaskDrift(record.plan, tasks, date),
      note: calendarNote,
    };
  }

  async function getPrivateDayNotes(date: string) {
    assertDayKey(date);
    const notes = await store.listDayNotes(ownerUid, date);
    return {
      label: 'Private day notes, not part of the shareable record',
      entries: [...notes].sort((a, b) => a.atIso.localeCompare(b.atIso)).map(({ atIso, kind, text, taskId }) => ({
        at: atIso,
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
  ) {
    assertDayKey(date);
    const [householdId, { record, token }] = await Promise.all([store.getOwnerHouseholdId(), store.getPlanningDay(date)]);
    const current = record ?? emptyDailyPlanningRecord(ownerUid, householdId, date);
    if (current.ownerUid !== ownerUid || current.householdId !== householdId || current.date !== date) {
      throw new Error('Planning record ownership mismatch');
    }
    if (current.version !== expectedVersion) throw new Error(conflictMessage);
    if (change.kind === 'plan') {
      const plan = normalizeDayPlan(change.value);
      const ids = plan.activities.flatMap(activity => activity.taskId ? [activity.taskId] : []);
      if (new Set(ids).size !== ids.length) throw new Error('Linked task IDs must be unique within the plan');
      for (const id of ids) {
        if (!taskIdSchema.safeParse(id).success) throw new Error('Invalid linked task ID');
        const { task } = await store.getTask(id);
        if (!task || task.householdId !== householdId || task.status !== 'active' || !isResponsible(task)) {
          throw new Error(`Linked task ${id} is missing or not visible to you`);
        }
      }
    }
    const next = applyDailyPlanningChange(current, change, 'mcp', new Date().toISOString());
    if (next !== current) {
      try {
        await store.savePlanningDay(date, next, token);
      } catch (error) {
        if (error instanceof ConflictError) throw new Error(conflictMessage);
        throw error;
      }
    }
    return next;
  }

  server.tool(
    'start_reentry_review',
    'Use when returning to Task Queue after a gap or when the user says its task data is stale. Interview the user about current reality before considering old records. Do not run a backlog grooming session or backfill missed retros.',
    { reviewDate: z.string().optional().describe('Local day of re-entry as YYYY-MM-DD; defaults to the MCP host\'s local today') },
    async ({ reviewDate }) => {
      const { date, planDate } = reviewDates(reviewDate);
      const [reviewRecord, planRecord, tomorrowCalendarEvents] = await Promise.all([
        getDailyPlanningRecord(date),
        getDailyPlanningRecord(planDate),
        getDayCalendarEvents(planDate),
      ]);
      return { content: [{ type: 'text', text: JSON.stringify({
        mode: 'reentry',
        reviewDate: date,
        planDate,
        reviewRecord,
        planRecord,
        tomorrowCalendarEvents,
        sourceStatus: {
          legacyTasks: 'Unverified after a gap. Do not treat active, overdue, placed, or recurring task status as evidence of present priorities or actual completion.',
          calendar: 'Cached mirror; recent changes may be missing. An event may be optional or compatible with another activity. Confirm its meaning with the user.',
        },
        meetingGuidance: [
          'Start with a genuine, open question about what has been happening and what matters now. Do not open by reciting Task Queue data.',
          'Let the user identify current priorities, commitments, and concerns in their own words. Ask focused follow-ups; do not demand a reconstruction of every missed day.',
          'Treat old tasks as an archive, not a to-do list. Inspect a specific old item only if the user brings it up or asks. Do not promote, complete, icebox, or reschedule old tasks without explicit approval.',
          'For a specific task the user approves for triage, set Vital or Other. A legacy size is optional.',
          'Do not require whole-backlog grooming before a useful plan. Distinguish what the user confirms is current from what remains unverified.',
          'After understanding the present, use tomorrow’s calendar tentatively and help the user choose a first-pass plan. The user controls activities and placement.',
          'Do not write catch-up retros. Offer a concise shareable record of the current state only if useful; otherwise save just the approved plan. All saved revisions are household-visible.',
          'Show the exact text and activities before any save, and use save_day_retro or save_day_plan only after the user approves.',
        ],
      }, null, 2) }] };
    },
  );

  server.tool(
    'start_evening_review',
    'Begin the normal agent-led evening retro and next-day planning conversation. Includes private day notes for the review date, outside the shareable record. If the user is returning after a gap or says Task Queue is stale, use start_reentry_review instead. Begin by asking how today went.',
    { reviewDate: z.string().optional().describe('Local day being reviewed as YYYY-MM-DD; defaults to the MCP host\'s local today') },
    async ({ reviewDate }) => {
      const { date, planDate } = reviewDates(reviewDate);
      const [reviewRecord, planRecord] = await Promise.all([
        getDailyPlanningRecord(date),
        getDailyPlanningRecord(planDate),
      ]);
      const [reviewContext, planContext, privateDayNotes] = await Promise.all([
        getDayCalendarContext(date, reviewRecord),
        getDayCalendarContext(planDate, planRecord),
        getPrivateDayNotes(date),
      ]);
      return { content: [{ type: 'text', text: JSON.stringify({
        reviewDate: date,
        planDate,
        reviewRecord,
        planRecord,
        reviewContext,
        planContext,
        privateDayNotes,
        meetingGuidance: [
          'Run the meeting. Open with “How did today go?” Let the user tell the story before drawing on records.',
          'Follow the user’s account and energy. Ask a few useful follow-ups; use task and calendar data only to clarify gaps or contradictions. If they report the records are stale, switch to a re-entry conversation and stop treating old tasks as current.',
          'If nights were missed, briefly invite anything worth carrying forward. Do not demand catch-up retros.',
          'Summarize what mattered, then help make a reasonable first pass at tomorrow using the calendar and current plan. A short night still deserves an attempt at tomorrow.',
          'The user chooses activities and placement. Do not invent a schedule or silently rearrange it.',
          'Show the exact shareable retro and plan proposed for Task Queue. Save only after the user approves; all revisions are household-visible.',
          moveGuidance,
        ],
      }, null, 2) }] };
    },
  );

  server.tool(
    'get_planning_day',
    'Read a planning day, its calendar context, and its private day notes. The notes are separate from the shareable record. Start an evening retro by asking the user how the day went; use the records to clarify gaps.',
    { date: z.string().describe('Local day as YYYY-MM-DD') },
    async ({ date }) => {
      const record = await getDailyPlanningRecord(date);
      const [context, privateDayNotes] = await Promise.all([
        getDayCalendarContext(date, record),
        getPrivateDayNotes(date),
      ]);
      return { content: [{ type: 'text', text: JSON.stringify({ record, ...context, privateDayNotes }, null, 2) }] };
    },
  );

  server.tool(
    'save_day_retro',
    'Save only the concise, shareable retrospective the user has approved. The underlying conversation may be private. All saved versions are household-visible, so editing later does not redact an earlier version. A missed night needs no catch-up record.',
    {
      date: z.string().describe('Day being reflected on, YYYY-MM-DD'),
      expectedVersion: z.number().int().min(0).describe('Version returned by get_planning_day; prevents overwriting newer edits'),
      summary: z.string().describe('User-approved account of what happened and mattered'),
      carryForward: z.string().describe('User-approved points to carry into future planning'),
    },
    async ({ date, expectedVersion, summary, carryForward }) => {
      const record = await saveChange(date, { kind: 'retro', value: { summary, carryForward } }, expectedVersion);
      return { content: [{ type: 'text', text: JSON.stringify({ date: record.date, version: record.version, retro: record.retro }, null, 2) }] };
    },
  );

  server.tool(
    'save_day_plan',
    'Save the next-day plan only after the user has chosen and approved it. Leave startMinute null for a selected but unplaced activity; never invent calendar placement. Later calls revise the living plan and keep its history. This saves the record only. ' + moveGuidance,
    {
      date: z.string().describe('Planned local day, YYYY-MM-DD'),
      expectedVersion: z.number().int().min(0).describe('Version returned by get_planning_day; prevents overwriting newer edits'),
      note: z.string().describe('User-approved planning rationale or focus'),
      activities: z.array(z.object({
        id: z.string().describe('Stable ID across revisions of the same activity'),
        title: z.string(),
        taskId: taskIdSchema.optional(),
        startMinute: z.number().int().nullable().describe('Minutes after local midnight; null if unplaced'),
        durationMinutes: z.number().int().nullable().describe('Duration in minutes; required if placed'),
      })).describe('Activities the user chose for this day'),
    },
    async ({ date, expectedVersion, note, activities }) => {
      const record = await saveChange(date, { kind: 'plan', value: { note, activities } }, expectedVersion);
      return { content: [{ type: 'text', text: JSON.stringify({ date: record.date, version: record.version, plan: record.plan }, null, 2) }] };
    },
  );

  server.tool(
    'move_task',
    'Move or unplace a task only after the user approves that exact move. A shared task’s placement is household-wide. For routines, this moves the current occurrence only. Pass expectedPlacement exactly as returned by the read tools.',
    {
      taskId: taskIdSchema,
      date: z.string().optional().describe('YYYY-MM-DD; defaults to the current placement date'),
      start: clockSchema.optional(),
      durationMinutes: durationSchema,
      unplace: z.boolean().optional(),
      expectedPlacement: placementSchema.nullable(),
    },
    async ({ taskId, date, start, durationMinutes, unplace, expectedPlacement }) => {
      const [householdId, { task, token }] = await Promise.all([
        store.getOwnerHouseholdId(), store.getTask(taskId),
      ]);
      if (!task || task.householdId !== householdId || task.status !== 'active' ||
          !(task.ownerUid === ownerUid || (Array.isArray(task.assigneeUids) && task.assigneeUids.includes(ownerUid))) ||
          !isResponsible(task)) {
        throw new Error('This task is missing or you do not have permission to move it');
      }
      const before = placementSnapshot(task.placement);
      if (JSON.stringify(before) !== JSON.stringify(expectedPlacement)) throw new Error(moveConflictMessage);
      const placement = unplace ? null : taskPlacement(
        date ?? before?.date, start, durationMinutes ?? before?.durationMinutes,
      );
      try {
        await store.updateTaskPlacement(taskId, placement, token);
      } catch (error) {
        if (error instanceof ConflictError) throw new Error(moveConflictMessage);
        throw error;
      }
      return { content: [{ type: 'text', text: JSON.stringify({
        taskId, title: task.title, before, after: placementSnapshot(placement),
      }, null, 2) }] };
    },
  );

  server.tool(
    'get_tomorrow_plan',
    'Use to end a retro with a first plan for tomorrow. Save only with save_day_plan after the user approves.',
    { date: z.string().optional().describe('Local day as YYYY-MM-DD. Defaults to tomorrow in the configured time zone.') },
    async ({ date = nextDay(dates.dayKey(new Date())) }) => {
      const [record, calendarEvents, tasks] = await Promise.all([
        getDailyPlanningRecord(date),
        getDayCalendarEvents(date),
        getResponsibleTasks(),
      ]);
      return { content: [{ type: 'text', text: JSON.stringify({
        date,
        record: { plan: record.plan, version: record.version, retro: record.retro },
        calendarEvents,
        ...groupTasks(tasks, date, dates.dayKey),
        planTaskDrift: planTaskDrift(record.plan, tasks, date),
        note: calendarNote,
      }, null, 2) }] };
    },
  );
}

function groupTasks(tasks: TaskLike[], date: string, dayKeyForInstant: (instant: Date) => string) {
  const placedTasks = [];
  const dueTasks = [];
  const routines = [];
  const vitalCandidates = [];
  for (const task of tasks) {
    const { id, title, deadline, recurrence, usualTime } = task;
    const placement = decodePlacementOnDay(task.placement, date);
    const dueDay = deadlineDayKey(deadline, dayKeyForInstant);
    if (placement) {
      const { startHour, duration, allDay } = placement;
      placedTasks.push({ id, title, startHour, duration, allDay, placement: placementSnapshot(task.placement) });
    } else if (dueDay === date) {
      dueTasks.push({ id, title, deadline, placement: placementSnapshot(task.placement) });
    } else if (usualTime && dueDay && projectOccurrences(recurrence, dueDay, date).includes(date)) {
      routines.push({ id, title, ...usualTime, placement: placementSnapshot(task.placement), projected: true,
        note: 'move_task moves the task’s current occurrence only.', });
    } else if (vitalCandidates.length < 15 && isTriaged(task) && task.vital === true) {
      vitalCandidates.push({ id, title, placement: placementSnapshot(task.placement) });
    }
  }
  placedTasks.sort((a, b) => a.startHour - b.startHour);
  routines.sort((a, b) => a.startHour - b.startHour);
  return { placedTasks, dueTasks, routines, vitalCandidates };
}

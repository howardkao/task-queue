import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  applyDailyPlanningChange,
  assertDayKey,
  deadlineDayKey,
  decodePlacementOnDay,
  emptyDailyPlanningRecord,
  isTriaged,
  projectOccurrences,
  type DayPlan,
  type DayRetro,
} from '@task-queue/shared';
import { z } from 'zod';
import { nextDay, planningDates } from './planningDates.js';
import { ConflictError, type PlanningStore, type TaskLike } from './store.js';

export { ConflictError } from './store.js';
export type { CalendarEvent, DayNote, PlanningStore, TaskLike } from './store.js';

const calendarNote = 'Calendar events are a cached mirror refreshed when Task Queue syncs; verify unusual or recent changes in the calendar.';
const conflictMessage = 'This day changed elsewhere. Read it again before saving.';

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
    return tasks.filter((task) => {
      const responsible = Array.isArray(task.responsibleUids) ? task.responsibleUids : task.assigneeUids;
      return task.status === 'active' &&
        (!Array.isArray(responsible) || responsible.length === 0 || responsible.includes(ownerUid));
    });
  }

  async function getDayCalendarContext(date: string) {
    const [calendarEvents, tasks] = await Promise.all([getDayCalendarEvents(date), getResponsibleTasks()]);
    const placedTasks = tasks.flatMap((task) => {
      const placement = decodePlacementOnDay(task.placement, date);
      if (!placement) return [];
      return [{
        id: task.id,
        title: task.title,
        startHour: Number(placement.startHour),
        duration: Number(placement.duration),
      }];
    });
    return {
      calendarEvents,
      placedTasks: placedTasks.sort((a, b) => a.startHour - b.startHour),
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
      const [reviewRecord, planRecord, reviewContext, planContext, privateDayNotes] = await Promise.all([
        getDailyPlanningRecord(date),
        getDailyPlanningRecord(planDate),
        getDayCalendarContext(date),
        getDayCalendarContext(planDate),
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
        ],
      }, null, 2) }] };
    },
  );

  server.tool(
    'get_planning_day',
    'Read a planning day, its calendar context, and its private day notes. The notes are separate from the shareable record. Start an evening retro by asking the user how the day went; use the records to clarify gaps.',
    { date: z.string().describe('Local day as YYYY-MM-DD') },
    async ({ date }) => {
      const [record, context, privateDayNotes] = await Promise.all([
        getDailyPlanningRecord(date),
        getDayCalendarContext(date),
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
    'Save the next-day plan only after the user has chosen and approved it. Leave startMinute null for a selected but unplaced activity; never invent calendar placement. Later calls revise the living plan and keep its history.',
    {
      date: z.string().describe('Planned local day, YYYY-MM-DD'),
      expectedVersion: z.number().int().min(0).describe('Version returned by get_planning_day; prevents overwriting newer edits'),
      note: z.string().describe('User-approved planning rationale or focus'),
      activities: z.array(z.object({
        id: z.string().describe('Stable ID across revisions of the same activity'),
        title: z.string(),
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
      placedTasks.push({ id, title, startHour, duration, allDay });
    } else if (dueDay === date) {
      dueTasks.push({ id, title, deadline });
    } else if (usualTime && dueDay && projectOccurrences(recurrence, dueDay, date).includes(date)) {
      routines.push({ id, title, ...usualTime });
    } else if (vitalCandidates.length < 15 && isTriaged(task) && task.vital === true) {
      vitalCandidates.push({ id, title });
    }
  }
  placedTasks.sort((a, b) => a.startHour - b.startHour);
  routines.sort((a, b) => a.startHour - b.startHour);
  return { placedTasks, dueTasks, routines, vitalCandidates };
}

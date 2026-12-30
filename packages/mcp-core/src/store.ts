import type { DailyPlanningRecord, RecurrenceRule, RoutinePlacement, UsualTime } from '@task-queue/shared';

export interface TaskLike {
  id: string;
  title: string;
  status: string;
  vital?: boolean | null;
  deadline: string | null;
  recurrence?: RecurrenceRule | null;
  placement?: RoutinePlacement | null;
  usualTime?: UsualTime | null;
  responsibleUids?: string[];
  assigneeUids?: string[];
  ownerUid?: string;
  householdId?: string;
}

export interface CalendarEvent {
  title: string;
  start: string;
  end: string;
  busy: boolean;
  calendarName: string;
}

export interface DayNote {
  atIso: string;
  kind: string;
  text: string;
  taskId?: string;
}

export class ConflictError extends Error {
  override name = 'ConflictError';
}

export interface TaskCreator {
  createTask(input: {
    ownerUid: string;
    title: string;
    notes: string;
    vital: boolean | null;
    deadline: Date | null;
    placement: RoutinePlacement | null;
  }): Promise<{ id: string }>;
}

export interface PlanningStore {
  getOwnerHouseholdId(): Promise<string>;
  getPlanningDay(date: string): Promise<{ record: DailyPlanningRecord | null; token: unknown }>;
  /** Reject with ConflictError if the document changed since the token was read. */
  savePlanningDay(date: string, next: DailyPlanningRecord, token: unknown): Promise<void>;
  getTask(id: string): Promise<{ task: TaskLike | null; token: unknown }>;
  /** Reject with ConflictError if the task changed since the token was read. */
  updateTaskPlacement(id: string, placement: RoutinePlacement | null, token: unknown): Promise<void>;
  listActiveHouseholdTasks(): Promise<TaskLike[]>;
  /** Return events overlapping the half-open interval [rangeStartIso, rangeEndIso). */
  listCalendarEvents(ownerUid: string, rangeStartIso: string, rangeEndIso: string): Promise<CalendarEvent[]>;
  listDayNotes(ownerUid: string, date: string): Promise<DayNote[]>;
}

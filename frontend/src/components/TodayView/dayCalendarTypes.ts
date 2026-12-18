/** While dragging a placed task, events are driven from preview so the card can move between day columns. */
export interface PlacedTaskDragPreview {
  taskId: string;
  dateKey: string;
  startHour: number;
  duration: number;
  allDay: boolean;
}

export interface CalEvent {
  id: string;
  title: string;
  startHour: number;
  duration: number;
  type: 'meeting' | 'personal' | 'vital' | 'task';
  allDay?: boolean;
  /** Present only for an actual stored task placement. */
  placedTaskId?: string;
  completed?: boolean;
  busy?: boolean;
  investmentName?: string;
  color?: string;
  description?: string;
  location?: string;
  uid?: string;
  rrule?: string;
  rawStart?: string;
  rawEnd?: string;
  /** From a feed shown as background zones: drawn as a band behind events, not as an event. */
  background?: boolean;
  /** From a feed shown as quiet background events. */
  quiet?: boolean;
  /**
   * Routine occurrences. `current` is the task's own placement and moves like any placed task;
   * `projected` is an upcoming occurrence with no task yet, drawn dashed and not movable.
   */
  routine?: 'current' | 'projected';
  /** The task behind a routine occurrence (projected events have no `task-` id). */
  taskId?: string;
  /** Title of a calendar event this routine occurrence overlaps. */
  conflictWith?: string;
}

export interface CalendarQuickAddSlot {
  dateKey: string;
  startHour: number;
  anchor: HTMLButtonElement;
}

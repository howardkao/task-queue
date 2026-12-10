import type { CalEvent } from './dayCalendarTypes';
import type { CalendarEvent, CalendarFeed, CalendarResponse, PlannerScope, Task } from '../../types';

/** Fallback mock events when no iCal feeds configured */
export const MOCK_CAL_EVENTS: CalEvent[] = [
  { id: 'cal-0', title: 'Vacation in Paris', startHour: 0, duration: 24, type: 'meeting', allDay: true, busy: true },
  { id: 'cal-1', title: 'Team standup', startHour: 9, duration: 0.5, type: 'meeting', busy: true },
  { id: 'cal-2', title: 'Design review', startHour: 10, duration: 1, type: 'meeting', busy: true },
  { id: 'cal-3', title: 'Lunch w/ Sam', startHour: 12, duration: 1, type: 'personal', busy: true },
  { id: 'cal-4', title: 'Pickup kids', startHour: 16, duration: 0.5, type: 'personal', busy: true },
];

export function icalToCalEvents(events: CalendarEvent[]): CalEvent[] {
  return events.map((e, i) => {
    const start = new Date(e.start);
    const end = new Date(e.end);
    const startHour = start.getHours() + start.getMinutes() / 60;
    const duration = (end.getTime() - start.getTime()) / (1000 * 60 * 60);

    const allDay = e.allDay ?? (startHour === 0 && duration >= 23.9);

    return {
      id: e.mirrorDocId ? `mirror-${e.mirrorDocId}` : `ical-${i}`,
      title: e.title,
      startHour,
      duration: Math.max(duration, 0.25),
      type: 'meeting' as const,
      busy: e.busy,
      color: e.color,
      allDay,
      description: e.description,
      location: e.location,
      uid: e.uid,
      rrule: e.rrule,
      rawStart: e.rawStart,
      rawEnd: e.rawEnd,
    };
  });
}

export function calendarEventTypeForTask(task: Pick<Task, 'vital'>): CalEvent['type'] {
  return task.vital ? 'vital' : 'task';
}

function eventOverlapsDateKey(event: CalendarEvent, dateKey: string): boolean {
  const dayStart = new Date(`${dateKey}T00:00:00`);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);

  const eventStart = new Date(event.start);
  const eventEnd = new Date(event.end);

  return eventEnd > dayStart && eventStart < dayEnd;
}

export function getCalendarEventsForDay(
  data: CalendarResponse | null | undefined,
  feeds: CalendarFeed[],
  scope: PlannerScope,
  dayKey: string,
  todayKey: string,
): CalEvent[] {
  if (!data) return dayKey === todayKey ? [...MOCK_CAL_EVENTS] : [];

  const visibleFeeds = new Map(feeds.filter((feed) => {
    if (feed.hiddenByUser) return false;
    if (scope === 'family') return feed.sharedWithFamily;
    return feed.isOwner ? feed.enabled : feed.sharedWithFamily;
  }).map((feed) => [feed.id, feed]));

  return icalToCalEvents(data.events).flatMap((event, index) => {
    const source = data.events[index];
    const feed = source.feedId ? visibleFeeds.get(source.feedId) : undefined;
    if ((source.feedId && !feed) || !eventOverlapsDateKey(source, dayKey)) return [];
    return [feed?.display === 'background' ? { ...event, background: true } : event];
  });
}

/** The current timed zone and the first zone that begins at or after it. */
export function getNowZones(events: CalEvent[], hour: number) {
  const zones = events
    .filter((event) => event.background && !event.allDay)
    .sort((a, b) => a.startHour - b.startHour);
  const current = zones.find((zone) => hour >= zone.startHour && hour < zone.startHour + zone.duration) ?? null;
  const after = current ? current.startHour + current.duration : hour;
  const next = zones.find((zone) => zone !== current && zone.startHour >= after) ?? null;
  return { current, next };
}

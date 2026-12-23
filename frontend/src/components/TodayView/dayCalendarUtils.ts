import { getCalendarEventChrome } from '../../theme/calendarFeedPalette';
import { PX_PER_HOUR, SNAP } from './dayCalendarConstants';
import type { CalEvent } from './dayCalendarTypes';

export function snapToGrid(hour: number): number {
  return Math.round(hour / SNAP) * SNAP;
}

export function getTimedDragStart(
  grid: HTMLDivElement | null | undefined,
  clientY: number,
  duration: number,
  startHour: number,
  endHour: number,
  insideOnly = false,
): number | null {
  if (!grid) return null;
  const rect = grid.getBoundingClientRect();
  if (insideOnly && (clientY < rect.top || clientY > rect.bottom)) return null;
  const hour = startHour + (clientY - rect.top) / PX_PER_HOUR;
  const snapped = snapToGrid(Math.max(startHour, Math.min(hour, endHour)));
  return Math.max(startHour, Math.min(snapped, endHour - duration));
}

export function isPlacedTaskEventType(type: CalEvent['type']): boolean {
  return type === 'vital' || type === 'task';
}

export function isFyiEvent(event: CalEvent): boolean {
  return event.busy === false && !event.background && !event.placedTaskId && !isPlacedTaskEventType(event.type);
}

export function formatCompactRange(startHour: number, endHour: number): string {
  const format = (hour: number) => {
    const totalMinutes = Math.round(hour * 60);
    const minutes = totalMinutes % 60;
    const displayHour = Math.floor(totalMinutes / 60) % 12 || 12;
    return minutes ? `${displayHour}:${String(minutes).padStart(2, '0')}` : String(displayHour);
  };
  return `${format(startHour)}–${format(endHour)}`;
}

export function firstOpenStretch(
  zoneStart: number,
  zoneEnd: number,
  cards: readonly Pick<CalEvent, 'startHour' | 'duration'>[],
  minHours: number,
): number | null {
  let cursor = zoneStart;
  for (const card of [...cards].sort((a, b) => a.startHour - b.startHour)) {
    if (card.startHour >= zoneEnd) break;
    const cardEnd = card.startHour + Math.max(card.duration * PX_PER_HOUR - 4, 24) / PX_PER_HOUR;
    if (cardEnd <= cursor) continue;
    if (card.startHour >= cursor + minHours) return cursor;
    cursor = Math.max(cursor, cardEnd);
  }
  return zoneEnd >= cursor + minHours ? cursor : null;
}

export function allDayContentSyncKey(events: CalEvent[]): string {
  return JSON.stringify(events.filter(e => e.allDay || isFyiEvent(e)).map(e => [
    e.id, e.title, e.allDay, e.startHour, e.duration, isFyiEvent(e),
  ]));
}

/** Placed tasks the user can drag, resize or remove; projected routine occurrences are not. */
export function isMovableTaskEvent(event: CalEvent): boolean {
  return isPlacedTaskEventType(event.type) && event.routine !== 'projected' && !event.completed;
}

/**
 * Flags routine occurrences that overlap a real calendar event on the same day. The flag is
 * information only: the routine stays where it is until the user moves it.
 */
export function markRoutineConflicts(events: CalEvent[]): CalEvent[] {
  const blockers = events.filter(
    (e) => !e.allDay && !e.background && e.busy !== false && !isPlacedTaskEventType(e.type) && e.duration > 0,
  );
  if (blockers.length === 0) return events;
  return events.map((e) => {
    if (!e.routine || e.allDay) return e;
    const end = e.startHour + e.duration;
    const hit = blockers.find((b) => b.startHour < end && e.startHour < b.startHour + b.duration);
    return hit ? { ...e, conflictWith: hit.title } : e;
  });
}

export function externalCalendarChrome(event: CalEvent) {
  if (isPlacedTaskEventType(event.type)) return null;
  return getCalendarEventChrome(event.color, event.busy === false, event.quiet === true);
}

export function formatTimeLabel(h: number): string {
  const hour = Math.floor(h);
  const isHalf = h % 1 !== 0;
  if (isHalf) return '';
  const displayHour = hour > 12 ? hour - 12 : hour === 0 ? 12 : hour;
  const ampm = hour >= 12 ? 'pm' : 'am';
  return `${displayHour}:00${ampm}`;
}

export function formatHourMinute(h: number): string {
  const hour = Math.floor(h);
  const min = Math.round((h - hour) * 60);
  const displayHour = hour > 12 ? hour - 12 : hour === 0 ? 12 : hour;
  const ampm = hour >= 12 ? 'pm' : 'am';
  return `${displayHour}:${min.toString().padStart(2, '0')}${ampm}`;
}

/**
 * Find the first free slot of given duration in hours.
 */
export function findFreeSlot(
  events: CalEvent[],
  durationHours: number = 2,
  startHour: number = 8,
  endHour: number = 22,
): number {
  const busyEvents = events.filter((e) => e.busy !== false && !isPlacedTaskEventType(e.type));
  const busy = new Set<number>();
  for (const ev of busyEvents) {
    for (let t = ev.startHour; t < ev.startHour + ev.duration; t += SNAP) {
      busy.add(Math.round(t * 4) / 4);
    }
  }

  const slotsNeeded = durationHours * 4;
  for (let t = startHour; t <= endHour - durationHours; t += SNAP) {
    let free = true;
    for (let i = 0; i < slotsNeeded; i++) {
      if (busy.has(Math.round((t + i * SNAP) * 4) / 4)) {
        free = false;
        break;
      }
    }
    if (free) return t;
  }

  return 13;
}

type TimedRange = Pick<CalEvent, 'startHour' | 'duration'>;

export function timedRangesOverlap(a: TimedRange, b: TimedRange): boolean {
  return a.startHour < b.startHour + b.duration && b.startHour < a.startHour + a.duration;
}

export function getPeekedCardIds(
  cards: readonly CalEvent[], zones: readonly CalEvent[], peekAll: boolean, hoveredId: string | null,
): Set<string> {
  if (!zones.length) return new Set();
  if (peekAll) return new Set(cards.map(card => card.id));
  const hovered = cards.find(card => card.id === hoveredId);
  if (!hovered || !zones.some(zone => timedRangesOverlap(zone, hovered))) return new Set();
  return new Set(cards.filter(card => card.id === hovered.id || timedRangesOverlap(card, hovered)).map(card => card.id));
}

export function getCoveredZoneIds(zones: readonly CalEvent[], placement: TimedRange | null): Set<string> {
  return new Set(placement ? zones.filter(zone => timedRangesOverlap(zone, placement)).map(zone => zone.id) : []);
}

export function getPeekFaceGeometry(a: number, b: number, strip: number, peeked: boolean) {
  return {
    left: peeked ? `calc(-1 * min(${a * strip}px, ${a / b * 45}%))` : 'calc(0% + 0px)',
    width: peeked ? `calc(100% - min(${b * strip}px, 45%))` : 'calc(100% - 0px)',
  };
}

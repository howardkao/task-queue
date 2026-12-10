import type { RoutinePlacement } from './routine.js';

/** The placement on this calendar day, with its all-day status resolved. */
export function decodePlacementOnDay(
  placement: RoutinePlacement | null | undefined,
  dayKey: string,
): (RoutinePlacement & { allDay: boolean }) | null {
  if (!placement || placement.date !== dayKey) return null;
  return {
    ...placement,
    allDay: placement.allDay === true || (placement.startHour === 0 && placement.duration >= 24),
  };
}

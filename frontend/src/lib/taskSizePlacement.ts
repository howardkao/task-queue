import type { TaskSize } from '../types';

/** Default timed-block duration in hours when first placing a task from its size. */
export const PLACEMENT_DURATION_HOURS_BY_SIZE: Record<TaskSize, number> = {
  S: 0.25,
  M: 1,
  L: 3,
};

export function defaultPlacementDurationHoursForTaskSize(
  size: TaskSize | null | undefined,
): number {
  if (size === 'S' || size === 'M' || size === 'L') {
    return PLACEMENT_DURATION_HOURS_BY_SIZE[size];
  }
  return 1;
}

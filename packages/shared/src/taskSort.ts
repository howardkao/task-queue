/**
 * Classifications that use `sortOrder` when ordering tasks of the same class
 * (aligned between web app and MCP list ordering).
 * @deprecated v2 sorts by investment group + vital/other, not classification.
 */
export const ORDERED_CLASSIFICATIONS = new Set<string>([
  'boulder',
  'rock',
  'pebble',
  'unclassified',
]);

/** @deprecated Use sortTasksByOrder for v2 sorting. */
export function sortTasksForList<T extends { classification: string; sortOrder?: number }>(
  tasks: T[],
  getCreatedMs: (t: T) => number,
): T[] {
  const ordered = ORDERED_CLASSIFICATIONS;
  return [...tasks].sort((a, b) => {
    if (a.classification === b.classification && ordered.has(a.classification)) {
      return (a.sortOrder || 0) - (b.sortOrder || 0);
    }
    return getCreatedMs(a) - getCreatedMs(b);
  });
}

/** Simple sort by sortOrder for v2 — tasks within the same group (vital/other, within an investment). */
export function sortTasksByOrder<T extends { sortOrder?: number }>(tasks: T[]): T[] {
  return [...tasks].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
}

/** Move just the dragged task in manual order, using IDs from the displayed rows. */
export function moveTaskInManualOrder<T extends { id: string }>(
  tasks: T[],
  taskId: string,
  targetId: string,
  after: boolean,
): T[] {
  if (taskId === targetId) return tasks;
  const from = tasks.findIndex((task) => task.id === taskId);
  const target = tasks.findIndex((task) => task.id === targetId);
  if (from < 0 || target < 0) return tasks;

  const to = target + Number(after) - Number(from < target);
  if (from === to) return tasks;
  const reordered = [...tasks];
  const [moved] = reordered.splice(from, 1);
  reordered.splice(to, 0, moved);
  return reordered;
}

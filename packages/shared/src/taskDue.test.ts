import { describe, expect, it } from 'vitest';
import { getTaskDueInfo, sortTasksByDueTier } from './taskDue.js';
import { moveTaskInManualOrder } from './taskSort.js';

const today = '2026-12-09';

describe('task due tier', () => {
  it.each([
    ['2026-12-08', 'overdue', 'Overdue · '],
    ['2026-12-09T00:00:00.000Z', 'due', 'Today · '],
    ['2026-12-09T08:00', 'due', 'Today · '],
    ['2026-12-10', 'due', 'Tomorrow · '],
    ['2026-12-16', 'due', ''],
    ['2026-12-17', 'later', ''],
  ])('classifies %s by its calendar day', (deadline, status, prefix) => {
    expect(getTaskDueInfo(deadline, today)).toMatchObject({ status, prefix });
  });

  it.each([null, '', 'invalid', '2026-02-30'])('ignores missing or invalid dates (%s)', (deadline) => {
    expect(getTaskDueInfo(deadline, today)).toBeNull();
  });

  const manual = [
    { id: 'later', deadline: '2026-12-28' },
    { id: 'due-first', deadline: '2026-12-10T17:00' },
    { id: 'no-deadline', deadline: null },
    { id: 'due-second', deadline: '2026-12-10T08:00' },
    { id: 'overdue', deadline: '2026-12-08' },
  ];
  const display = (tasks: typeof manual) =>
    sortTasksByDueTier(tasks, (task) => getTaskDueInfo(task.deadline, today)).map((task) => task.id);

  it('orders the due tier by date and keeps manual order for ties and the rest', () => {
    expect(display(manual)).toEqual(['overdue', 'due-first', 'due-second', 'later', 'no-deadline']);
  });

  it('reorders a due task against the target ID without persisting the due tier', () => {
    const reordered = moveTaskInManualOrder(manual, 'due-second', 'due-first', false);
    expect(reordered.map((task) => task.id)).toEqual(['later', 'due-second', 'due-first', 'no-deadline', 'overdue']);
    expect(display(reordered)).toEqual(['overdue', 'due-second', 'due-first', 'later', 'no-deadline']);
  });
});

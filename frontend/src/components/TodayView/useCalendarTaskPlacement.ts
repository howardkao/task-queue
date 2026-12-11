import { useCallback } from 'react';
import { decodePlacementOnDay } from '@task-queue/shared';
import { useUpdateTask } from '../../hooks/useTasks';
import { defaultPlacementDurationHoursForTaskSize } from '../../lib/taskSizePlacement';
import type { Task } from '../../types';

export function useCalendarTaskPlacement(
  tasksById: ReadonlyMap<string, Task>,
  wakeUpHour: number,
  bedTimeHour: number,
) {
  const { mutate } = useUpdateTask();

  const onTaskDrop = useCallback((id: string, startHour: number, date: string) => {
    const task = tasksById.get(id);
    if (!task) return;
    const placement = task.placement;
    const fromAllDay = placement && decodePlacementOnDay(placement, placement.date)?.allDay;
    const duration = fromAllDay && placement.duration >= 23.9
      ? 2
      : placement?.duration ?? defaultPlacementDurationHoursForTaskSize(task.size);
    const clampedStart = Math.max(wakeUpHour, Math.min(startHour, bedTimeHour - duration));
    mutate({ id, data: { placement: { date, startHour: clampedStart, duration } } });
  }, [tasksById, mutate, wakeUpHour, bedTimeHour]);

  const onTaskMove = useCallback((id: string, startHour: number, date: string) => {
    const placement = tasksById.get(id)?.placement;
    if (!placement) return;
    mutate({ id, data: { placement: { ...placement, startHour, date } } });
  }, [tasksById, mutate]);

  const onTaskAllDayMove = useCallback((id: string, date: string) => {
    const task = tasksById.get(id);
    if (!task) return;
    const placement = task.placement ?? { date, startHour: 0, duration: 24 };
    mutate({ id, data: { placement: { ...placement, date } } });
  }, [tasksById, mutate]);

  const onTaskResize = useCallback((id: string, duration: number) => {
    const placement = tasksById.get(id)?.placement;
    if (!placement) return;
    mutate({ id, data: { placement: { ...placement, duration } } });
  }, [tasksById, mutate]);

  const onTaskRemove = useCallback((id: string) => {
    mutate({ id, data: { placement: null } });
  }, [mutate]);

  return { onTaskDrop, onTaskMove, onTaskAllDayMove, onTaskResize, onTaskRemove };
}

import type { getTaskDueInfo } from '@task-queue/shared';
import type { Task } from '../../types';
import { collapsedTaskMetaLineStyle, formatCollapsedTaskMetaLine, formatTaskDeadlineForMeta } from './collapsedTaskMeta';

const dueColors = { overdue: '#B4443A', due: '#A15C07' };

export function TaskRowMeta({ task, due, prevCompletedLabel }: {
  task: Task;
  due: ReturnType<typeof getTaskDueInfo> | undefined;
  prevCompletedLabel?: string | null;
}) {
  const deadline = formatTaskDeadlineForMeta(task.deadline);
  const rest = formatCollapsedTaskMetaLine({ showRecurrence: !!task.recurrence, prevCompletedLabel });
  if (!deadline && !rest) return null;

  const color = due && due.status !== 'later' ? dueColors[due.status] : undefined;
  return (
    <div style={collapsedTaskMetaLineStyle}>
      {deadline && <span style={{ color, fontWeight: color ? 500 : undefined }}>{due?.prefix}{deadline}</span>}
      {deadline && rest && (task.recurrence ? ' ' : ' · ')}
      {rest}
    </div>
  );
}

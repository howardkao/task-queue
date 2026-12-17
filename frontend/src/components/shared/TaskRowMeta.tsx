import { Calendar } from 'lucide-react';
import type { getTaskDueInfo } from '@task-queue/shared';
import type { Task } from '../../types';
import { collapsedTaskMetaLineStyle, formatCollapsedTaskMetaLine, formatTaskDeadlineForMeta } from './collapsedTaskMeta';

import { colors, typeSize } from '../../theme/tokens';

const dueColors = { overdue: colors.red, due: colors.amber };

export function TaskRowMeta({ task, due, prevCompletedLabel, placedLabel }: {
  task: Task;
  due: ReturnType<typeof getTaskDueInfo> | undefined;
  prevCompletedLabel?: string | null;
  placedLabel?: string | null;
}) {
  const deadline = formatTaskDeadlineForMeta(task.deadline);
  const rest = formatCollapsedTaskMetaLine({ showRecurrence: !!task.recurrence, prevCompletedLabel });
  if (!deadline && !rest && !placedLabel) return null;

  const color = due && due.status !== 'later' ? dueColors[due.status] : undefined;
  return (
    <div style={{ ...collapsedTaskMetaLineStyle, fontSize: typeSize.meta, color: placedLabel ? colors.slateMeta : colors.ink3 }}>
      {placedLabel && <span style={{ color: colors.slateText, fontWeight: 600, whiteSpace: 'nowrap' }}>
        <Calendar size={typeSize.meta} aria-hidden="true" style={{ display: 'inline-block', verticalAlign: 'middle' }} /> {placedLabel}
      </span>}
      {placedLabel && (deadline || rest) && ' · '}
      {deadline && <span style={{ color, fontWeight: color ? 500 : undefined }}>{due?.prefix}{deadline}</span>}
      {deadline && rest && (task.recurrence ? ' ' : ' · ')}
      {rest}
    </div>
  );
}

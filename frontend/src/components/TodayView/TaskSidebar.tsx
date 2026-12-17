import { useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo } from 'react';
import { decodePlacementOnDay, moveTaskInManualOrder, sortTasksByDueTier, type getTaskDueInfo } from '@task-queue/shared';
import type { Task, Investment } from '../../types';
import { TaskEditPanel } from '../shared/TaskEditPanel';
import { useCompleteTask, useIceboxTask } from '../../hooks/useTasks';
import { useAuth } from '../../hooks/useAuth';
import { reorderPrivateTaskPlacements, reorderTasks as reorderTasksApi, type TaskReorderContext } from '../../api/tasks';
import { computePrivatePlacementUpdates, computeSharedOrderUpdates, haveSameTaskIds, mergeTasksPreservingOrder } from '../../lib/taskOrdering';
import { isFamilyInvestment } from '../../taskPolicy';
import {
  listCardInnerStyle as cardInner,
  listCardTitleStyle as titleStyle,
} from '../shared/listCardStyles';
import { TaskRowMeta } from '../shared/TaskRowMeta';
import { InlineEditableTitle, type InlineEditableTitleHandle } from '../shared/InlineEditableTitle';
import { onExpandedTaskHeaderBackgroundClick } from '../shared/expandedTaskHeader';
import { TaskCollapsedSharingIndicator } from '../shared/TaskCollapsedSharingIndicator';
import { colors, typeSize, sidebarSize } from '../../theme/tokens';
import { formatHourMinute } from './dayCalendarUtils';
import { formatLastCompletedLabel } from '@/lib/firestoreTime';

interface PlacedTaskInfo {
  startHour: number;
  duration: number;
  date: string;
  allDay?: boolean;
}

interface TaskSidebarProps {
  tasks: Task[];
  placedTasks: Record<string, PlacedTaskInfo>;
  investments: Investment[];
  expandedTaskId: string | null;
  onExpandedTaskIdChange: (taskId: string | null) => void;
  dueById: ReadonlyMap<string, ReturnType<typeof getTaskDueInfo>>;
  singleColumn?: boolean;
  reorderContext?: TaskReorderContext;
  /** While dragging a task toward the calendar, report duration (hours) for drop preview and clamping. */
  onCalendarDragFromSidebarStart?: (task: Task) => void;
  onCalendarDragFromSidebarEnd?: () => void;
}

export function TaskSidebar({
  tasks,
  placedTasks,
  investments,
  expandedTaskId,
  onExpandedTaskIdChange,
  dueById,
  singleColumn,
  reorderContext = 'me',
  onCalendarDragFromSidebarStart,
  onCalendarDragFromSidebarEnd,
}: TaskSidebarProps) {
  const titleEditorRef = useRef<InlineEditableTitleHandle>(null);
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const completeTask = useCompleteTask();
  const iceboxTask = useIceboxTask();

  const investmentMap = useMemo(
    () => new Map(investments.map(inv => [inv.id, inv.name])),
    [investments],
  );
  const investmentById = useMemo(
    () => new Map(investments.map((investment) => [investment.id, investment])),
    [investments],
  );

  // Reorder state
  const [dropGap, setDropGap] = useState<{ groupKey: string; index: number } | null>(null);
  const [dragState, setDragState] = useState<{ groupKey: string; taskId: string; index: number } | null>(null);
  const [localOrder, setLocalOrder] = useState<Task[] | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const manualTasks = localOrder && haveSameTaskIds(tasks, localOrder) ? localOrder : tasks;

  const groups = useMemo(() => {
    const byInvestment = new Map<string | null, Task[]>();
    for (const task of manualTasks) {
      const key = task.investmentId;
      if (!byInvestment.has(key)) byInvestment.set(key, []);
      byInvestment.get(key)!.push(task);
    }
    const result: { key: string; investmentId: string | null; name: string; tasks: Task[] }[] = [];
    const orphans = byInvestment.get(null);
    if (orphans && orphans.length > 0) {
      result.push({ key: '__uncategorized', investmentId: null, name: 'Uncategorized', tasks: orphans });
    }
    for (const inv of investments) {
      const group = byInvestment.get(inv.id);
      if (group && group.length > 0) {
        result.push({ key: inv.id, investmentId: inv.id, name: inv.name, tasks: group });
      }
    }
    for (const [key, group] of byInvestment) {
      if (key !== null && !investments.some(inv => inv.id === key)) {
        result.push({ key, investmentId: key, name: investmentMap.get(key) || 'Unknown', tasks: group });
      }
    }
    return result;
  }, [manualTasks, investments, investmentMap]);

  const expandedGroupKey = groups.find((group) => group.tasks.some((task) => task.id === expandedTaskId))?.key;
  useLayoutEffect(() => {
    if (!expandedGroupKey) return;
    setCollapsedGroups((prev) => prev[expandedGroupKey] ? { ...prev, [expandedGroupKey]: false } : prev);
  }, [expandedGroupKey, expandedTaskId]);

  const persistOrder = useCallback(
    async (groupTasks: Task[]) => {
      try {
        if (reorderContext === 'family') {
          const order = groupTasks.map((task, index) => ({ id: task.id, sortOrder: (index + 1) * 1000 }));
          await reorderTasksApi(order, 'family');
          return;
        }

        const investment = groupTasks[0]?.investmentId ? investmentById.get(groupTasks[0].investmentId) : undefined;
        if (investment && isFamilyInvestment(investment)) {
          const sharedOrder = computeSharedOrderUpdates(groupTasks, investment);
          const privatePlacements = computePrivatePlacementUpdates(groupTasks, uid, investment);
          if (sharedOrder.length > 0) await reorderTasksApi(sharedOrder, 'family');
          if (privatePlacements.length > 0) await reorderPrivateTaskPlacements(privatePlacements);
        } else {
          const personalOrder = groupTasks.map((task, index) => ({ id: task.id, sortOrder: (index + 1) * 1000 }));
          if (personalOrder.length > 0) await reorderTasksApi(personalOrder, 'me');
        }
      } catch (e) {
        console.error('Failed to persist task order:', e);
      }
    },
    [investmentById, reorderContext, uid],
  );

  const applyGroupReorder = useCallback((
    groupTasks: Task[],
    taskId: string,
    targetId: string,
    after: boolean,
  ) => {
    const reorderedGroup = moveTaskInManualOrder(groupTasks, taskId, targetId, after);
    if (reorderedGroup === groupTasks) return;

    const groupIds = new Set(groupTasks.map((task) => task.id));
    let nextGroupIndex = 0;
    const merged = manualTasks.map((task) => (
      groupIds.has(task.id) ? reorderedGroup[nextGroupIndex++]! : task
    ));

    setLocalOrder(merged);
    persistOrder(reorderedGroup);
  }, [manualTasks, persistOrder]);

  const handleDragStart = (e: React.DragEvent, task: Task, groupKey: string, index: number) => {
    e.dataTransfer.setData('task-id', task.id);
    e.dataTransfer.setData('task-reorder', task.id);
    e.dataTransfer.effectAllowed = 'move';
    setDragState({ groupKey, taskId: task.id, index });
    onCalendarDragFromSidebarStart?.(task);
  };

  const handleDragOver = useCallback((e: React.DragEvent, groupKey: string, index: number) => {
    if (!e.dataTransfer.types.includes('task-reorder')) return;
    if (!dragState || dragState.groupKey !== groupKey) return;
    e.preventDefault();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    setDropGap({ groupKey, index: e.clientY < midY ? index : index + 1 });
  }, [dragState]);

  const handleDropOnGroup = useCallback((
    e: React.DragEvent,
    groupKey: string,
    groupTasks: Task[],
    targetId: string,
    targetIndex: number,
  ) => {
    if (dragState?.groupKey === groupKey && e.dataTransfer.getData('task-reorder') === dragState.taskId) {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const after = e.clientY >= rect.top + rect.height / 2;
      const gapIndex = targetIndex + Number(after);
      if (gapIndex !== dragState.index && gapIndex !== dragState.index + 1) {
        applyGroupReorder(groupTasks, dragState.taskId, targetId, after);
      }
    }
    setDropGap(null);
    setDragState(null);
  }, [applyGroupReorder, dragState]);

  const handleDragEnd = useCallback(() => {
    setDragState(null);
    setDropGap(null);
    onCalendarDragFromSidebarEnd?.();
  }, [onCalendarDragFromSidebarEnd]);

  useEffect(() => {
    if (!localOrder || dragState !== null) return;

    if (!haveSameTaskIds(tasks, localOrder)) {
      setLocalOrder(null);
      return;
    }

    setLocalOrder((current) => {
      if (!current) return current;
      const merged = mergeTasksPreservingOrder(tasks, current);
      const changed = merged.some((task, index) => task !== current[index]);
      return changed ? merged : current;
    });
  }, [tasks, dragState, localOrder]);

  useEffect(() => {
    setCollapsedGroups((prev) => {
      const next = { ...prev };
      let changed = false;
      const validKeys = new Set(groups.map((group) => group.key));
      for (const key of Object.keys(next)) {
        if (!validKeys.has(key)) {
          delete next[key];
          changed = true;
        }
      }
      for (const group of groups) {
        if (!(group.key in next)) {
          next[group.key] = false;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [groups]);

  if (tasks.length === 0) {
    return (
      <div style={emptyStyle}>
        No tasks in this view.
      </div>
    );
  }

  return (
    <div style={{ columns: singleColumn ? 1 : '2 320px', columnGap: '12px' }}>
      {groups.map((group) => (
        <div key={group.key} style={singleColumn ? groupBox : { breakInside: 'avoid', marginBottom: 12 }}>
          <button
            type="button"
            aria-expanded={!collapsedGroups[group.key]}
            onClick={() => {
              if (expandedGroupKey === group.key && !collapsedGroups[group.key]) onExpandedTaskIdChange(null);
              setCollapsedGroups((prev) => ({ ...prev, [group.key]: !prev[group.key] }));
            }}
            style={singleColumn ? groupHeaderButton : { ...groupHeaderButton, background: 'transparent', padding: '6px 2px 0' }}
          >
            <span style={groupCaret} aria-hidden="true">{collapsedGroups[group.key] ? '▸' : '▾'}</span>
            <span style={groupHeader}>{group.name}</span>
            <span style={singleColumn ? groupCount : { ...groupCount, marginLeft: 0 }}>{group.tasks.length}</span>
          </button>
          {!collapsedGroups[group.key] && <div style={singleColumn ? undefined : { ...groupBox, marginTop: 6, marginBottom: 0 }}>
          {sortTasksByDueTier(group.tasks, (task) => dueById.get(task.id) ?? null).map((task, idx) => {
            const isEditing = expandedTaskId === task.id;
            const placement = placedTasks[task.id];
            const decoded = placement && decodePlacementOnDay(placement, placement.date);
            const isPlaced = !!decoded;
            const placedLabel = decoded && [
              new Date(`${decoded.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' }),
              !decoded.allDay && formatHourMinute(decoded.startHour).replace(/(am|pm)$/, (period) => ` ${period.toUpperCase()}`),
            ].filter(Boolean).join(' ');
            const prevStr = task.lastOccurrenceCompletedAt
              ? `last completed ${formatLastCompletedLabel(task.lastOccurrenceCompletedAt)}`
              : null;
            const showGapBefore = !!dragState
              && dragState.groupKey === group.key
              && dropGap?.groupKey === group.key
              && dropGap.index === idx
              && dropGap.index !== dragState.index
              && dropGap.index !== dragState.index + 1;

            return (
              <div key={task.id}>
                {showGapBefore && <div style={dropIndicatorLine} />}
                <div
                  data-task-row-id={task.id}
                  draggable
                  onDragStart={(e) => handleDragStart(e, task, group.key, idx)}
                  onDragOver={(e) => handleDragOver(e, group.key, idx)}
                  onDragLeave={() => setDropGap((current) => (
                    current?.groupKey === group.key ? null : current
                  ))}
                  onDrop={(e) => handleDropOnGroup(e, group.key, group.tasks, task.id, idx)}
                  onDragEnd={handleDragEnd}
                  style={{
                    borderTop: singleColumn || idx > 0 ? `1px solid ${colors.lineSoft}` : undefined,
                    cursor: 'grab',
                    background: isPlaced ? colors.placedRowTint : colors.surface,
                    opacity: dragState?.taskId === task.id ? 0.4 : undefined,
                  }}
                >
                  <div
                    style={{ ...cardInner, padding: sidebarSize.rowPadding, minHeight: sidebarSize.rowMinHeight, boxSizing: 'border-box' }}
                    onClick={(e) =>
                      onExpandedTaskHeaderBackgroundClick(e, isEditing, () =>
                        onExpandedTaskIdChange(null),
                      )
                    }
                  >
                    <div
                      style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere', cursor: isEditing ? undefined : 'pointer' }}
                      onClick={isEditing ? undefined : () => onExpandedTaskIdChange(task.id)}
                    >
                      {isEditing ? (
                        <InlineEditableTitle
                          ref={titleEditorRef}
                          taskId={task.id}
                          initialTitle={task.title}
                          style={{ ...titleStyle, color: colors.ink, fontSize: typeSize.body }}
                        />
                      ) : (
                        <>
                          <span style={{ ...titleStyle, color: colors.ink, fontSize: typeSize.body }}>
                            {task.title}
                          </span>
                          <TaskRowMeta task={task} due={dueById.get(task.id)} prevCompletedLabel={prevStr} placedLabel={placedLabel} />
                        </>
                      )}
                    </div>
                    <TaskCollapsedSharingIndicator
                      task={task}
                      familyVisibleParent={
                        task.investmentId
                          ? investmentById.get(task.investmentId)?.familyVisible === true
                          : false
                      }
                      viewerUid={uid}
                      viewerEmail={user?.email}
                    />
                  </div>
                  {isEditing && (
                    <TaskEditPanel
                      titleEditorRef={titleEditorRef}
                      task={task}
                      onClose={() => onExpandedTaskIdChange(null)}
                      onComplete={(id) => completeTask.mutate(id)}
                      onIcebox={(id) => iceboxTask.mutate(id)}
                      seamless
                    />
                  )}
                </div>
              </div>
            );
          })}
          {dragState?.groupKey === group.key
            && dropGap?.groupKey === group.key
            && dropGap.index === group.tasks.length
            && dropGap.index !== dragState.index + 1
            && <div style={dropIndicatorLine} />}
          </div>}
        </div>
      ))}
    </div>
  );
}

const groupBox: React.CSSProperties = {
  breakInside: 'avoid',
  marginBottom: '12px',
  border: `1px solid ${colors.line}`,
  borderRadius: sidebarSize.groupRadius,
  overflow: 'hidden',
  background: colors.surface,
};

const groupHeaderButton: React.CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  border: 'none',
  background: colors.surface,
  padding: '7px 10px',
  textAlign: 'left',
  cursor: 'pointer',
};

const groupHeader: React.CSSProperties = {
  minWidth: 0,
  overflowWrap: 'anywhere',
  fontSize: typeSize.group,
  color: colors.ink,
  fontWeight: 700,
};

const groupCount: React.CSSProperties = {
  marginLeft: 'auto',
  flexShrink: 0,
  fontSize: typeSize.meta,
  fontWeight: 500,
  color: colors.ink3,
};

const groupCaret: React.CSSProperties = {
  width: '10px',
  textAlign: 'center',
  color: colors.ink3,
  fontSize: '11px',
};

const emptyStyle: React.CSSProperties = {
  padding: '20px',
  color: colors.ink3,
  fontStyle: 'italic',
  fontSize: '14px',
  textAlign: 'center',
};

const dropIndicatorLine: React.CSSProperties = {
  height: '3px',
  background: colors.ink,
  borderRadius: '2px',
  margin: '2px 0',
};


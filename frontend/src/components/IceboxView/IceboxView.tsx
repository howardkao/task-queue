import { colors, radius, typeSize, shadow } from '../../theme/tokens';
import { useState, useMemo } from 'react';
import { isTriaged, isUntriaged } from '@task-queue/shared';
import { useIceboxedTasks, useReactivateTask, useDeleteTask, useUpdateTask } from '../../hooks/useTasks';
import { useInvestments } from '../../hooks/useInvestments';
import { useAuth } from '../../hooks/useAuth';
import type { Task } from '../../types';
import { listCardTitleStyle } from '../shared/listCardStyles';
import {
  collapsedTaskMetaLineStyle,
  formatCollapsedTaskMetaLine,
  formatTaskDeadlineForMeta,
} from '../shared/collapsedTaskMeta';
import { TaskCollapsedSharingIndicator } from '../shared/TaskCollapsedSharingIndicator';

export function IceboxView() {
  const { data: tasks = [], isLoading } = useIceboxedTasks();
  const { data: investments = [] } = useInvestments('active');
  const { user } = useAuth();
  const investmentById = useMemo(
    () => new Map(investments.map((inv) => [inv.id, inv])),
    [investments],
  );
  const reactivateTask = useReactivateTask();
  const deleteTask = useDeleteTask();
  const updateTask = useUpdateTask();
  const vitalTasks = tasks.filter(t => isTriaged(t) && t.vital === true);
  const otherTasks = tasks.filter(t => isTriaged(t) && t.vital === false);
  const needImportanceTasks = tasks.filter(isUntriaged);

  return (
    <div style={{ height: '100%', overflowY: 'auto', boxSizing: 'border-box', padding: '20px 24px', maxWidth: '800px', margin: '0 auto', background: colors.paper, color: colors.ink, '--slice-red': colors.red } as React.CSSProperties}>
      <h2 style={sectionHeader}>
        Icebox ({tasks.length} task{tasks.length !== 1 ? 's' : ''})
      </h2>

      {isLoading && (
        <div style={{ textAlign: 'center', padding: '40px', color: colors.ink3 }}>Loading...</div>
      )}

      {!isLoading && tasks.length === 0 && (
        <div style={{
          textAlign: 'center', padding: '40px 20px',
          color: colors.ink3, fontStyle: 'italic', fontSize: typeSize.body,
        }}>
          Nothing on ice.
        </div>
      )}

      {vitalTasks.length > 0 && (
        <>
          <h3 style={groupHeader}>Vital</h3>
          {vitalTasks.map(t => (
            <IceboxCard
              key={t.id}
              task={t}
              onReactivate={reactivateTask}
              onDelete={deleteTask}
              familyVisibleParent={
                t.investmentId ? investmentById.get(t.investmentId)?.familyVisible === true : false
              }
              viewerUid={user?.uid ?? ''}
              viewerEmail={user?.email}
            />
          ))}
        </>
      )}

      {otherTasks.length > 0 && (
        <>
          <h3 style={groupHeader}>Other</h3>
          {otherTasks.map(t => (
            <IceboxCard
              key={t.id}
              task={t}
              onReactivate={reactivateTask}
              onDelete={deleteTask}
              familyVisibleParent={
                t.investmentId ? investmentById.get(t.investmentId)?.familyVisible === true : false
              }
              viewerUid={user?.uid ?? ''}
              viewerEmail={user?.email}
            />
          ))}
        </>
      )}

      {needImportanceTasks.length > 0 && (
        <>
          <h3 style={groupHeader}>Set importance</h3>
          {needImportanceTasks.map(t => (
            <IceboxCard
              key={t.id}
              task={t}
              onReactivate={reactivateTask}
              onDelete={deleteTask}
              onSetVital={(v) => updateTask.mutate({ id: t.id, data: { vital: v } })}
              familyVisibleParent={
                t.investmentId ? investmentById.get(t.investmentId)?.familyVisible === true : false
              }
              viewerUid={user?.uid ?? ''}
              viewerEmail={user?.email}
            />
          ))}
        </>
      )}
    </div>
  );
}

function IceboxCard({ task, onReactivate, onDelete, onSetVital, familyVisibleParent, viewerUid, viewerEmail }: {
  task: Task;
  onReactivate: { mutate: (args: { id: string }) => void };
  onDelete: { mutate: (id: string) => void };
  /** When set, show Vital / Other to resolve null `vital` while still iceboxed. */
  onSetVital?: (vital: boolean) => void;
  familyVisibleParent: boolean;
  viewerUid: string;
  viewerEmail: string | null | undefined;
}) {
  const [confirming, setConfirming] = useState(false);
  const deadlineLabel = formatTaskDeadlineForMeta(task.deadline);
  const collapsedMeta = formatCollapsedTaskMetaLine({
    deadlineLabel,
    showRecurrence: !!task.recurrence,
    prevCompletedLabel: null,
  });

  return (
    <div style={cardStyle}>
      <div style={{ flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <span style={listCardTitleStyle}>{task.title}</span>
          </div>
          <TaskCollapsedSharingIndicator
            task={task}
            familyVisibleParent={familyVisibleParent}
            viewerUid={viewerUid}
            viewerEmail={viewerEmail}
          />
        </div>
        {collapsedMeta && (
          <div style={collapsedTaskMetaLineStyle}>{collapsedMeta}</div>
        )}
      </div>
      <div style={{ display: 'flex', gap: '6px', flexShrink: 0, flexWrap: 'wrap', alignItems: 'center' }}>
        {onSetVital && (
          <>
            <button type="button" onClick={() => onSetVital(true)} style={iceboxVitalBtnStyle} title="Mark as vital">
              Vital
            </button>
            <button type="button" onClick={() => onSetVital(false)} style={iceboxOtherBtnStyle} title="Mark as other">
              Other
            </button>
            <span style={iceboxImportanceDividerStyle} aria-hidden>|</span>
          </>
        )}
        <button
          type="button"
          onClick={() => onReactivate.mutate({ id: task.id })}
          style={actionBtn}
          title={isUntriaged(task) ? 'Reactivate into the inbox' : 'Reactivate into the backlog'}
        >
          Reactivate
        </button>
        {!confirming ? (
          <button
            onClick={() => setConfirming(true)}
            className="hover:text-[var(--slice-red)]!"
            style={{ ...actionBtn, color: colors.ink3, borderColor: 'transparent', background: 'transparent' }}
            title="Delete permanently"
          >
            Delete
          </button>
        ) : (
          <button
            onClick={() => { onDelete.mutate(task.id); setConfirming(false); }}
            style={{ ...actionBtn, background: colors.red, color: colors.surface, borderColor: colors.red }}
          >
            Confirm
          </button>
        )}
      </div>
    </div>
  );
}

const sectionHeader: React.CSSProperties = {
  fontSize: typeSize.display,
  color: colors.ink,
  marginBottom: '12px',
  fontWeight: 700,
};

const groupHeader: React.CSSProperties = {
  fontSize: typeSize.section,
  color: colors.ink,
  fontWeight: 700,
  marginTop: '16px',
  marginBottom: '8px',
};

const cardStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '12px',
  padding: '10px 14px',
  background: colors.surface,
  border: `1px solid ${colors.line}`,
  borderRadius: radius.button,
  marginBottom: '6px',
  boxShadow: shadow.card,
};

const actionBtn: React.CSSProperties = {
  padding: '4px 10px',
  border: `1px solid ${colors.controlBorder}`,
  borderRadius: radius.chip,
  background: colors.surface,
  cursor: 'pointer',
  fontSize: typeSize.meta,
  fontWeight: 700,
  color: colors.ink,
  fontFamily: 'inherit',
  transition: 'all 0.15s ease',
};

const iceboxVitalBtnStyle: React.CSSProperties = {
  padding: '4px 10px',
  border: `1px solid ${colors.controlBorder}`,
  borderRadius: radius.pill,
  background: 'transparent',
  cursor: 'pointer',
  fontSize: typeSize.meta,
  fontWeight: 600,
  color: colors.ink2,
  fontFamily: 'inherit',
};

const iceboxOtherBtnStyle: React.CSSProperties = {
  ...iceboxVitalBtnStyle,
};

const iceboxImportanceDividerStyle: React.CSSProperties = {
  color: colors.ink3,
  fontSize: typeSize.body,
  fontWeight: 300,
  userSelect: 'none',
  lineHeight: '26px',
  padding: '0 2px',
};

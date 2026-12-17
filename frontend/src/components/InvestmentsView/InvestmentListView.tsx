import { colors, radius, typeSize, listSize } from '../../theme/tokens';
import { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import { useInvestments, useCreateInvestment, useSetInvestmentStatus, useDeleteInvestment, useReorderInvestments } from '../../hooks/useInvestments';
import { useTasks, useCompleteTask, useIceboxTask } from '../../hooks/useTasks';
import { useIsMobile } from '../../hooks/useViewport';
import { useAuth } from '../../hooks/useAuth';
import type { Investment, Task } from '../../types';
import { TaskEditPanel } from '../shared/TaskEditPanel';
import { InlineEditableTitle, type InlineEditableTitleHandle } from '../shared/InlineEditableTitle';
import { onExpandedTaskHeaderBackgroundClick } from '../shared/expandedTaskHeader';
import { isTaskVisibleInMe } from '../../taskPolicy';

interface InvestmentListViewProps {
  onOpenInvestment: (id: string) => void;
}

export function InvestmentListView({ onOpenInvestment }: InvestmentListViewProps) {
  const isMobile = useIsMobile();
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const { data: investments = [], isLoading } = useInvestments();
  const { data: activeTasks = [] } = useTasks({ status: 'active' });
  const createInvestment = useCreateInvestment();
  const setStatus = useSetInvestmentStatus();
  const deleteInvestment = useDeleteInvestment();
  const reorderInvestments = useReorderInvestments();
  const titleEditorRef = useRef<InlineEditableTitleHandle>(null);
  const completeTask = useCompleteTask();
  const iceboxTask = useIceboxTask();
  const [newName, setNewName] = useState('');
  const [showInput, setShowInput] = useState(false);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [localInvestments, setLocalInvestments] = useState<Investment[] | null>(null);
  const [dragState, setDragState] = useState<{ section: 'active' | 'on_hold'; index: number } | null>(null);
  const [dropGap, setDropGap] = useState<{ section: 'active' | 'on_hold'; index: number } | null>(null);

  const displayInvestments = localInvestments || investments;
  const activeInvestments = useMemo(
    () => displayInvestments.filter((investment) => investment.status === 'active'),
    [displayInvestments],
  );
  const holdInvestments = useMemo(
    () => displayInvestments.filter((investment) => investment.status === 'on_hold'),
    [displayInvestments],
  );

  const investmentById = useMemo(
    () => new Map(investments.map((inv) => [inv.id, inv])),
    [investments],
  );
  const { taskCountsByInvestment, unassignedTasks } = useMemo(() => {
    const counts = new Map<string, number>();
    const unassigned: Task[] = [];
    for (const task of activeTasks) {
      if (!task.investmentId) {
        // Apply visibility: only show tasks visible to the current user
        if (isTaskVisibleInMe(task, undefined, uid)) {
          unassigned.push(task);
        }
        continue;
      }
      const inv = investmentById.get(task.investmentId);
      if (isTaskVisibleInMe(task, inv, uid)) {
        counts.set(task.investmentId, (counts.get(task.investmentId) || 0) + 1);
      }
    }
    return { taskCountsByInvestment: counts, unassignedTasks: unassigned };
  }, [activeTasks, investmentById, uid]);

  const handleCreate = () => {
    if (!newName.trim()) return;
    createInvestment.mutate({ name: newName.trim() });
    setNewName('');
    setShowInput(false);
  };

  useEffect(() => {
    if (!localInvestments || dragState !== null) return;
    if (localInvestments.length !== investments.length) {
      setLocalInvestments(null);
      return;
    }
    const latestById = new Map(investments.map((investment) => [investment.id, investment]));
    const merged = localInvestments.map((investment) => latestById.get(investment.id) ?? investment);
    const changed = merged.some((investment, index) => investment !== localInvestments[index]);
    if (changed) setLocalInvestments(merged);
  }, [dragState, investments, localInvestments]);

  const persistInvestmentOrder = useCallback((ordered: Investment[]) => {
    reorderInvestments.mutate(ordered.map((investment, index) => ({
      id: investment.id,
      rank: (index + 1) * 1000,
    })));
  }, [reorderInvestments]);

  const applyInvestmentReorder = useCallback((
    sectionItems: Investment[],
    fromIdx: number,
    toIdx: number,
  ) => {
    const reorderedSection = [...sectionItems];
    const [moved] = reorderedSection.splice(fromIdx, 1);
    reorderedSection.splice(toIdx, 0, moved);

    const sectionIds = new Set(sectionItems.map((investment) => investment.id));
    let nextSectionIndex = 0;
    const merged = displayInvestments.map((investment) => (
      sectionIds.has(investment.id) ? reorderedSection[nextSectionIndex++]! : investment
    ));

    setLocalInvestments(merged);
    persistInvestmentOrder(merged);
    setDragState(null);
    setDropGap(null);
  }, [displayInvestments, persistInvestmentOrder]);

  const handleInvestmentDragStart = useCallback((section: 'active' | 'on_hold', index: number) => (e: React.DragEvent) => {
    e.dataTransfer.setData('investment-reorder', `${section}:${index}`);
    e.dataTransfer.effectAllowed = 'move';
    setDragState({ section, index });
  }, []);

  const handleInvestmentDragOver = useCallback((section: 'active' | 'on_hold', index: number) => (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('investment-reorder')) return;
    if (!dragState || dragState.section !== section) return;
    e.preventDefault();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    setDropGap({ section, index: e.clientY < midY ? index : index + 1 });
  }, [dragState]);

  const handleInvestmentDrop = useCallback((section: 'active' | 'on_hold', sectionItems: Investment[]) => () => {
    if (!dragState || !dropGap || dragState.section !== section || dropGap.section !== section) {
      setDragState(null);
      setDropGap(null);
      return;
    }
    const toIdx = dropGap.index > dragState.index ? dropGap.index - 1 : dropGap.index;
    if (toIdx !== dragState.index) {
      applyInvestmentReorder(sectionItems, dragState.index, toIdx);
      return;
    }
    setDragState(null);
    setDropGap(null);
  }, [applyInvestmentReorder, dragState, dropGap]);

  const handleInvestmentDragEnd = useCallback(() => {
    setDragState(null);
    setDropGap(null);
  }, []);

  return (
    <div style={{ height: '100%', overflowY: 'auto', boxSizing: 'border-box', padding: '20px 24px', maxWidth: '1100px', margin: '0 auto', background: colors.paper, color: colors.ink, ...hoverVars }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px', flexWrap: 'wrap' }}>
        <h1 style={{ flex: 1, fontSize: typeSize.display, fontWeight: 700 }}>Investments</h1>
        {!showInput ? (
          <button onClick={() => setShowInput(true)} style={{ ...btnStyle, borderRadius: radius.pill }}>+ New investment</button>
        ) : (
          <div style={{ display: 'flex', gap: '8px', flex: 1, minWidth: 0, ...(isMobile ? { flexBasis: '100%' } : {}) }}>
            <input
              type="text"
              value={newName}
              onChange={e => setNewName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleCreate()}
              aria-label="Investment name"
              placeholder="Investment name..."
              autoFocus
              style={inputStyle}
            />
            <button onClick={handleCreate} style={{ ...btnStyle, background: colors.ink, color: colors.surface, borderColor: colors.ink }}>Create</button>
            <button onClick={() => { setShowInput(false); setNewName(''); }} style={{ ...btnStyle, color: colors.ink3 }}>Cancel</button>
          </div>
        )}
      </div>

      {isLoading && (
        <div style={{ textAlign: 'center', padding: '40px', color: colors.ink3 }}>Loading...</div>
      )}

      {!isLoading && (
        <div style={{ display: 'flex', gap: '24px', alignItems: 'flex-start', flexDirection: isMobile ? 'column' : 'row' }}>
          {/* Left: investment lists */}
          <div style={{ flex: 1, minWidth: 0, width: isMobile ? '100%' : undefined }}>
            <h2 style={sectionHeader}>Active <span style={countStyle}>{activeInvestments.length}</span></h2>
            <div style={panelStyle}>
              {activeInvestments.length === 0 && <div style={emptyStyle}>No active investments</div>}
              {activeInvestments.map((inv, index) => (
                <div key={inv.id} style={{ borderTop: index > 0 ? `1px solid ${colors.lineSoft}` : undefined }}>
                  {dropGap?.section === 'active' && dropGap.index === index && <div style={dropIndicatorLine} />}
                  <InvestmentRow
                    investment={inv}
                    taskCount={taskCountsByInvestment.get(inv.id) || 0}
                    draggable
                    isDragging={dragState?.section === 'active' && dragState.index === index}
                    onDragStart={handleInvestmentDragStart('active', index)}
                    onDragOver={handleInvestmentDragOver('active', index)}
                    onDrop={handleInvestmentDrop('active', activeInvestments)}
                    onDragEnd={handleInvestmentDragEnd}
                    onOpen={() => onOpenInvestment(inv.id)}
                    onToggle={() => setStatus.mutate({ id: inv.id, status: 'on_hold' })}
                    onDelete={() => deleteInvestment.mutate(inv.id)}
                  />
                </div>
              ))}
              {dropGap?.section === 'active'
                && dropGap.index === activeInvestments.length
                && dragState?.section === 'active'
                && dropGap.index !== dragState.index + 1
                && <div style={dropIndicatorLine} />}
            </div>

            {holdInvestments.length > 0 && (
              <div style={{ marginTop: '20px' }}>
                <h2 style={sectionHeader}>On Hold <span style={countStyle}>{holdInvestments.length}</span></h2>
                <div style={panelStyle}>
                  {holdInvestments.map((inv, index) => (
                    <div key={inv.id} style={{ borderTop: index > 0 ? `1px solid ${colors.lineSoft}` : undefined }}>
                      {dropGap?.section === 'on_hold' && dropGap.index === index && <div style={dropIndicatorLine} />}
                      <InvestmentRow
                        investment={inv}
                        taskCount={taskCountsByInvestment.get(inv.id) || 0}
                        draggable
                        isDragging={dragState?.section === 'on_hold' && dragState.index === index}
                        onDragStart={handleInvestmentDragStart('on_hold', index)}
                        onDragOver={handleInvestmentDragOver('on_hold', index)}
                        onDrop={handleInvestmentDrop('on_hold', holdInvestments)}
                        onDragEnd={handleInvestmentDragEnd}
                        onOpen={() => onOpenInvestment(inv.id)}
                        onToggle={() => setStatus.mutate({ id: inv.id, status: 'active' })}
                        onDelete={() => deleteInvestment.mutate(inv.id)}
                      />
                    </div>
                  ))}
                  {dropGap?.section === 'on_hold'
                    && dropGap.index === holdInvestments.length
                    && dragState?.section === 'on_hold'
                    && dropGap.index !== dragState.index + 1
                    && <div style={dropIndicatorLine} />}
                </div>
              </div>
            )}
          </div>

          {/* Right: uncategorized tasks */}
          <div style={{ width: isMobile ? '100%' : '340px', flexShrink: 0 }}>
            <h2 style={sectionHeader}>Uncategorized Tasks <span style={countStyle}>{unassignedTasks.length}</span></h2>
            <div style={panelStyle}>
              {unassignedTasks.length === 0 && (
                <div style={emptyStyle}>All tasks are assigned to investments</div>
              )}
              {unassignedTasks.map((task, index) => {
                const isEditing = expandedTaskId === task.id;
                return (
                  <div key={task.id} data-task-row-id={task.id} style={{ borderTop: index > 0 ? `1px solid ${colors.lineSoft}` : undefined }}>
                    <div
                      style={{ display: 'flex', alignItems: 'center' }}
                      onClick={(e) =>
                        onExpandedTaskHeaderBackgroundClick(e, isEditing, () =>
                          setExpandedTaskId(null),
                        )
                      }
                    >
                      <div
                        onClick={isEditing ? undefined : () => setExpandedTaskId(task.id)}
                        style={{ ...unassignedTaskTitleStyle, flex: 1, minWidth: 0, cursor: isEditing ? undefined : 'pointer' }}
                      >
                        {isEditing ? (
                          <InlineEditableTitle ref={titleEditorRef} taskId={task.id} initialTitle={task.title} style={unassignedTaskTitleStyle} />
                        ) : (
                          <span>{task.title}</span>
                        )}
                      </div>
                    </div>
                    {isEditing && (
                      <TaskEditPanel
                        titleEditorRef={titleEditorRef}
                        task={task}
                        onClose={() => setExpandedTaskId(null)}
                        onComplete={(id) => completeTask.mutate(id)}
                        onIcebox={(id) => iceboxTask.mutate(id)}
                        seamless
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function InvestmentRow({
  investment,
  taskCount,
  draggable,
  isDragging,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onOpen,
  onToggle,
  onDelete,
}: {
  investment: Investment;
  taskCount: number;
  draggable?: boolean;
  isDragging?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: () => void;
  onDragEnd?: () => void;
  onOpen: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  return (
    <div
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      style={{
        ...rowStyle,
        cursor: 'grab',
        ...(isDragging ? { opacity: 0.45 } : {}),
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div onClick={onOpen} style={nameStyle}>{investment.name}</div>
        <div style={metaStyle}>
          {taskCount} active task{taskCount !== 1 ? 's' : ''}
          {investment.familyVisible && <span> · Shared with family</span>}
        </div>
      </div>
      <button onClick={onToggle} className="hover:bg-[var(--slice-hover)]!" style={quietButtonStyle}>
        {investment.status === 'active' ? 'Put on Hold' : 'Reactivate'}
      </button>
      {!confirmingDelete ? (
        <button
          onClick={() => setConfirmingDelete(true)}
          className="hover:text-[var(--slice-red)]!" style={{ ...quietButtonStyle, color: colors.ink3 }}
        >
          Delete
        </button>
      ) : (
        <button
          onClick={onDelete}
          style={{ ...quietButtonStyle, background: colors.red, color: colors.surface }}
        >
          Confirm
        </button>
      )}
    </div>
  );
}

const hoverVars = { '--slice-red': colors.red, '--slice-hover': colors.quietHover } as React.CSSProperties;

const panelStyle: React.CSSProperties = {
  background: colors.surface,
  border: `1px solid ${colors.line}`,
  borderRadius: radius.card,
};

const rowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  padding: '14px 16px',
};

const dropIndicatorLine: React.CSSProperties = {
  height: '3px',
  background: colors.ink,
  borderRadius: '2px',
  margin: '2px 0 6px',
};

const nameStyle: React.CSSProperties = {
  fontSize: listSize.investmentTitle,
  fontWeight: 600,
  color: colors.ink,
  cursor: 'pointer',
  marginBottom: '4px',
};

const metaStyle: React.CSSProperties = {
  fontSize: typeSize.calendarTitle,
  color: colors.ink3,
};

const sectionHeader: React.CSSProperties = {
  fontSize: typeSize.group,
  color: colors.ink,
  marginBottom: '12px',
  fontWeight: 700,
};

const countStyle: React.CSSProperties = { color: colors.ink3, fontWeight: 500 };

const emptyStyle: React.CSSProperties = {
  padding: '16px',
  color: colors.ink3,
  fontStyle: 'italic',
  fontSize: typeSize.body,
};

const btnStyle: React.CSSProperties = {
  display: 'inline-block',
  padding: '6px 14px',
  border: `1px solid ${colors.controlBorder}`,
  borderRadius: radius.button,
  background: colors.surface,
  cursor: 'pointer',
  fontSize: listSize.controlText,
  fontWeight: 600,
  color: colors.ink,
  fontFamily: 'inherit',
};

const quietButtonStyle: React.CSSProperties = {
  ...btnStyle,
  padding: '4px 10px',
  border: 'none',
  background: 'transparent',
  color: colors.ink2,
};

const inputStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  padding: '8px 12px',
  border: `1px solid ${colors.controlBorder}`,
  borderRadius: radius.button,
  fontSize: typeSize.body,
  fontFamily: 'inherit',
  color: colors.ink,
  background: colors.surface,
};

const unassignedTaskTitleStyle: React.CSSProperties = {
  padding: '10px 12px',
  fontSize: typeSize.body,
  fontWeight: 500,
  color: colors.ink,
  cursor: 'pointer',
};

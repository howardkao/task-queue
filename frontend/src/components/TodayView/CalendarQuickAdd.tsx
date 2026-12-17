import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { colors, radius } from '../../theme/tokens';
import type { CSSProperties, FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../hooks/useAuth';
import { useCreateTask, useDeleteTask } from '../../hooks/useTasks';
import { useIsMobile } from '../../hooks/useViewport';
import { useToast } from '../shared/Toast';
import { SLOT_HEIGHT } from './dayCalendarConstants';
import type { CalendarQuickAddSlot } from './dayCalendarTypes';
import { formatHourMinute } from './dayCalendarUtils';

interface CalendarQuickAddProps {
  slot: CalendarQuickAddSlot;
  draftTop: number;
  columnInset: number;
  insideColumn: boolean;
  forFamily: boolean;
  onSlotChange: (slot: CalendarQuickAddSlot | null) => void;
}

const fieldStyle: CSSProperties = {
  border: '1px solid #E7E3DF', borderRadius: '8px', padding: '8px 10px',
  background: '#fff', color: '#1D212B', fontFamily: 'inherit', minWidth: 0,
};
const buttonStyle: CSSProperties = {
  border: '1px solid #E7E3DF', borderRadius: '8px', padding: '7px 11px',
  background: '#fff', color: '#1D212B', fontFamily: 'inherit', fontSize: '12px', cursor: 'pointer',
};

export function CalendarQuickAdd({
  slot, draftTop, columnInset, insideColumn, forFamily, onSlotChange,
}: CalendarQuickAddProps) {
  const { dateKey, startHour, anchor } = slot;
  const isMobile = useIsMobile();
  const { user } = useAuth();
  const createTask = useCreateTask();
  const deleteTask = useDeleteTask();
  const { showToast } = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const whenId = useId();
  const [title, setTitle] = useState('');
  const [vital, setVital] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [notes, setNotes] = useState('');

  const day = new Date(`${dateKey}T00:00:00`);
  const dateLabel = day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const start = formatHourMinute(startHour).replace(':00', '');
  const end = formatHourMinute((startHour + 0.5) % 24).replace(':00', '');
  const timeRange = `${start.slice(-2) === end.slice(-2) ? start.slice(0, -2) : start}–${end}`;
  const taskTitle = title.trim() || 'New task';

  useLayoutEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const viewport = window.visualViewport;
    const positionForm = () => {
      const gap = 8;
      const viewLeft = (viewport?.offsetLeft ?? 0) + gap;
      const viewTop = (viewport?.offsetTop ?? 0) + gap;
      const viewRight = viewLeft + (viewport?.width ?? document.documentElement.clientWidth) - 2 * gap;
      const viewBottom = viewTop + (viewport?.height ?? window.innerHeight) - 2 * gap;
      const rect = anchor.getBoundingClientRect();
      const width = Math.min(viewRight - viewLeft, isMobile ? Infinity : 320,
        insideColumn && !isMobile ? rect.width - 2 * gap : Infinity);
      form.style.width = `${width}px`;
      form.style.maxHeight = `${viewBottom - viewTop}px`;

      // The form is portaled so the scrolling calendar and sticky headers cannot clip it.
      const rightOfColumn = rect.right + gap;
      const leftOfColumn = rect.left - columnInset - gap - width;
      const preferredLeft = insideColumn ? rect.right - gap - width
        : rightOfColumn + width <= viewRight ? rightOfColumn : leftOfColumn;
      const left = isMobile ? viewLeft : Math.max(viewLeft, Math.min(preferredLeft, viewRight - width));
      const bottomAlignedTop = viewBottom - form.offsetHeight;
      const top = isMobile ? bottomAlignedTop : Math.min(rect.top, bottomAlignedTop);
      form.style.left = `${left}px`;
      form.style.top = `${Math.max(viewTop, top)}px`;
    };

    positionForm();
    const observer = new ResizeObserver(positionForm);
    observer.observe(form);
    observer.observe(anchor);
    window.addEventListener('scroll', positionForm, true);
    window.addEventListener('resize', positionForm);
    viewport?.addEventListener('resize', positionForm);
    viewport?.addEventListener('scroll', positionForm);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', positionForm, true);
      window.removeEventListener('resize', positionForm);
      viewport?.removeEventListener('resize', positionForm);
      viewport?.removeEventListener('scroll', positionForm);
    };
  }, [anchor, columnInset, insideColumn, isMobile]);

  useLayoutEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (formRef.current?.contains(event.target) || anchor.contains(event.target)) return;
      onSlotChange(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      onSlotChange(null);
      anchor.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [anchor, onSlotChange]);

  const closeAndRestoreFocus = () => {
    onSlotChange(null);
    anchor.focus({ preventScroll: true });
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (createTask.isPending || !user) return;
    try {
      const task = await createTask.mutateAsync({
        title: taskTitle,
        notes: notes.trim(),
        vital,
        placement: { date: dateKey, startHour, duration: 0.5 },
        ...(forFamily ? { familyPinned: true, assigneeUids: [user.uid] } : {}),
      });
      if (formRef.current) closeAndRestoreFocus();
      const weekday = day.toLocaleDateString('en-US', { weekday: 'long' });
      showToast(`On the calendar, ${weekday} at ${start}: ${task.title}`, 'success', {
        label: 'Undo',
        onClick: () => deleteTask.mutate(task.id),
      });
    } catch {
      // The app's mutation error handler shows the error. Keep the draft for retry.
    }
  };

  return (
    <>
      <div aria-hidden="true" style={{
        position: 'absolute', top: draftTop + 1, left: columnInset + 3, right: 3, height: SLOT_HEIGHT - 2,
        zIndex: 1, pointerEvents: 'none', boxSizing: 'border-box',
        border: `1.5px dashed ${colors.dashedBorder}`, borderRadius: radius.button, padding: '4px 6px',
        background: colors.dragPreview, color: colors.ink, fontSize: '11px', fontWeight: 500,
      }}>
        <div style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{taskTitle}</div>
        <div>{timeRange}</div>
      </div>
      {createPortal(
        <form
          ref={formRef}
          role="dialog"
          aria-label="New calendar task"
          aria-describedby={whenId}
          onSubmit={save}
          style={{
            position: 'fixed', zIndex: 200, boxSizing: 'border-box', overflowY: 'auto',
            display: 'grid', gap: '9px', padding: '12px',
            background: '#fff', color: '#1D212B', border: '1px solid #E7E3DF', borderRadius: '12px',
            boxShadow: '0 14px 36px rgba(29,33,43,0.16)',
          }}
        >
          <div id={whenId} style={{ fontSize: '12px', color: '#4B5262' }}>{dateLabel} · {timeRange}</div>
          <input
            ref={titleRef}
            aria-label="Task title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="What came up?"
            style={{ ...fieldStyle, fontSize: isMobile ? '16px' : '14px' }}
          />
          <div role="group" aria-label="Task list" style={{ display: 'flex', gap: '2px', padding: '3px', background: '#F2F0ED', borderRadius: '9px' }}>
            {(['Vital', 'Other'] as const).map((label) => {
              const isVital = label === 'Vital';
              const selected = vital === isVital;
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setVital(isVital)}
                  style={{
                    ...buttonStyle, flex: 1, border: 'none', borderRadius: '7px',
                    background: selected ? '#fff' : 'transparent', color: selected ? '#1D212B' : '#6A7181',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {showNotes ? (
            <textarea
              aria-label="Notes"
              placeholder="Optional"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              style={{ ...fieldStyle, fontSize: isMobile ? '16px' : '13px', minHeight: '54px', resize: 'vertical' }}
            />
          ) : (
            <button
              type="button"
              onClick={() => setShowNotes(true)}
              style={{ ...buttonStyle, justifySelf: 'start', padding: 0, border: 'none', color: '#6A7181' }}
            >
              + Add a note
            </button>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px', borderTop: '1px solid #EFEDEB', paddingTop: '9px' }}>
            <button type="button" onClick={closeAndRestoreFocus} style={buttonStyle}>Cancel</button>
            <button
              type="submit"
              disabled={createTask.isPending}
              style={{ ...buttonStyle, background: '#1D212B', borderColor: '#1D212B', color: '#fff', fontWeight: 600 }}
            >
              {createTask.isPending ? 'Saving…' : 'Put on calendar'}
            </button>
          </div>
        </form>,
        document.body,
      )}
    </>
  );
}

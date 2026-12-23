import type { MutableRefObject } from 'react';
import { useMemo, useRef, useCallback, useState, useEffect, useLayoutEffect } from 'react';
import { calendarEventCardChrome, calendarEventTitleStyle } from '../shared/listCardStyles';
import { getPlacedTaskCalendarChrome, getZoneChrome } from '../../theme/calendarFeedPalette';
import { colors, radius, shadow, typeSize, calendarSize } from '../../theme/tokens';
import { Check, Star } from 'lucide-react';
import type { CalEvent, CalendarQuickAddSlot, PlacedTaskDragPreview } from './dayCalendarTypes';
import { CalendarQuickAdd } from './CalendarQuickAdd';
import { DayCalendarEventModal } from './DayCalendarEventModal';
import { ALL_DAY_ROW_HEIGHT, PX_PER_HOUR, SLOT_HEIGHT, SNAP, PLACED_TASK_PRE_DRAG_MOVE_PX } from './dayCalendarConstants';
import {
  externalCalendarChrome,
  firstOpenStretch,
  getPeekedCardIds,
  getCoveredZoneIds,
  getPeekFaceGeometry,
  timedRangesOverlap,
  formatCompactRange,
  formatHourMinute,
  formatTimeLabel,
  isPlacedTaskEventType,
  isFyiEvent,
  isMovableTaskEvent,
  snapToGrid,
} from './dayCalendarUtils';
import { computeTimedEventOverlapLayout } from './dayCalendarOverlapLayout';

/** Marks a routine occurrence that overlaps a calendar event. */
const ROUTINE_CONFLICT_COLOR = colors.red;

function routineTooltip(event: CalEvent, readOnly: boolean): string | undefined {
  if (!event.routine) return undefined;
  const base = event.routine === 'projected'
    ? 'Upcoming routine (usual time)'
    : readOnly ? 'Routine' : 'Routine: drag to move this occurrence only';
  return event.conflictWith ? `${base}. Overlaps ${event.conflictWith}.` : base;
}

/** Horizontal overlap between adjacent lane columns: step = (1 − this) × card width. */
const OVERLAP_LANE_OVERLAP_FRACTION = 0.3;
/** Gap between time labels and timed-event cards (must match timed track `left` below). */
const TIMED_TRACK_LEFT_GUTTER_PX = 8;
const TIMED_TRACK_RIGHT_MARGIN_PX = 4;
const PRE_DRAG_THRESHOLD_SQ = PLACED_TASK_PRE_DRAG_MOVE_PX * PLACED_TASK_PRE_DRAG_MOVE_PX;
/** How long a finger must rest on a placed task before it can be dragged. */
/**
 * A tap opens the task sheet on pointerup, but the browser then sends a click to whatever
 * is now under the finger: the sheet's backdrop, which would close it straight away.
 * Swallow that one follow-up click.
 */
function swallowNextClick() {
  const stop = (ce: MouseEvent) => {
    ce.stopPropagation();
    ce.preventDefault();
    done();
  };
  const done = () => {
    window.removeEventListener('click', stop, true);
    window.clearTimeout(timer);
  };
  const timer = window.setTimeout(done, 500);
  window.addEventListener('click', stop, true);
}

const TOUCH_HOLD_TO_DRAG_MS = 300;

export type { CalEvent } from './dayCalendarTypes';

const completedTaskChrome: React.CSSProperties = {
  background: colors.paper,
  border: `1px solid ${colors.line}`,
  boxShadow: 'none',
};

const completedTitleStyle: React.CSSProperties = {
  color: colors.ink3,
  textDecoration: 'line-through',
};

function CompletionCircle({ event, taskId, onComplete }: { event: CalEvent; taskId: string; onComplete: (id: string) => void }) {
  const style: React.CSSProperties = {
    display: 'inline-grid',
    placeItems: 'center',
    flexShrink: 0,
    width: calendarSize.checkHit,
    height: calendarSize.checkHit,
    marginBlock: -(calendarSize.checkHit - calendarSize.checkIcon) / 2,
    border: 'none',
    padding: 0,
    background: 'transparent',
    color: colors.ink3,
  };
  if (event.completed) {
    return <span role="img" aria-label="Completed" style={{ ...style, color: colors.ink }}><Check size={calendarSize.checkIcon} strokeWidth={3} aria-hidden="true" /></span>;
  }
  return (
    <button
      type="button"
      aria-label={`Complete ${event.title}`}
      className="calendar-complete"
      style={style}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onComplete(taskId);
      }}
    >
      <Check size={calendarSize.checkIcon} aria-hidden="true" />
    </button>
  );
}

function useSidebarGridDrag(
  gridRef: MutableRefObject<HTMLDivElement | null>,
  setDragOverHour: (hour: number | null) => void,
) {
  const [overGrid, setOverGrid] = useState(false);
  useEffect(() => {
    const onDragOver = (event: DragEvent) => {
      const grid = event.target instanceof Element ? event.target.closest('[data-calendar-timed-grid]') : null;
      const isTaskDrag = event.dataTransfer?.types.includes('task-id') === true;
      setOverGrid(isTaskDrag && !!grid);
      if (!isTaskDrag || grid !== gridRef.current) setDragOverHour(null);
    };
    const clear = () => {
      setOverGrid(false);
      setDragOverHour(null);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', clear, true);
    window.addEventListener('dragend', clear);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', clear, true);
      window.removeEventListener('dragend', clear);
    };
  }, [gridRef, setDragOverHour]);
  return overGrid;
}

interface DayCalendarProps {
  date: string;
  dateKey: string;
  events: CalEvent[];
  readOnly?: boolean;
  showEmptyAllDayRow?: boolean;
  onTaskComplete?: (id: string) => void;
  maxAllDayCount?: number;
  /** Measured pixel height all columns should use for the all-day section. */
  allDayHeight?: number;
  /** Changes when the set of visible calendar days changes; forces a fresh all-day height measure. */
  allDayLayoutSyncKey: string;
  /** Report this column's natural all-day content height to the parent. */
  onAllDayHeightMeasured?: (dateKey: string, height: number) => void;
  startHour?: number;
  endHour?: number;
  compact?: boolean;
  whiteCard?: boolean;
  showLabels?: boolean;
  isToday?: boolean;
  registerDayGrid?: (dateKey: string, el: HTMLDivElement | null) => void;
  onPlacedTaskInList?: (taskId: string) => void;
  computeTimedDragPlacement?: (
    clientX: number,
    clientY: number,
    prevDateKey: string,
    duration: number,
  ) => { dateKey: string; startHour: number } | null;
  computeTimedDragPlacementIfInside?: (
    clientX: number,
    clientY: number,
    prevDateKey: string,
    duration: number,
  ) => { dateKey: string; startHour: number } | null;
  computeAllDayDragDateKey?: (clientX: number, prevDateKey: string) => string;
  onPlacedTaskDragPreviewChange?: (preview: PlacedTaskDragPreview | null) => void;
  activePlacedDragTaskId?: string | null;
  calendarResizeActive?: boolean;
  onResizeActiveChange?: (active: boolean) => void;
  onTaskDrop?: (taskId: string, startHour: number, dateKey: string) => void;
  onTaskMove?: (taskId: string, startHour: number, dateKey: string) => void;
  onTaskAllDayMove?: (taskId: string, dateKey: string) => void;
  onTaskResize?: (taskId: string, duration: number) => void;
  onTaskRemove?: (taskId: string) => void;
  quickAddSlot?: CalendarQuickAddSlot | null;
  onQuickAddSlotChange?: (slot: CalendarQuickAddSlot | null) => void;
  quickAddInsideColumn?: boolean;
  quickAddForFamily?: boolean;
  /** Hours for sidebar→calendar drag preview and drop clamping; defaults to 2 when unset. */
  sidebarDropDurationHoursRef?: MutableRefObject<number>;
  /** When set, the date header sticks this many px below the top of the scrolling calendar pane. */
  stickyHeaderTop?: number;
}

export function DayCalendar({
  date, dateKey, events, maxAllDayCount = 0, allDayHeight, allDayLayoutSyncKey, onAllDayHeightMeasured,
  startHour = 7, endHour = 22, compact = false, whiteCard = false, stickyHeaderTop,
  showLabels = true, isToday = false, readOnly = false, onTaskComplete,
  showEmptyAllDayRow = readOnly,
  registerDayGrid,
  onPlacedTaskInList,
  computeTimedDragPlacement,
  computeTimedDragPlacementIfInside,
  computeAllDayDragDateKey,
  onPlacedTaskDragPreviewChange,
  activePlacedDragTaskId = null,
  calendarResizeActive = false, onResizeActiveChange,
  onTaskDrop, onTaskMove, onTaskAllDayMove, onTaskResize, onTaskRemove,
  quickAddSlot, onQuickAddSlotChange, quickAddInsideColumn = false, quickAddForFamily = false,
  sidebarDropDurationHoursRef,
}: DayCalendarProps) {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const allDaySectionRef = useRef<HTMLDivElement | null>(null);
  const allDayContentRef = useRef<HTMLDivElement | null>(null);
  const [dragOverHour, setDragOverHour] = useState<number | null>(null);
  const sidebarGridDrag = useSidebarGridDrag(gridRef, setDragOverHour);
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null);
  const slotPressRef = useRef<{ anchor: HTMLButtonElement; pointerId: number; x: number; y: number; released: boolean } | null>(null);
  const [now, setNow] = useState(new Date());
  const [selectedEvent, setSelectedEvent] = useState<CalEvent | null>(null);
  const [openTimedOverflow, setOpenTimedOverflow] = useState<'before' | 'after' | null>(null);
  const timedOverflowRef = useRef<HTMLDivElement | null>(null);

  const propsRef = useRef({
    dateKey,
    computeTimedDragPlacement,
    computeTimedDragPlacementIfInside,
    computeAllDayDragDateKey,
    onPlacedTaskInList,
    onPlacedTaskDragPreviewChange,
    onTaskDrop,
    onTaskMove,
    onTaskAllDayMove,
  });
  propsRef.current = {
    dateKey,
    computeTimedDragPlacement,
    computeTimedDragPlacementIfInside,
    computeAllDayDragDateKey,
    onPlacedTaskInList,
    onPlacedTaskDragPreviewChange,
    onTaskDrop,
    onTaskMove,
    onTaskAllDayMove,
  };

  useEffect(() => {
    if (!isToday) return;
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, [isToday]);

  useEffect(() => {
    if (!openTimedOverflow) return;
    const close = (e: MouseEvent) => {
      const el = timedOverflowRef.current;
      if (el && e.target instanceof Node && !el.contains(e.target)) {
        setOpenTimedOverflow(null);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [openTimedOverflow]);

  const currentHour = useMemo(() => {
    return now.getHours() + now.getMinutes() / 60;
  }, [now]);

  const [interacting, setInteracting] = useState<{
    type: 'resize';
    eventId: string;
    startY: number;
    currentStartHour: number;
    currentDuration: number;
  } | null>(null);

  const slots = useMemo(() => {
    const result: number[] = [];
    for (let h = startHour; h < endHour; h += 0.5) {
      result.push(h);
    }
    return result;
  }, [startHour, endHour]);

  const yToHour = useCallback((clientY: number): number => {
    if (!gridRef.current) return startHour;
    const rect = gridRef.current.getBoundingClientRect();
    const y = clientY - rect.top;
    const hour = startHour + y / PX_PER_HOUR;
    return snapToGrid(Math.max(startHour, Math.min(hour, endHour)));
  }, [startHour, endHour]);

  const dropDurationHours = () => sidebarDropDurationHoursRef?.current ?? 2;

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('task-id')) return;
    slotPressRef.current = null;
    setHoveredSlot(null);
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const duration = dropDurationHours();
    let hour = yToHour(e.clientY);
    hour = Math.max(startHour, Math.min(hour, endHour - duration));
    setDragOverHour(hour);
  }, [yToHour, startHour, endHour, sidebarDropDurationHoursRef]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    slotPressRef.current = null;
    setDragOverHour(null);
    const taskId = e.dataTransfer.getData('task-id');
    if (!taskId || !onTaskDrop) return;
    const duration = dropDurationHours();
    let hour = yToHour(e.clientY);
    hour = Math.max(startHour, Math.min(hour, endHour - duration));
    onTaskDrop(taskId, hour, dateKey);
  }, [yToHour, onTaskDrop, dateKey, startHour, endHour, sidebarDropDurationHoursRef]);

  const setGridEl = useCallback((el: HTMLDivElement | null) => {
    gridRef.current = el;
    registerDayGrid?.(dateKey, el);
  }, [dateKey, registerDayGrid]);

  const lastPreviewDuringDragRef = useRef<PlacedTaskDragPreview | null>(null);
  const dragDateKeyRef = useRef(dateKey);

  const attachPlacedTimedPointerSession = useCallback((e: React.PointerEvent, eventId: string, ev: CalEvent) => {
    if (e.button !== 0) return;
    const taskId = eventId.replace('task-', '');
    const startX = e.clientX;
    const startY = e.clientY;
    let dragStarted = false;
    let moved = false;

    // Touch: a quick swipe on a block must still scroll the day, so a block is only
    // picked up after a short hold. Once it is, the non-passive touchmove listener
    // stops the browser from scrolling for the rest of the gesture.
    const isTouch = e.pointerType === 'touch';
    const blockEl = e.currentTarget as HTMLElement;
    // Where on the block it was grabbed, so the block stays under the finger instead of
    // jumping its top edge to the pointer.
    const grabOffsetY = startY - blockEl.getBoundingClientRect().top;
    let holdTimer: number | null = null;
    const blockScrollWhileDragging = (te: TouchEvent) => {
      if (dragStarted && te.cancelable) te.preventDefault();
    };

    const startDrag = () => {
      dragStarted = true;
      const pr = propsRef.current;
      dragDateKeyRef.current = pr.dateKey;
      const init: PlacedTaskDragPreview = {
        taskId,
        dateKey: pr.dateKey,
        startHour: ev.startHour,
        duration: ev.duration,
        allDay: false,
      };
      lastPreviewDuringDragRef.current = init;
      pr.onPlacedTaskDragPreviewChange?.(init);
    };

    const cleanup = () => {
      if (holdTimer !== null) window.clearTimeout(holdTimer);
      holdTimer = null;
      blockEl.removeEventListener('touchmove', blockScrollWhileDragging);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    if (isTouch) {
      blockEl.addEventListener('touchmove', blockScrollWhileDragging, { passive: false });
      holdTimer = window.setTimeout(() => {
        holdTimer = null;
        startDrag();
        navigator.vibrate?.(12);
      }, TOUCH_HOLD_TO_DRAG_MS);
    }

    const onMove = (pe: PointerEvent) => {
      if (pe.pointerId !== e.pointerId) return;
      const dx = pe.clientX - startX;
      const dy = pe.clientY - startY;
      const pastThreshold = dx * dx + dy * dy > PRE_DRAG_THRESHOLD_SQ;
      if (isTouch && !dragStarted) {
        // Moved before the hold finished: the finger is scrolling, not dragging.
        if (pastThreshold) cleanup();
        return;
      }
      if (!dragStarted && pastThreshold) startDrag();
      if (dragStarted && pastThreshold) moved = true;
      if (dragStarted && moved) {
        const pr = propsRef.current;
        if (!pr.computeTimedDragPlacement) return;
        const next = pr.computeTimedDragPlacement(
          pe.clientX,
          pe.clientY - grabOffsetY,
          dragDateKeyRef.current,
          ev.duration,
        );
        if (next) {
          dragDateKeyRef.current = next.dateKey;
          const preview: PlacedTaskDragPreview = {
            taskId: taskId,
            dateKey: next.dateKey,
            startHour: next.startHour,
            duration: ev.duration,
            allDay: false,
          };
          lastPreviewDuringDragRef.current = preview;
          pr.onPlacedTaskDragPreviewChange?.(preview);
        }
      }
    };

    const onUp = (pe: PointerEvent) => {
      if (pe.pointerId !== e.pointerId) return;
      cleanup();
      const pr = propsRef.current;
      const dx = pe.clientX - startX;
      const dy = pe.clientY - startY;
      const cancelled = pe.type === 'pointercancel';
      if (!dragStarted) {
        // A cancelled touch means the browser took the gesture (scrolling); it is not a tap.
        if (!cancelled && dx * dx + dy * dy <= PRE_DRAG_THRESHOLD_SQ && pr.onPlacedTaskInList) {
          if (isTouch) swallowNextClick();
          pr.onPlacedTaskInList(taskId);
        }
      } else {
        const p = lastPreviewDuringDragRef.current;
        lastPreviewDuringDragRef.current = null;
        pr.onPlacedTaskDragPreviewChange?.(null);
        if (cancelled) return;
        if (p && moved) {
          pr.onTaskMove?.(p.taskId, p.startHour, p.dateKey);
        } else {
          // Pressed long enough to pick the block up but never moved it: that was a slow tap.
          pr.onPlacedTaskInList?.(taskId);
        }
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }, []);

  const attachPlacedAllDayPointerSession = useCallback((e: React.PointerEvent, eventId: string, ev: CalEvent) => {
    if (e.button !== 0) return;
    const taskId = eventId.replace('task-', '');
    const startX = e.clientX;
    const startY = e.clientY;
    let dragStarted = false;

    const onMove = (pe: PointerEvent) => {
      if (pe.pointerId !== e.pointerId) return;
      const dx = pe.clientX - startX;
      const dy = pe.clientY - startY;
      if (!dragStarted && dx * dx + dy * dy > PRE_DRAG_THRESHOLD_SQ) {
        dragStarted = true;
        const pr = propsRef.current;
        dragDateKeyRef.current = pr.dateKey;
        const init: PlacedTaskDragPreview = {
          taskId,
          dateKey: pr.dateKey,
          startHour: 0,
          duration: 24,
          allDay: true,
        };
        lastPreviewDuringDragRef.current = init;
        pr.onPlacedTaskDragPreviewChange?.(init);
      }
      if (dragStarted) {
        const pr = propsRef.current;
        const timedDuration = ev.duration >= 23.9 ? 2 : ev.duration;
        const timedPlacement = pr.computeTimedDragPlacementIfInside?.(
          pe.clientX,
          pe.clientY,
          dragDateKeyRef.current,
          timedDuration,
        );
        if (timedPlacement) {
          dragDateKeyRef.current = timedPlacement.dateKey;
          const preview: PlacedTaskDragPreview = {
            taskId,
            dateKey: timedPlacement.dateKey,
            startHour: timedPlacement.startHour,
            duration: timedDuration,
            allDay: false,
          };
          lastPreviewDuringDragRef.current = preview;
          pr.onPlacedTaskDragPreviewChange?.(preview);
          return;
        }
        if (!pr.computeAllDayDragDateKey) return;
        const nextKey = pr.computeAllDayDragDateKey(pe.clientX, dragDateKeyRef.current);
        dragDateKeyRef.current = nextKey;
        const preview: PlacedTaskDragPreview = {
          taskId,
          dateKey: nextKey,
          startHour: 0,
          duration: 24,
          allDay: true,
        };
        lastPreviewDuringDragRef.current = preview;
        pr.onPlacedTaskDragPreviewChange?.(preview);
      }
    };

    const onUp = (pe: PointerEvent) => {
      if (pe.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const pr = propsRef.current;
      const dx = pe.clientX - startX;
      const dy = pe.clientY - startY;
      const cancelled = pe.type === 'pointercancel';
      if (!dragStarted) {
        if (!cancelled && dx * dx + dy * dy <= PRE_DRAG_THRESHOLD_SQ && pr.onPlacedTaskInList) {
          if (e.pointerType === 'touch') swallowNextClick();
          pr.onPlacedTaskInList(taskId);
        }
      } else {
        const p = lastPreviewDuringDragRef.current;
        lastPreviewDuringDragRef.current = null;
        pr.onPlacedTaskDragPreviewChange?.(null);
        if (cancelled || !p) return;
        if (p.allDay) {
          if (ev.placedTaskId && p.dateKey !== pr.dateKey) pr.onTaskAllDayMove?.(p.taskId, p.dateKey);
          return;
        }
        pr.onTaskDrop?.(p.taskId, p.startHour, p.dateKey);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }, []);

  const resizeCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => resizeCleanupRef.current?.(), []);

  const handleResizePointerDown = useCallback((e: React.PointerEvent, eventId: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const event = events.find(ev => ev.id === eventId);
    if (!event) return;
    const pointerId = e.pointerId;

    const stateRef = {
      currentStartHour: event.startHour,
      currentDuration: event.duration,
    };

    resizeCleanupRef.current?.();
    onResizeActiveChange?.(true);
    setInteracting({
      type: 'resize',
      eventId,
      startY: e.clientY,
      currentStartHour: event.startHour,
      currentDuration: event.duration,
    });

    const startClientY = e.clientY;
    const handleMouseMove = (me: PointerEvent) => {
      if (me.pointerId !== pointerId) return;
      const deltaY = me.clientY - startClientY;
      const deltaHours = deltaY / PX_PER_HOUR;
      const newDuration = snapToGrid(event.duration + deltaHours);
      const clamped = Math.max(SNAP, Math.min(newDuration, endHour - event.startHour));
      stateRef.currentDuration = clamped;
      setInteracting(prev => prev ? { ...prev, currentDuration: clamped } : null);
    };

    const handleMouseUp = (me: PointerEvent) => {
      if (me.pointerId !== pointerId) return;
      if (me.type !== 'pointercancel' && stateRef.currentDuration !== event.duration) {
        onTaskResize?.(eventId.replace('task-', ''), stateRef.currentDuration);
      }
      setInteracting(null);
      cleanup();
    };

    const cleanup = () => {
      resizeCleanupRef.current = null;
      onResizeActiveChange?.(false);
      window.removeEventListener('pointermove', handleMouseMove);
      window.removeEventListener('pointerup', handleMouseUp);
      window.removeEventListener('pointercancel', handleMouseUp);
    };

    resizeCleanupRef.current = cleanup;
    window.addEventListener('pointermove', handleMouseMove);
    window.addEventListener('pointerup', handleMouseUp);
    window.addEventListener('pointercancel', handleMouseUp);
  }, [events, endHour, onTaskResize, onResizeActiveChange]);

  const timeColWidth = showLabels ? (compact ? 40 : 60) : 0;

  const { allDayEvents, timedEvents, zones, fyiEvents } = useMemo(() => {
    return {
      allDayEvents: events.filter(e => e.allDay && !isFyiEvent(e)),
      fyiEvents: events.filter(isFyiEvent).sort((a, b) =>
        Number(!!b.allDay) - Number(!!a.allDay)
        || (a.allDay ? 0 : a.startHour - b.startHour)
        || a.title.localeCompare(b.title)),
      // Background zones never take part in lanes, overflow chips or drag targets.
      timedEvents: events.filter(e => !e.allDay && !e.background && !isFyiEvent(e)),
      zones: events
        .filter(e => !e.allDay && e.background)
        .slice()
        .sort((a, b) => a.startHour - b.startHour),
    };
  }, [events]);
  const showAllDaySection = showEmptyAllDayRow || maxAllDayCount > 0 || fyiEvents.length > 0;

  // Measure all-day content height after layout; re-run when visible range, events, or column width change.
  useLayoutEffect(() => {
    if (!onAllDayHeightMeasured) return;
    const el = allDayContentRef.current;
    if (!el) {
      onAllDayHeightMeasured(dateKey, 0);
      return;
    }
    // Measure natural content independently of the synchronized section height.
    const report = () => onAllDayHeightMeasured(dateKey, el.offsetHeight + 1);
    report();
    const ro = new ResizeObserver(() => report());
    ro.observe(el);
    return () => ro.disconnect();
  }, [dateKey, showAllDaySection, allDayLayoutSyncKey, onAllDayHeightMeasured]);

  const timedEventsForLayout = useMemo(() => {
    if (!interacting) return timedEvents;
    return timedEvents.map((ev) =>
      ev.id === interacting.eventId
        ? { ...ev, startHour: interacting.currentStartHour, duration: interacting.currentDuration }
        : ev,
    );
  }, [timedEvents, interacting]);

  const peekAll = !readOnly && (activePlacedDragTaskId !== null || !!interacting || calendarResizeActive || sidebarGridDrag);
  const peekStrip = compact || !showLabels ? 80 : 92;
  const trackInsets = TIMED_TRACK_LEFT_GUTTER_PX + TIMED_TRACK_RIGHT_MARGIN_PX;
  useEffect(() => {
    if (peekAll || !timedEvents.some(event => event.id === hoveredCardId)) setHoveredCardId(null);
  }, [peekAll, timedEvents, hoveredCardId]);

  const peekedIds = getPeekedCardIds(timedEventsForLayout, zones, peekAll, peekAll ? null : hoveredCardId);
  const peekedCards = timedEventsForLayout.filter(event => peekedIds.has(event.id));
  const hoveredCard = peekAll ? undefined : timedEventsForLayout.find(event => event.id === hoveredCardId);
  const labelBlockers = timedEventsForLayout.filter(event => !peekedIds.has(event.id));
  const placement = peekAll
    ? interacting
      ? { startHour: interacting.currentStartHour, duration: interacting.currentDuration }
      : activePlacedDragTaskId !== null
        ? timedEventsForLayout.find(event => event.id === `task-${activePlacedDragTaskId}`) ?? null
        : dragOverHour !== null ? { startHour: dragOverHour, duration: dropDurationHours() } : null
    : null;
  const coveredZoneIds = getCoveredZoneIds(zones, placement);
  const labelAnchor = hoveredCard ?? placement;

  const overlapLayout = useMemo(
    () => computeTimedEventOverlapLayout(timedEventsForLayout),
    [timedEventsForLayout],
  );

  const { timedOverflowBefore, timedOverflowAfter } = useMemo(() => {
    const before = timedEventsForLayout
      .filter((e) => e.startHour < startHour)
      .slice()
      .sort((a, b) => a.startHour - b.startHour);
    const after = timedEventsForLayout
      .filter((e) => e.startHour + e.duration > endHour)
      .slice()
      .sort((a, b) => a.startHour - b.startHour);
    return { timedOverflowBefore: before, timedOverflowAfter: after };
  }, [timedEventsForLayout, startHour, endHour]);

  const getEventStyles = (event: CalEvent): { outer: React.CSSProperties; face: React.CSSProperties } => {
    const isInteractingResize = interacting?.eventId === event.id;
    const displayStartHour = isInteractingResize ? interacting.currentStartHour : event.startHour;
    const displayDuration = isInteractingResize ? interacting.currentDuration : event.duration;

    const top = (displayStartHour - startHour) * PX_PER_HOUR;
    const rawHeight = displayDuration * PX_PER_HOUR - 4;
    const heightPx = Math.max(rawHeight, 24);
    const paddingY = heightPx >= 38 ? 10 : 4;

    const placed = isPlacedTaskEventType(event.type);
    const taskChrome = placed ? getPlacedTaskCalendarChrome(event.type === 'vital') : null;
    const extChrome = externalCalendarChrome(event);
    const barPadding = extChrome && extChrome.boxShadow !== 'none' ? 3 : 0;

    const lane = overlapLayout.get(event.id) ?? { column: 0, columnCount: 1 };
    const { column: laneCol, columnCount: laneCount } = lane;
    const stepFraction = 1 - OVERLAP_LANE_OVERLAP_FRACTION;
    const widthDenom = 1 + stepFraction * Math.max(0, laneCount - 1);
    const stepScaled = laneCol * stepFraction;
    const cardWidthCalc = `calc(100% / ${widthDenom})`;
    const leftExpr =
      laneCol === 0
        ? '0'
        : `calc(${stepScaled} * (100% / ${widthDenom}))`;

    const taskId = event.id.replace('task-', '');
    const isActiveDrag = !readOnly && placed && activePlacedDragTaskId === taskId;

    return {
      outer: {
        position: 'absolute',
        top: `${top}px`,
        left: leftExpr,
        width: cardWidthCalc,
        right: 'auto',
        height: `${heightPx}px`,
        pointerEvents: 'auto',
        zIndex: isActiveDrag ? 100 : (placed ? 40 : 20) + laneCol,
        userSelect: 'none',
        touchAction: isActiveDrag ? 'none' : undefined,
        cursor: placed ? 'default' : 'pointer',
      },
      face: {
        position: 'absolute',
        top: 0,
        height: '100%',
        ...getPeekFaceGeometry(stepScaled / widthDenom, 1 / widthDenom, peekStrip, peekedIds.has(event.id)),
        ...calendarEventCardChrome,
        ...(taskChrome
          ? { background: taskChrome.background, border: taskChrome.border, borderRadius: taskChrome.borderRadius, boxShadow: taskChrome.boxShadow }
          : extChrome
            ? { background: extChrome.background, border: extChrome.border, borderRadius: extChrome.borderRadius, boxShadow: extChrome.boxShadow }
            : {}),
        padding: `${paddingY}px ${laneCount > 1 ? 6 : 12}px ${paddingY}px ${(laneCount > 1 ? 6 : 12) + barPadding}px`,
        overflow: 'hidden',
        ...(event.routine === 'projected'
          ? { background: colors.translucentSurface, border: `1px dashed ${colors.dashedBorder}`, boxShadow: 'none' }
          : {}),
        ...(event.conflictWith ? { boxShadow: `inset 3px 0 0 ${ROUTINE_CONFLICT_COLOR}` } : {}),
        ...(event.completed ? completedTaskChrome : {}),
      },
    };
  };

  const completionCircle = (event: CalEvent) =>
    onTaskComplete && event.placedTaskId
      ? <CompletionCircle event={event} taskId={event.placedTaskId} onComplete={onTaskComplete} />
      : null;

  const renderOverflowEvent = (event: CalEvent) => {
    const extChrome = externalCalendarChrome(event);
    const chrome = isPlacedTaskEventType(event.type) ? getPlacedTaskCalendarChrome(event.type === 'vital') : extChrome;
    const title = (
      <>
        <div style={{ fontWeight: extChrome?.titleWeight ?? 600, overflow: 'hidden', textOverflow: 'ellipsis', ...(event.completed ? completedTitleStyle : {}) }}>
          {event.type === 'vital' && <Star size={calendarSize.star} color={colors.coral} fill={colors.coral} aria-hidden="true" style={{ display: 'inline', marginRight: 4 }} />}
          {event.routine && <span aria-label="Routine">↻ </span>}{event.title}
        </div>
        <div style={{ fontSize: typeSize.calendarMeta, color: chrome?.metaColor, marginTop: '2px' }}>
          {formatHourMinute(event.startHour)} – {formatHourMinute(event.startHour + event.duration)}
        </div>
      </>
    );
    const style: React.CSSProperties = {
      width: '100%',
      textAlign: 'left',
      padding: extChrome && extChrome.boxShadow !== 'none' ? '8px 10px 8px 13px' : '8px 10px',
      boxShadow: extChrome?.boxShadow,
      background: chrome?.background,
      border: chrome?.border,
      borderRadius: chrome?.borderRadius,
      fontFamily: 'inherit',
      fontSize: typeSize.calendarTitle,
      color: chrome?.titleColor,
      ...(event.routine === 'projected' ? { background: colors.translucentSurface, border: `1px dashed ${colors.dashedBorder}`, boxShadow: 'none' } : {}),
      ...(event.completed ? completedTaskChrome : {}),
    };
    if (isPlacedTaskEventType(event.type) && (readOnly || event.completed || !onPlacedTaskInList)) {
      return (
        <div key={event.id} style={{ ...style, display: 'flex', alignItems: 'center', gap: '6px' }}>
          {completionCircle(event)}
          <div style={{ minWidth: 0 }}>{title}</div>
        </div>
      );
    }
    return (
      <button
        key={event.id}
        type="button"
        role={readOnly ? undefined : 'option'}
        style={{ ...style, display: 'block', cursor: 'pointer' }}
        onClick={() => {
          setOpenTimedOverflow(null);
          if (event.type === 'meeting' || event.type === 'personal') setSelectedEvent(event);
          else if (isPlacedTaskEventType(event.type)) onPlacedTaskInList?.(event.taskId ?? event.id.replace('task-', ''));
        }}
      >
        {title}
      </button>
    );
  };

  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      {/* Date header and all-day row stay put; only the timed grid scrolls under them. */}
      <div style={stickyHeaderTop != null
        ? { position: 'sticky', top: `${stickyHeaderTop}px`, zIndex: 60, background: whiteCard ? colors.surface : colors.paper }
        : undefined}
      >
      <div style={{
        fontSize: compact ? typeSize.meta : typeSize.section,
        fontWeight: 700,
        color: colors.ink,
        padding: compact ? '8px 10px' : '12px 16px',
        paddingLeft: `${timeColWidth + (compact ? 10 : 16)}px`,
        borderBottom: `1px solid ${whiteCard ? colors.lineSoft : colors.line}`,
      }}>
        {isToday ? date.replace(/ \(Today\)$/, '') : date}
        {isToday && <span style={{ marginLeft: radius.chip, padding: '1px 6px', borderRadius: radius.pill, background: colors.ink, color: colors.surface, fontSize: typeSize.calendarMeta }}>Today</span>}
      </div>

      {showAllDaySection && (
        <div
          ref={allDaySectionRef}
          onDragOver={readOnly ? undefined : (ev) => {
            if (ev.dataTransfer.types.includes('task-id')) {
              ev.dataTransfer.dropEffect = 'none';
            }
          }}
          onDrop={readOnly ? undefined : (ev) => {
            if (ev.dataTransfer.types.includes('task-id')) {
              ev.preventDefault();
            }
          }}
          style={{
          borderBottom: `1px solid ${whiteCard ? colors.lineSoft : colors.line}`,
          background: 'transparent',
          ...(allDayHeight != null ? { minHeight: `${allDayHeight}px` } : {}),
        }}
        >
          <div ref={allDayContentRef} style={{
          padding: '4px 4px',
          display: 'flex',
          flexDirection: 'column',
          gap: '2px',
          ...(showEmptyAllDayRow ? { minHeight: '17px' } : {}),
        }}>
          {fyiEvents.length > 0 && (
            <div style={{ padding: '6px 0 6px 6px', background: whiteCard ? colors.surface : colors.paper }}>
              {fyiEvents.map(event => {
                const time = event.allDay ? 'all day' : formatCompactRange(event.startHour, event.startHour + event.duration);
                return (
                  <button key={event.id} type="button" title={`${event.title} · ${time}`} onClick={() => setSelectedEvent(event)} style={{
                    width: '100%', border: 'none', background: 'transparent', padding: 0, cursor: 'pointer',
                    textAlign: 'left', fontFamily: 'inherit', fontSize: typeSize.calendarMeta, lineHeight: '18px',
                    display: 'flex', gap: '7px',
                  }}>
                    <span style={{ color: colors.ink3, fontVariantNumeric: 'tabular-nums', flex: 'none', width: '58px' }}>{time}</span>
                    <span style={{ color: colors.ink2, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{event.title}</span>
                  </button>
                );
              })}
            </div>
          )}
          {allDayEvents.map(event => {
            const isUserTask = isPlacedTaskEventType(event.type);
            const taskChrome = isUserTask ? getPlacedTaskCalendarChrome(event.type === 'vital') : null;
            const extChrome = !isUserTask ? externalCalendarChrome(event) : null;
            const taskId = event.id.replace('task-', '');
            const movable = !readOnly && isMovableTaskEvent(event);
            const isActiveAllDayDrag = movable && activePlacedDragTaskId === taskId;
            const circle = completionCircle(event);

            return (
              <div key={event.id} style={{ display: 'flex' }}>
                <div style={{ width: `${timeColWidth + 8}px`, flexShrink: 0 }} />
                <div
                  onClick={!isUserTask ? () => setSelectedEvent(event) : undefined}
                  onPointerDown={movable ? (ev) => attachPlacedAllDayPointerSession(ev, event.id, event) : undefined}
                  onContextMenu={movable ? (ev) => ev.preventDefault() : undefined}
                  style={{
                    flex: 1,
                    minHeight: `${ALL_DAY_ROW_HEIGHT}px`,
                    ...calendarEventTitleStyle,
                    ...(taskChrome ? { color: taskChrome.titleColor } : extChrome ? { color: extChrome.titleColor, fontWeight: extChrome.titleWeight } : {}),
                    padding: extChrome && extChrome.boxShadow !== 'none' ? '4px 12px 4px 15px' : '4px 12px',
                    ...calendarEventCardChrome,
                    ...(taskChrome
                      ? { background: taskChrome.background, border: taskChrome.border, borderRadius: taskChrome.borderRadius, boxShadow: taskChrome.boxShadow }
                      : extChrome
                        ? { background: extChrome.background, border: extChrome.border, borderRadius: extChrome.borderRadius, boxShadow: extChrome.boxShadow }
                        : {}),
                    display: 'flex',
                    alignItems: 'center',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    marginRight: '4px',
                    marginBottom: '4px',
                    cursor: isUserTask ? 'default' : 'pointer',
                    userSelect: 'none',
                    touchAction: movable ? 'manipulation' : undefined,
                    zIndex: isActiveAllDayDrag ? 12 : undefined,
                    position: 'relative',
                    ...(event.allDay && isUserTask && !event.placedTaskId && !isActiveAllDayDrag ? { color: event.color ?? colors.amber, border: `1px solid ${colors.controlBorder}`, boxShadow: 'none' } : {}),
                    ...(event.routine === 'projected' ? { background: colors.translucentSurface, border: `1px dashed ${colors.dashedBorder}`, boxShadow: 'none' } : {}),
                    ...(event.completed ? completedTaskChrome : {}),
                  }}
                  data-calendar-task-id={isUserTask ? taskId : undefined}
                  title={event.title}
                >
                  {circle && <span style={{ display: 'inline-flex', marginRight: '6px' }}>{circle}</span>}
                  {event.type === 'vital' && <Star size={calendarSize.star} fill={colors.coral} color={colors.coral} aria-hidden="true" style={{ flexShrink: 0, marginRight: radius.chip }} />}
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', ...(event.completed ? completedTitleStyle : {}) }}>
                    {event.routine && <span aria-label="Routine">↻ </span>}{event.color === colors.red && isUserTask && !event.placedTaskId && 'Overdue · '}{event.title}
                  </span>
                  {movable && onTaskRemove && (
                    <button
                      type="button"
                      onClick={(ev) => { ev.stopPropagation(); onTaskRemove(taskId); }}
                      onPointerDown={(ev) => ev.stopPropagation()}
                      style={{ ...removeFromCalendarButtonStyle, marginLeft: '0px' }}
                      title="Remove from calendar"
                      aria-label="Remove from calendar"
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          </div>
        </div>
      )}
      </div>

      <div
        ref={setGridEl}
        data-calendar-timed-grid=""
        onDragOver={readOnly ? undefined : handleDragOver}
        onDrop={readOnly ? undefined : handleDrop}
        style={{
          background: whiteCard ? colors.surface : 'transparent',
          position: 'relative',
          borderLeft: showLabels ? 'none' : `1px solid ${colors.lineSoft}`,
        }}
      >
        {slots.map((time) => {
          const isHour = time % 1 === 0;
          const slotStyle: React.CSSProperties = {
            flex: 1,
            boxSizing: 'border-box',
            borderTop: isHour ? `1px solid ${colors.hourLine}` : 'none',
          };
          const draftHere = quickAddSlot?.dateKey === dateKey && quickAddSlot.startHour === time;
          const showHover = hoveredSlot === time && !draftHere
            && !interacting && !activePlacedDragTaskId && dragOverHour === null;
          const slotLabel = formatHourMinute(time).replace(':00', '');
          return (
            <div key={time} style={{ display: 'flex', height: `${SLOT_HEIGHT}px` }}>
              {showLabels && (
                <div style={{ width: compact ? '40px' : '60px', flexShrink: 0, position: 'relative' }}>
                  {isHour && (
                    <span style={{
                      position: 'absolute',
                      right: compact ? '6px' : '8px',
                      top: '-7px',
                      fontSize: typeSize.calendarMeta,
                      lineHeight: '14px',
                      color: colors.ink3,
                      whiteSpace: 'nowrap',
                    }}>
                      {formatTimeLabel(time).replace(':00', '')}
                    </span>
                  )}
                </div>
              )}
              {onQuickAddSlotChange ? (
                // Only these buttons start drafts. Cards and controls are layered above them.
                <button
                  type="button"
                  aria-label={`New task at ${slotLabel}, ${date}`}
                  aria-haspopup="dialog"
                  aria-expanded={draftHere}
                  tabIndex={timedEvents.some((event) => (
                    event.startHour < time + 0.5 && event.startHour + event.duration > time
                  )) ? -1 : undefined}
                  style={{
                    ...slotStyle, position: 'relative', zIndex: 1, padding: '0 6px',
                    borderRadius: 0, outlineOffset: '-2px', textAlign: 'left',
                    whiteSpace: 'nowrap', overflow: 'hidden',
                    background: showHover ? colors.quietHover : 'transparent',
                    color: colors.ink, font: 'inherit', fontSize: '11px', cursor: 'pointer',
                  }}
                  onPointerDown={(event) => {
                    if (event.isPrimary && event.button === 0) {
                      slotPressRef.current = {
                        anchor: event.currentTarget, pointerId: event.pointerId,
                        x: event.clientX, y: event.clientY, released: false,
                      };
                    }
                  }}
                  onPointerEnter={(event) => {
                    if (event.pointerType !== 'touch' && event.buttons === 0) setHoveredSlot(time);
                  }}
                  onPointerMove={(event) => {
                    const press = slotPressRef.current;
                    if (event.isPrimary && event.pointerType !== 'touch' && event.buttons === 0) setHoveredSlot(time);
                    if (press?.pointerId === event.pointerId && (
                      (event.clientX - press.x) ** 2 + (event.clientY - press.y) ** 2 > PRE_DRAG_THRESHOLD_SQ
                    )) {
                      slotPressRef.current = null;
                    }
                  }}
                  onPointerUp={(event) => {
                    const press = slotPressRef.current;
                    if (press?.pointerId !== event.pointerId || press.anchor !== event.currentTarget) return;
                    if ((event.clientX - press.x) ** 2 + (event.clientY - press.y) ** 2 <= PRE_DRAG_THRESHOLD_SQ) {
                      // Touch can emit pointerleave before the resulting click.
                      press.released = true;
                    }
                  }}
                  onPointerLeave={() => {
                    if (!slotPressRef.current?.released) slotPressRef.current = null;
                    setHoveredSlot(null);
                  }}
                  onPointerCancel={() => { slotPressRef.current = null; }}
                  onClick={(event) => {
                    const press = slotPressRef.current;
                    slotPressRef.current = null;
                    // Keyboard activation has no pointer press. Pointer clicks must start
                    // on this slot and stay within the tap threshold.
                    if (event.detail !== 0 && (!press?.released || press.anchor !== event.currentTarget)) return;
                    if (!draftHere) onQuickAddSlotChange({ dateKey, startHour: time, anchor: event.currentTarget });
                  }}
                >
                  {showHover ? `+ ${slotLabel}` : ''}
                </button>
              ) : <div style={slotStyle} />}
            </div>
          );
        })}

        {zones.length > 0 && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: `${timeColWidth}px`,
              right: 0,
              top: 0,
              bottom: 0,
              overflow: 'hidden',
              pointerEvents: 'none',
              zIndex: 0,
            }}
          >
            {zones.map((zone) => {
              const p = getZoneChrome(zone);
              const isCurrent = isToday && currentHour >= zone.startHour && currentHour < zone.startHour + zone.duration;
              return (
                <div
                  key={zone.id}
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: `${(zone.startHour - startHour) * PX_PER_HOUR}px`,
                    height: `${zone.duration * PX_PER_HOUR}px`,
                    background: coveredZoneIds.has(zone.id) ? p.coveredBackground : isCurrent ? p.currentBackground : p.background,
                  }}
                >

                </div>
              );
            })}
          </div>
        )}

        {zones.length > 0 && (
          <div aria-hidden="true" style={{ position: 'absolute', left: timeColWidth, right: 0, top: 0, bottom: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 1 }}>
            {zones.map(zone => {
              const p = getZoneChrome(zone);
              const isCurrent = isToday && currentHour >= zone.startHour && currentHour < zone.startHour + zone.duration;
              const zoneStart = Math.max(zone.startHour, startHour);
              const zoneEnd = Math.min(zone.startHour + zone.duration, endHour);
              // Name the zone beside the hovered or held card; its usual spot may be scrolled away.
              const stripLabel = labelAnchor && (peekAll || peekedIds.size)
                ? firstOpenStretch(Math.max(zoneStart, labelAnchor.startHour), Math.min(zoneEnd, labelAnchor.startHour + labelAnchor.duration), labelBlockers, 0.18)
                : null;
              const labelStart = stripLabel ?? firstOpenStretch(zoneStart, zoneEnd, labelBlockers, 0.18);
              if (labelStart === null) return null;
              const onStrip = peekedCards.some(card => timedRangesOverlap(card, { startHour: labelStart, duration: 0.18 }));
              return (
                <div key={zone.id} style={{
                  position: 'absolute', right: radius.chip,
                  top: (labelStart - startHour) * PX_PER_HOUR + 1,
                  maxWidth: onStrip ? `calc(min(${peekStrip}px, 45% - ${trackInsets * 0.45}px) - ${radius.chip - TIMED_TRACK_RIGHT_MARGIN_PX}px)` : 'calc(100% - 12px)',
                  boxSizing: onStrip ? 'border-box' : undefined, padding: '0 4px',
                  background: coveredZoneIds.has(zone.id) ? p.coveredBackground : isCurrent ? p.currentBackground : p.background,
                  color: p.titleColor, borderRadius: radius.chip,
                  fontSize: typeSize.calendarMeta, fontWeight: 600,
                  textAlign: 'right', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                }}>
                  {isCurrent && !onStrip && <span style={{ background: p.titleColor, color: colors.surface, borderRadius: radius.chip, padding: '0 3px', marginRight: 4, fontSize: typeSize.tag }}>NOW</span>}
                  {zone.title}
                </div>
              );
            })}
          </div>
        )}

        {onQuickAddSlotChange && quickAddSlot?.dateKey === dateKey && (
          <CalendarQuickAdd
            key={quickAddSlot.startHour}
            slot={quickAddSlot}
            draftTop={(quickAddSlot.startHour - startHour) * PX_PER_HOUR}
            columnInset={timeColWidth}
            insideColumn={quickAddInsideColumn}
            forFamily={quickAddForFamily}
            onSlotChange={onQuickAddSlotChange}
          />
        )}

        {isToday && currentHour >= startHour && currentHour <= endHour && (
          <div style={{
            position: 'absolute',
            top: `${(currentHour - startHour) * PX_PER_HOUR}px`,
            left: `${timeColWidth}px`,
            right: '0',
            height: calendarSize.nowLine,
            background: colors.ink,
            zIndex: 15,
            pointerEvents: 'none',
          }}>
            <div style={{
              position: 'absolute',
              left: -calendarSize.nowDot / 2,
              top: (calendarSize.nowLine - calendarSize.nowDot) / 2,
              width: calendarSize.nowDot,
              height: calendarSize.nowDot,
              borderRadius: radius.pill,
              background: colors.ink,
            }} />
          </div>
        )}

        {!readOnly && dragOverHour !== null && (() => {
          const duration = sidebarDropDurationHoursRef?.current ?? 2;
          const top = (dragOverHour - startHour) * PX_PER_HOUR;
          const rawHeight = duration * PX_PER_HOUR - 4;
          const gridHeight = (endHour - startHour) * PX_PER_HOUR;
          const heightPx = Math.max(Math.min(rawHeight, gridHeight - top), 24);
          return (
            <>
              <div style={{
                position: 'absolute',
                top: `${top}px`,
                left: `${timeColWidth + TIMED_TRACK_LEFT_GUTTER_PX}px`,
                right: peekAll && zones.length ? `calc(${TIMED_TRACK_RIGHT_MARGIN_PX}px + min(${peekStrip}px, 45% - ${(timeColWidth + trackInsets) * 0.45}px))` : `${TIMED_TRACK_RIGHT_MARGIN_PX}px`,
                height: `${heightPx}px`,
                background: colors.dragPreview,
                borderRadius: '6px',
                border: `1px dashed ${colors.dashedBorder}`,
                zIndex: 20,
                pointerEvents: 'none',
                boxSizing: 'border-box',
              }} />
              <div style={{
                position: 'absolute',
                top: `${top - 10}px`,
                left: `${Math.max(2, timeColWidth - 48)}px`,
                fontSize: '10px',
                fontWeight: 500,
                color: colors.ink,
                zIndex: 21,
                pointerEvents: 'none',
                background: colors.surface,
                padding: '1px 4px',
                borderRadius: '4px',
              }}>
                {formatHourMinute(dragOverHour)}
              </div>
            </>
          );
        })()}

        <div
          style={{
            position: 'absolute',
            left: `${timeColWidth + TIMED_TRACK_LEFT_GUTTER_PX}px`,
            right: `${TIMED_TRACK_RIGHT_MARGIN_PX}px`,
            top: 0,
            bottom: 0,
            overflow: 'hidden',
            pointerEvents: 'none',
            zIndex: 1,
          }}
        >
        {timedEvents.map((event) => {
          const extChrome = externalCalendarChrome(event);
          const taskChrome = isPlacedTaskEventType(event.type) ? getPlacedTaskCalendarChrome(event.type === 'vital') : null;
          const taskId = event.id.replace('task-', '');
          const movable = !readOnly && isMovableTaskEvent(event);
          const styles = getEventStyles(event);
          return (
          <div
            key={event.id}
            data-calendar-task-id={movable ? taskId : undefined}
            style={styles.outer}
            onPointerEnter={(e) => {
              if (!peekAll && e.pointerType === 'mouse' && e.buttons === 0) setHoveredCardId(event.id);
            }}
            onPointerLeave={() => setHoveredCardId(id => id === event.id ? null : id)}
            onPointerDown={movable
              ? (ev) => attachPlacedTimedPointerSession(ev, event.id, event)
              : undefined}
            onContextMenu={movable ? (ev) => ev.preventDefault() : undefined}
            onClick={(event.type === 'meeting' || event.type === 'personal') ? () => setSelectedEvent(event) : undefined}
            title={routineTooltip(event, readOnly)}
          >
            <div className="calendar-peek-face" style={styles.face}>
              {isPlacedTaskEventType(event.type) ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '6px' }}>
                    {completionCircle(event)}
                    <div style={{ minWidth: 0, flex: onTaskComplete ? 1 : undefined }}>
                      <div style={{
                        ...calendarEventTitleStyle,
                        ...(taskChrome ? { color: taskChrome.titleColor } : {}),

                        ...(event.completed ? completedTitleStyle : {}),
                      }}>
                        {event.routine && <span aria-label="Routine" style={{ marginRight: '4px', opacity: 0.7 }}>↻</span>}
                        {event.type === 'vital' && <Star size={calendarSize.star} fill={colors.coral} color={colors.coral} aria-hidden="true" style={{ display: 'inline', marginRight: 4 }} />}
                        {event.title}
                      </div>
                      {event.conflictWith && (
                        <div style={{ fontSize: '10px', color: ROUTINE_CONFLICT_COLOR, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          Overlaps {event.conflictWith}
                        </div>
                      )}
                    </div>
                    {movable && onTaskRemove && (
                      <button
                        type="button"
                        onClick={(ev) => { ev.stopPropagation(); onTaskRemove(taskId); }}
                        onPointerDown={(ev) => ev.stopPropagation()}
                        style={removeFromCalendarButtonStyle}
                        title="Remove from calendar"
                        aria-label="Remove from calendar"
                      >
                        ×
                      </button>
                    )}
                  </div>
                  {movable && (
                  <div
                    onPointerDown={(ev) => handleResizePointerDown(ev, event.id)}
                    style={{
                      position: 'absolute',
                      bottom: 0,
                      left: 0,
                      right: 0,
                      height: '14px',
                      // The handle is a dedicated strip, so it can claim touch gestures outright.
                      touchAction: 'none',
                      cursor: 'ns-resize',
                      pointerEvents: 'auto',
                      display: 'flex',
                      justifyContent: 'center',
                      alignItems: 'center',
                    }}
                  >
                    <div style={{
                      width: '30px',
                      height: '3px',
                      borderRadius: '2px',
                      background: colors.controlBorder,
                    }} />
                  </div>
                  )}
                </>
              ) : (
                <>
                  <div style={{
                    ...calendarEventTitleStyle,
                    ...(extChrome ? { color: extChrome.titleColor, fontWeight: extChrome.titleWeight } : {}),
                  }}>{event.title}</div>
                  {event.duration * PX_PER_HOUR - 4 >= calendarSize.timeLabelMinHeight && <div style={{ fontSize: typeSize.calendarMeta, color: extChrome?.metaColor }}>{formatHourMinute(event.startHour)} – {formatHourMinute(event.startHour + event.duration)}</div>}
                </>
              )}
            </div>
          </div>
          );
        })}
        </div>

        <div
          ref={timedOverflowRef}
          style={{
            position: 'absolute',
            left: `${timeColWidth + TIMED_TRACK_LEFT_GUTTER_PX}px`,
            right: `${TIMED_TRACK_RIGHT_MARGIN_PX}px`,
            top: 0,
            bottom: 0,
            pointerEvents: 'none',
            zIndex: 45,
          }}
        >
          {timedOverflowBefore.length > 0 && (
            <div
              style={{
                position: 'absolute',
                top: 4,
                left: 0,
                right: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 4,
                pointerEvents: 'auto',
              }}
            >
              <button
                type="button"
                aria-expanded={openTimedOverflow === 'before'}
                onClick={() =>
                  setOpenTimedOverflow((v) => (v === 'before' ? null : 'before'))
                }
                style={{
                  padding: '3px 8px',
                  borderRadius: '8px',
                  border: `1px solid ${colors.controlBorder}`,
                  background: colors.surface,
                  fontSize: '10px',
                  fontWeight: 600,
                  color: colors.ink3,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  lineHeight: 1.3,
                  boxShadow: shadow.segmented,
                }}
              >
                {timedOverflowBefore.length} before {formatHourMinute(startHour)}
              </button>
              {openTimedOverflow === 'before' && (
                <div
                  role={readOnly ? undefined : 'listbox'}
                  style={{
                    maxHeight: 'min(200px, 40vh)',
                    overflowY: 'auto',
                    border: `1px solid ${colors.line}`,
                    borderRadius: '8px',
                    background: colors.surface,
                    boxShadow: shadow.card,
                    minWidth: 'min(100%, 220px)',
                    maxWidth: '100%',
                  }}
                >
                  {timedOverflowBefore.map(renderOverflowEvent)}
                </div>
              )}
            </div>
          )}

          {timedOverflowAfter.length > 0 && (
            <div
              style={{
                position: 'absolute',
                bottom: 4,
                left: 0,
                right: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 4,
                pointerEvents: 'auto',
              }}
            >
              {openTimedOverflow === 'after' && (
                <div
                  role={readOnly ? undefined : 'listbox'}
                  style={{
                    maxHeight: 'min(200px, 40vh)',
                    overflowY: 'auto',
                    border: `1px solid ${colors.line}`,
                    borderRadius: '8px',
                    background: colors.surface,
                    boxShadow: shadow.card,
                    minWidth: 'min(100%, 220px)',
                    maxWidth: '100%',
                    order: -1,
                  }}
                >
                  {timedOverflowAfter.map(renderOverflowEvent)}
                </div>
              )}
              <button
                type="button"
                aria-expanded={openTimedOverflow === 'after'}
                onClick={() =>
                  setOpenTimedOverflow((v) => (v === 'after' ? null : 'after'))
                }
                style={{
                  padding: '3px 8px',
                  borderRadius: '8px',
                  border: `1px solid ${colors.controlBorder}`,
                  background: colors.surface,
                  fontSize: '10px',
                  fontWeight: 600,
                  color: colors.ink3,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  lineHeight: 1.3,
                  boxShadow: shadow.segmented,
                }}
              >
                {timedOverflowAfter.length} after {formatHourMinute(endHour)}
              </button>
            </div>
          )}
        </div>
      </div>

      {selectedEvent && (
        <DayCalendarEventModal event={selectedEvent} onClose={() => setSelectedEvent(null)} />
      )}
    </div>
  );
}

/**
 * The × on a placed task. It looks like the original small box but has a 36px
 * tap area; the negative margin gives the extra space back to the layout.
 */
const removeFromCalendarButtonStyle: React.CSSProperties = {
  width: '36px',
  height: '36px',
  margin: '-9px -7px -9px 1px',
  padding: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  border: 'none',
  outline: `1px solid ${colors.controlBorder}`,
  outlineOffset: '-8px',
  borderRadius: '13px',
  background: 'transparent',
  cursor: 'pointer',
  fontSize: '14px',
  fontFamily: 'inherit',
  color: colors.ink3,
  lineHeight: 1,
  flexShrink: 0,
  touchAction: 'manipulation',
};

export { findFreeSlot } from './dayCalendarUtils';

export function DayCalendarGutter({ startHour, endHour, stickyTopPx }: {
  startHour: number;
  endHour: number;
  stickyTopPx: number;
}) {
  const slots: number[] = [];
  for (let h = startHour; h < endHour; h += 0.5) slots.push(h);
  return (
    <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', width: 40, flexShrink: 0 }}>
      <div style={{
        flex: 1, position: 'sticky', top: stickyTopPx, zIndex: 60,
        background: colors.surface, borderBottom: `1px solid ${colors.lineSoft}`,
      }} />
      <div style={{ height: slots.length * SLOT_HEIGHT, flexShrink: 0 }}>
        {slots.map(time => (
          <div key={time} style={{ height: SLOT_HEIGHT, position: 'relative' }}>
            {time % 1 === 0 && (
              <span style={{
                position: 'absolute', right: 6, top: -7, fontSize: typeSize.calendarMeta,
                lineHeight: '14px', color: colors.ink3, whiteSpace: 'nowrap',
              }}>
                {formatTimeLabel(time).replace(':00', '')}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

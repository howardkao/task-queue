import { useState, useMemo, useCallback, useEffect, useRef, useLayoutEffect } from 'react';
import { DayCalendar, DayCalendarGutter } from './DayCalendar';
import { TaskSidebar } from './TaskSidebar';
import {
  useVitalTasks,
  useOtherTasks,
  useInboxTasksV2,
  useTriageTask,
  useCompleteTask,
  useIceboxTask,
  useDueSoonTasks,
  useRoutineTasks,
  filterTasksByPlannerScope,
  isOverdueOrDueToday,
  type PlannerScope,
} from '../../hooks/useTasks';
import { useInvestments } from '../../hooks/useInvestments';
import { useAuth } from '../../hooks/useAuth';
import { readPlannerStorage, writePlannerStorage } from '../../plannerStorage';
import { useIsMobile, useViewportWidth } from '../../hooks/useViewport';
import { TaskSheet } from '../shared/TaskSheet';
import { useCalendarFeeds, useEventsForRange } from '../../hooks/useCalendar';
import type { CalendarQuickAddSlot, PlacedTaskDragPreview } from './dayCalendarTypes';
import { useCalendarTaskPlacement } from './useCalendarTaskPlacement';
import type { Task } from '../../types';
import { SideDrawer } from '../shared/SideDrawer';
import { CalendarSettingsDrawer, useCalendarHours } from './CalendarSettingsDrawer';
import {
  listCardStyle,
  listCardInnerStyle,
  listCardTitleStyle,
} from '../shared/listCardStyles';
import { TaskRowMeta } from '../shared/TaskRowMeta';
import {
  clampStartDateForCalendarScroll,
  isCalendarScrollAtFutureLimit,
  isCalendarScrollAtPastLimit,
} from '../../calendar/calendarLimits';
import { formatDateHeader, toDateKey } from './todayDateUtils';
import { calendarDayDistance, isWeekend, stepVisibleDays, visibleDays } from './planDays';
import { useDaySlide } from './useDaySlide';
import { allDayContentSyncKey, formatHourMinute, getTimedDragStart, isFyiEvent, markRoutineConflicts } from './dayCalendarUtils';
import { deadlineDayKey, decodePlacementOnDay, getTaskDueInfo, projectOccurrences } from '@task-queue/shared';
import {
  calendarEventTypeForTask,
  getCalendarEventsForDay,
  getNowAndNext,
} from './todayCalendarBridge';
import { PX_PER_HOUR } from './dayCalendarConstants';
import { getCalendarEventAccent, getZoneChrome } from '../../theme/calendarFeedPalette';
import { colors, radius, typeSize, calendarSize, calendarToolbarButton, shadow, sidebarSize } from '../../theme/tokens';
import { RefreshCw, Settings, LoaderCircle, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Star } from 'lucide-react';

/** Height of the sticky "Now" bar above the day grids, and the gap below it. */
const NOW_BAR_HEIGHT_PX = 34;
const NOW_BAR_GAP_PX = 8;
/** On load, the day grid opens this many hours before the current time. */
const AUTO_SCROLL_HOURS_BEFORE_NOW = 1;
import { sortTasksWithinInvestments } from '../../lib/taskOrdering';
import { defaultPlacementDurationHoursForTaskSize } from '../../lib/taskSizePlacement';
import { usePreserveExpandedTaskRowScroll } from '../../hooks/usePreserveExpandedTaskRowScroll';

type SidebarMode = 'vital' | 'other';

type DesktopCalendarDayCount = 2 | 5;

/** Desktop calendar column count; migrates legacy stored values (1, 3). */
function desktopCalendarDayCountFromStorage(saved: string | null): DesktopCalendarDayCount {
  if (!saved) return 5;
  const n = parseInt(saved, 10);
  if (n === 2 || n === 5) return n;
  if (n === 1) return 2;
  if (n === 3) return 5;
  return 5;
}

/** Day only changes when the pointer is inside an adjacent column (not merely past the inner edge). */
function resolveStickyDateKey(
  grids: Map<string, HTMLDivElement>,
  orderedKeys: readonly string[],
  prevDateKey: string,
  clientX: number,
): string {
  const idx = orderedKeys.indexOf(prevDateKey);
  if (idx < 0) {
    return orderedKeys.find(key => {
      const rect = grids.get(key)?.getBoundingClientRect();
      return rect && clientX >= rect.left && clientX <= rect.right;
    }) ?? orderedKeys[0];
  }
  const r = grids.get(prevDateKey)?.getBoundingClientRect();
  if (!r) return prevDateKey;
  if (idx > 0) {
    const pr = grids.get(orderedKeys[idx - 1]!)?.getBoundingClientRect();
    if (pr && clientX < r.left && clientX >= pr.left && clientX <= pr.right) {
      return orderedKeys[idx - 1]!;
    }
  }
  if (idx < orderedKeys.length - 1) {
    const nr = grids.get(orderedKeys[idx + 1]!)?.getBoundingClientRect();
    if (nr && clientX > r.right && clientX >= nr.left && clientX <= nr.right) {
      return orderedKeys[idx + 1]!;
    }
  }
  return prevDateKey;
}

export interface TodayViewProps {
  plannerScope?: PlannerScope;
  inboxCount?: number;
  onOpenInbox?: () => void;
}

const TASK_LIST_PANE_MIN_WIDTH_PX = 560;
const TASK_LIST_PANE_MAX_WIDTH_PX = 960;
/** The task list takes about 40% of a wide window, so its two columns of cards stay readable. */
function taskListPaneWidth(viewportWidth: number): number {
  return Math.round(Math.min(TASK_LIST_PANE_MAX_WIDTH_PX, Math.max(TASK_LIST_PANE_MIN_WIDTH_PX, viewportWidth * 0.4)));
}
const MIN_DAY_COLUMN_WIDTH_PX = 140;
const DESKTOP_CONTENT_PADDING = 16;
const LIST_GAP_WIDTH = 16;
const DESKTOP_LAYOUT_INSET = 2 * DESKTOP_CONTENT_PADDING + LIST_GAP_WIDTH;

export function TodayView({ plannerScope = 'me', inboxCount = 0, onOpenInbox }: TodayViewProps) {
  const isMobile = useIsMobile();
  const viewportWidth = useViewportWidth();
  // Finger-sized controls on phones; desktop keeps its compact sizes.
  const touchTarget: React.CSSProperties = isMobile ? { minHeight: '40px', minWidth: '40px' } : {};
  const touchChip: React.CSSProperties = isMobile ? { minHeight: '36px', padding: '6px 12px' } : {};
  const { user } = useAuth();
  const { data: investments = [] } = useInvestments('active');
  const { data: vitalTasks = [] } = useVitalTasks();
  const { data: otherTasks = [] } = useOtherTasks();
  const { data: inboxTasks = [] } = useInboxTasksV2();
  const triageTask = useTriageTask();
  const dueSoonTasks = useDueSoonTasks(plannerScope);
  const uid = user?.uid ?? '';

  const investmentById = useMemo(() => new Map(investments.map((investment) => [investment.id, investment])), [investments]);
  const scopedTasks = useCallback((tasks: Task[]) => {
    const filtered = filterTasksByPlannerScope(tasks, plannerScope, uid, investmentById);
    return sortTasksWithinInvestments(filtered, investments, plannerScope, uid);
  }, [investmentById, investments, plannerScope, uid]);

  const scopedVitalTasks = useMemo(() => scopedTasks(vitalTasks), [scopedTasks, vitalTasks]);
  const scopedOtherTasks = useMemo(() => scopedTasks(otherTasks), [scopedTasks, otherTasks]);
  const scopedInboxTasks = useMemo(() => scopedTasks(inboxTasks), [scopedTasks, inboxTasks]);
  const allListTasks = useMemo(() => [...scopedVitalTasks, ...scopedOtherTasks], [scopedVitalTasks, scopedOtherTasks]);
  const allRoutineTasks = useRoutineTasks();
  const routineTasks = useMemo(() => scopedTasks(allRoutineTasks), [scopedTasks, allRoutineTasks]);
  const routineTaskIds = useMemo(() => new Set(routineTasks.map((t) => t.id)), [routineTasks]);

  const [sidebarMode, setSidebarMode] = useState<SidebarMode>(() => {
    const saved = readPlannerStorage(plannerScope, 'sidebarMode');
    if (saved === 'vital' || saved === 'other') return saved;
    return 'vital';
  });
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const listPaneScrollRef = useRef<HTMLDivElement>(null);
  const taskDrawerScrollRef = useRef<HTMLDivElement>(null);

  const sidebarListTasks = sidebarMode === 'vital' ? scopedVitalTasks : scopedOtherTasks;
  const listScrollStabilizeKey = useMemo(
    () => [sidebarMode, ...sidebarListTasks.map((t) => `${t.id}:${t.investmentId ?? ''}:${t.deadline ?? ''}`)].join('|'),
    [sidebarMode, sidebarListTasks],
  );

  const getTaskListScrollParent = useCallback(
    () => (isMobile ? taskDrawerScrollRef.current : listPaneScrollRef.current),
    [isMobile],
  );

  usePreserveExpandedTaskRowScroll(expandedTaskId, getTaskListScrollParent, listScrollStabilizeKey);
  const dayGridElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const [calendarResizeActive, setCalendarResizeActive] = useState(false);
  const [placedTaskDragPreview, setPlacedTaskDragPreview] = useState<PlacedTaskDragPreview | null>(null);
  const [quickAddSlot, setQuickAddSlot] = useState<CalendarQuickAddSlot | null>(null);
  const sidebarDropDurationHoursRef = useRef(defaultPlacementDurationHoursForTaskSize(null));
  const [dayCount, setDayCount] = useState<DesktopCalendarDayCount>(() =>
    desktopCalendarDayCountFromStorage(readPlannerStorage(plannerScope, 'dayCount')),
  );
  const calendarHours = useCalendarHours(plannerScope);
  const { wakeUpHour, bedTimeHour } = calendarHours;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [showWeekends, setShowWeekends] = useState(() => readPlannerStorage(plannerScope, 'showWeekends') !== 'false');
  const weekendsVisible = isMobile || showWeekends;
  useEffect(() => {
    writePlannerStorage(plannerScope, 'showWeekends', String(showWeekends));
  }, [plannerScope, showWeekends]);
  const [requestedStartDate, setStartDate] = useState<Date>(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });

  const [shouldBustCache, setShouldBustCache] = useState(false);

  useEffect(() => {
    writePlannerStorage(plannerScope, 'sidebarMode', sidebarMode);
  }, [plannerScope, sidebarMode]);
  /** After autosave, follow Vital/Other tab to match expanded task so it stays in-list before paint. */
  useLayoutEffect(() => {
    if (!expandedTaskId) return;
    const expanded = allListTasks.find((t) => t.id === expandedTaskId);
    if (!expanded) return;
    const want: SidebarMode = expanded.vital === true ? 'vital' : 'other';
    if (want !== sidebarMode) {
      setSidebarMode(want);
    }
  }, [expandedTaskId, allListTasks, sidebarMode]);

  useEffect(() => {
    writePlannerStorage(plannerScope, 'dayCount', dayCount.toString());
  }, [plannerScope, dayCount]);
  // Five columns need room next to the task list; fall back to two days in a narrow window.
  const listPaneWidth = taskListPaneWidth(viewportWidth);
  const calendarPaneWidth = viewportWidth - listPaneWidth - DESKTOP_LAYOUT_INSET;
  const visibleDayCount = isMobile
    ? 1
    : dayCount === 5 && calendarPaneWidth < 5 * MIN_DAY_COLUMN_WIDTH_PX
      ? 2
      : dayCount;

  const startDate = useMemo(
    () => clampStartDateForCalendarScroll(requestedStartDate, visibleDayCount, weekendsVisible),
    [requestedStartDate, visibleDayCount, weekendsVisible],
  );
  const calendarAtPastLimit = isCalendarScrollAtPastLimit(startDate, visibleDayCount, weekendsVisible);
  const calendarAtFutureLimit = isCalendarScrollAtFutureLimit(startDate, visibleDayCount, weekendsVisible);

  useEffect(() => {
    setStartDate(startDate);
  }, [startDate]);

  const visibleDates = useMemo(
    () => visibleDays(startDate, visibleDayCount, weekendsVisible),
    [startDate, visibleDayCount, weekendsVisible],
  );
  const {
    dates: renderedDates, active: activeSlide, viewportRef: daysViewportRef, trackRef: daysTrackRef,
    begin: beginSlide, cancel: cancelSlide,
  } = useDaySlide(visibleDates, weekendsVisible, !isMobile);

  useEffect(() => {
    if (!isMobile) setDrawerOpen(false);
  }, [isMobile]);

  const dateKeys = useMemo(() => visibleDates.map(toDateKey), [visibleDates]);
  const renderedKeys = useMemo(() => renderedDates.map(toDateKey), [renderedDates]);
  const renderedKeysRef = useRef(renderedKeys);
  renderedKeysRef.current = renderedKeys;
  const todayKey = toDateKey(new Date());
  const dueById = useMemo(
    () => new Map([...allListTasks, ...scopedInboxTasks].map((task) => [task.id, getTaskDueInfo(task.deadline, todayKey)])),
    [allListTasks, scopedInboxTasks, todayKey],
  );

  // Derived map for easy lookup
  const placedTasksMap = useMemo(() => {
    const map: Record<string, { date: string; startHour: number; duration: number; allDay?: boolean }> = {};
    [...allListTasks, ...dueSoonTasks, ...routineTasks].forEach(t => {
      if (t.placement) {
        map[t.id] = t.placement;
      }
    });
    return map;
  }, [allListTasks, dueSoonTasks, routineTasks]);

  const schedulableCalendarTasks = useMemo(() => {
    const byId = new Map<string, Task>();
    // Routines show at their usual time even before triage.
    for (const t of [...allListTasks, ...routineTasks]) {
      byId.set(t.id, t);
    }
    return [...byId.values()];
  }, [allListTasks, routineTasks]);

  const calendarQuery = useEventsForRange(renderedKeys[0], calendarDayDistance(renderedDates[0], renderedDates[renderedDates.length - 1]) + 1, shouldBustCache);
  const apiConfigured = calendarQuery.isConfigured;
  const syncWarnings = calendarQuery.data?.syncWarnings || [];

  const { data: calendarFeeds = [] } = useCalendarFeeds();
  const handleRefresh = useCallback(() => {
    setShouldBustCache(true);
    // Reset the flag after a short delay so subsequent range changes use cache again
    setTimeout(() => setShouldBustCache(false), 1000);
  }, []);

  const handleInboxSetVital = useCallback((id: string, taskVital: boolean) => {
    triageTask.mutate({ id, vital: taskVital });
  }, [triageTask]);

  // Build calendar events per day
  const eventsPerDay = useMemo(() => {
    return renderedKeys.map((dateKey) => {
      const events = getCalendarEventsForDay(calendarQuery.data, calendarFeeds, plannerScope, dateKey, todayKey);

      for (const task of schedulableCalendarTasks) {
        const calType = calendarEventTypeForTask(task);
        if (placedTaskDragPreview?.taskId === task.id) {
          if (placedTaskDragPreview.dateKey === dateKey) {
            events.push({
              id: `task-${task.id}`,
              title: task.title,
              startHour: placedTaskDragPreview.startHour,
              duration: placedTaskDragPreview.duration,
              type: calType,
              allDay: placedTaskDragPreview.allDay,
              investmentName: investments.find(i => i.id === task.investmentId)?.name,
            });
          }
          continue;
        }
        const placement = decodePlacementOnDay(task.placement, dateKey);
        if (placement) {
          events.push({
            id: `task-${task.id}`,
            title: task.title,
            startHour: placement.startHour,
            duration: placement.duration,
            allDay: placement.allDay,
            placedTaskId: task.id,
            type: calType,
            investmentName: investments.find(i => i.id === task.investmentId)?.name,
            ...(routineTaskIds.has(task.id) ? { routine: 'current' as const, taskId: task.id } : {}),
          });
        } else if (!isMobile && !task.placement && dateKey === todayKey && isOverdueOrDueToday(task.deadline)) {
          events.push({
            id: `task-${task.id}`,
            title: task.title,
            startHour: 0,
            duration: 24,
            type: calType,
            allDay: true,
            color: getTaskDueInfo(task.deadline, todayKey)?.status === 'overdue' ? colors.red : colors.amber,
            investmentName: investments.find(i => i.id === task.investmentId)?.name,
          });
        }
      }

      // Upcoming routine occurrences that have no task yet: drawn dashed at the usual time.
      const lastDateKey = renderedKeys[renderedKeys.length - 1];
      for (const task of routineTasks) {
        const occurrenceKey = deadlineDayKey(task.deadline);
        if (!occurrenceKey || !task.usualTime || dateKey <= occurrenceKey) continue;
        if (!projectOccurrences(task.recurrence, occurrenceKey, lastDateKey).includes(dateKey)) continue;
        if (decodePlacementOnDay(task.placement, dateKey)) continue;
        events.push({
          id: `routine-${task.id}-${dateKey}`,
          title: task.title,
          startHour: task.usualTime.startHour,
          duration: task.usualTime.duration,
          type: calendarEventTypeForTask(task),
          routine: 'projected',
          taskId: task.id,
          investmentName: investments.find(i => i.id === task.investmentId)?.name,
        });
      }

      return markRoutineConflicts(events);
    });
  }, [renderedKeys, calendarQuery.data, calendarFeeds, plannerScope, schedulableCalendarTasks, routineTasks, routineTaskIds, todayKey, placedTaskDragPreview, isMobile]);

  // Minute tick for the "Now" bar.
  const [nowTick, setNowTick] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNowTick(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  /** Today's current and upcoming schedule, when today is on screen. */
  const nowBar = useMemo(() => {
    if (!dateKeys.includes(todayKey)) return null;
    const idx = renderedKeys.indexOf(todayKey);
    const h = nowTick.getHours() + nowTick.getMinutes() / 60;
    const { zone, event, next } = getNowAndNext(eventsPerDay[idx] ?? [], h);
    if (!zone && !event && !next) return null;
    return { zone, event, next };
  }, [dateKeys, renderedKeys, todayKey, eventsPerDay, nowTick]);

  // Height of the fixed controls block; date headers stick just below it.
  const stickyTopRef = useRef<HTMLDivElement | null>(null);
  const [stickyTopPx, setStickyTopPx] = useState(0);
  useLayoutEffect(() => {
    const el = stickyTopRef.current;
    if (!el) return;
    const report = () => setStickyTopPx(el.offsetHeight);
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Open the day grid an hour before now, once per session (and when the visible
  // hour range changes). Changing days keeps the scroll position; all columns share it.
  const calendarScrollRef = useRef<HTMLDivElement | null>(null);
  const autoScrolledRangeRef = useRef<string | null>(null);
  const autoScrollRangeKey = `${wakeUpHour}|${bedTimeHour}`;
  useEffect(() => {
    if (autoScrolledRangeRef.current === autoScrollRangeKey) return;
    const frame = requestAnimationFrame(() => {
      const container = calendarScrollRef.current;
      const grid = dayGridElementsRef.current.get(dateKeys[0]);
      const column = grid?.parentElement;
      if (!container || !grid || !column) return;
      autoScrolledRangeRef.current = autoScrollRangeKey;
      const n = new Date();
      const anchor = Math.min(
        Math.max(n.getHours() + n.getMinutes() / 60 - AUTO_SCROLL_HOURS_BEFORE_NOW, wakeUpHour),
        bedTimeHour,
      );
      const containerTop = container.getBoundingClientRect().top;
      const gridTop = grid.getBoundingClientRect().top - containerTop + container.scrollTop;
      // The date header + all-day row sit above the grid and stick under the controls.
      const headerBlockPx = grid.getBoundingClientRect().top - column.getBoundingClientRect().top;
      const stickyPx = (stickyTopRef.current?.offsetHeight ?? 0) + headerBlockPx;
      container.scrollTop = Math.max(0, gridTop + (anchor - wakeUpHour) * PX_PER_HOUR - stickyPx);
    });
    return () => cancelAnimationFrame(frame);
  }, [autoScrollRangeKey, dateKeys, wakeUpHour, bedTimeHour]);

  const maxAllDayCount = useMemo(() => {
    return Math.max(...eventsPerDay.map(dayEvents => dayEvents.filter(e => e.allDay || isFyiEvent(e)).length), 0);
  }, [eventsPerDay]);
  const calendarAllDayLayoutSyncKey = useMemo(
    () => JSON.stringify([renderedKeys, eventsPerDay.map(allDayContentSyncKey)]),
    [renderedKeys, eventsPerDay],
  );

  const allDayHeightsRef = useRef<Map<string, number>>(new Map());
  const [allDayHeight, setAllDayHeight] = useState<number | undefined>(undefined);

  const handleAllDayHeightMeasured = useCallback((dk: string, height: number) => {
    const allowed = new Set(renderedKeysRef.current);
    if (!allowed.has(dk)) return;
    const m = allDayHeightsRef.current;
    for (const k of [...m.keys()]) {
      if (!allowed.has(k)) m.delete(k);
    }
    m.set(dk, height);
    if (m.size === 0) {
      setAllDayHeight(undefined);
      return;
    }
    const max = Math.max(...m.values());
    setAllDayHeight((prev) => (prev === max ? prev : max));
  }, []);

  const registerDayGrid = useCallback((dk: string, el: HTMLDivElement | null) => {
    const m = dayGridElementsRef.current;
    if (el) m.set(dk, el);
    else m.delete(dk);
  }, []);

  const computeTimedDragPlacement = useCallback(
    (clientX: number, clientY: number, prevDateKey: string, duration: number, insideOnly = false) => {
      const grids = dayGridElementsRef.current;
      const dateKey = resolveStickyDateKey(grids, dateKeys, prevDateKey, clientX);
      const startHour = getTimedDragStart(grids.get(dateKey), clientY, duration, wakeUpHour, bedTimeHour, insideOnly);
      return startHour === null ? null : { dateKey, startHour };
    },
    [dateKeys, wakeUpHour, bedTimeHour],
  );

  const computeTimedDragPlacementIfInside = useCallback(
    (clientX: number, clientY: number, prevDateKey: string, duration: number) =>
      computeTimedDragPlacement(clientX, clientY, prevDateKey, duration, true),
    [computeTimedDragPlacement],
  );

  const computeAllDayDragDateKey = useCallback(
    (clientX: number, prevDateKey: string) =>
      resolveStickyDateKey(dayGridElementsRef.current, dateKeys, prevDateKey, clientX),
    [dateKeys],
  );

  // The calendar opens the sheet on phones or when a task has no Vital/Other row.
  const [calendarTaskId, setCalendarTaskId] = useState<string | null>(null);
  const calendarTasksById = useMemo(
    () => new Map([...dueSoonTasks, ...routineTasks, ...allListTasks].map((task) => [task.id, task])),
    [allListTasks, dueSoonTasks, routineTasks],
  );
  const calendarTask = calendarTaskId ? calendarTasksById.get(calendarTaskId) : undefined;
  const completeTask = useCompleteTask();
  const iceboxTask = useIceboxTask();

  const focusPlacedTaskInList = useCallback(
    (taskId: string) => {
      const task = calendarTasksById.get(taskId);
      if (!task) return;

      if (isMobile || task.vital == null) {
        setCalendarTaskId(taskId);
        return;
      }

      setSidebarMode(task.vital === true ? 'vital' : 'other');

      setExpandedTaskId(taskId);

      requestAnimationFrame(() => {
        const safe = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(taskId) : taskId;
        document.querySelector(`[data-task-row-id="${safe}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    },
    [calendarTasksById, isMobile],
  );

  const handleSidebarCalendarDragStart = useCallback((task: Task) => {
    sidebarDropDurationHoursRef.current = task.placement?.duration ?? defaultPlacementDurationHoursForTaskSize(task.size);
  }, []);

  const handleSidebarCalendarDragEnd = useCallback(() => {
    sidebarDropDurationHoursRef.current = defaultPlacementDurationHoursForTaskSize(null);
  }, []);

  const placementHandlers = useCalendarTaskPlacement(calendarTasksById, wakeUpHour, bedTimeHour);

  const inboxLink = plannerScope === 'me' && inboxCount > 0 && onOpenInbox && (
    <button
      type="button"
      onClick={onOpenInbox}
      className="hover:underline"
      style={{ background: colors.surface, color: colors.ink, border: `1px solid ${colors.controlBorder}`, borderRadius: radius.pill, padding: sidebarSize.inboxPadding, fontSize: typeSize.meta, fontWeight: 600 }}
    >
      {inboxCount} in Inbox
    </button>
  );

  const unplacedDueCount = dueSoonTasks.filter(
    (task) => !task.placement && isOverdueOrDueToday(task.deadline),
  ).length;

  const handleSidebarModeSelect = useCallback(
    (mode: SidebarMode) => {
      if (mode === sidebarMode) return;
      if (expandedTaskId) {
        const nextList = mode === 'vital' ? scopedVitalTasks : scopedOtherTasks;
        if (!nextList.some((t) => t.id === expandedTaskId)) setExpandedTaskId(null);
      }
      setSidebarMode(mode);
    },
    [
      sidebarMode,
      expandedTaskId,
      scopedVitalTasks,
      scopedOtherTasks,
    ],
  );

  const navigateTo = (date: Date) => {
    const next = clampStartDateForCalendarScroll(date, visibleDayCount, weekendsVisible);
    beginSlide(visibleDays(next, visibleDayCount, weekendsVisible), weekendsVisible);
    setStartDate(next);
  };
  const navigateBy = (days: number) => navigateTo(stepVisibleDays(startDate, days, weekendsVisible));
  const navigateBack = () => navigateBy(-1);
  const navigateForward = () => navigateBy(1);
  const goToToday = () => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    navigateTo(d);
  };
  const toggleWeekends = () => {
    const next = !showWeekends;
    const start = clampStartDateForCalendarScroll(startDate, visibleDayCount, next);
    beginSlide(visibleDays(start, visibleDayCount, next), next, true);
    setStartDate(start);
    setShowWeekends(next);
  };
  const jump = visibleDayCount === 2 ? 2 : 3;
  const month = (date: Date) => date.toLocaleDateString('en-US', { month: 'short' });
  const lastDate = visibleDates[visibleDates.length - 1];
  const rangeLabel = `${month(startDate)} ${startDate.getDate()} – ${month(startDate) === month(lastDate) ? '' : month(lastDate) + ' '}${lastDate.getDate()}`;

  const renderCalendar = (date: Date, i: number) => (
    <DayCalendar
      key={renderedKeys[i]}
      date={formatDateHeader(date, renderedKeys[i] === todayKey)}
      dateKey={renderedKeys[i]}
      events={eventsPerDay[i]}
      maxAllDayCount={maxAllDayCount}
      allDayHeight={allDayHeight}
      allDayLayoutSyncKey={calendarAllDayLayoutSyncKey}
      onAllDayHeightMeasured={handleAllDayHeightMeasured}
      startHour={wakeUpHour}
      endHour={bedTimeHour}
      compact
      whiteCard={!isMobile}
      stickyHeaderTop={stickyTopPx}
      showLabels={isMobile && i === 0}
      isToday={renderedKeys[i] === todayKey}
      registerDayGrid={registerDayGrid}
      onPlacedTaskInList={focusPlacedTaskInList}
      computeTimedDragPlacement={computeTimedDragPlacement}
      computeTimedDragPlacementIfInside={computeTimedDragPlacementIfInside}
      computeAllDayDragDateKey={computeAllDayDragDateKey}
      {...placementHandlers}
      onTaskDrop={(id, hour, key) => {
        if (dateKeys.includes(key)) placementHandlers.onTaskDrop(id, hour, key);
      }}
      onTaskMove={(id, hour, key) => {
        if (dateKeys.includes(key)) placementHandlers.onTaskMove(id, hour, key);
      }}
      onTaskAllDayMove={(id, key) => {
        if (dateKeys.includes(key)) placementHandlers.onTaskAllDayMove(id, key);
      }}
      quickAddSlot={quickAddSlot}
      onQuickAddSlotChange={setQuickAddSlot}
      quickAddForFamily={plannerScope === 'family'}
      onPlacedTaskDragPreviewChange={setPlacedTaskDragPreview}
      calendarResizeActive={calendarResizeActive}
      onResizeActiveChange={setCalendarResizeActive}
      activePlacedDragTaskId={placedTaskDragPreview?.taskId ?? null}
      sidebarDropDurationHoursRef={sidebarDropDurationHoursRef}
    />
  );

  const showFamilyInbox = plannerScope === 'family' && scopedInboxTasks.length > 0;
  const sidebarContent = (
    <>
      <div style={{ marginBottom: inboxLink || showFamilyInbox ? '12px' : 0 }}>
        {inboxLink}
        {showFamilyInbox && (
          <div style={{ marginTop: '8px' }}>
            {scopedInboxTasks.map(task => {
              return (
                <div key={task.id} style={{ ...listCardStyle, background: colors.surface, border: `1px solid ${colors.line}`, borderRadius: radius.card }}>
                  <div
                    style={{
                      ...listCardInnerStyle,
                      flexDirection: 'column',
                      alignItems: 'stretch',
                      gap: '10px',
                    }}
                  >
                    <div
                      style={{
                        ...listCardTitleStyle,
                        color: colors.ink,
                        fontSize: typeSize.body,
                        width: '100%',
                        minWidth: 0,
                        whiteSpace: 'normal',
                        wordBreak: 'break-word',
                      }}
                    >
                      {task.title}
                      <TaskRowMeta task={task} due={dueById.get(task.id)} />
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '6px',
                        justifyContent: 'flex-start',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => handleInboxSetVital(task.id, true)}
                        style={{
                          ...triageImportanceIdleStyle, ...touchChip,
                          ...(task.vital === true ? triageImportanceVitalActiveStyle : {}),
                        }}
                        title="Vital — schedule first"
                      >
                        Vital
                      </button>
                      <button
                        type="button"
                        onClick={() => handleInboxSetVital(task.id, false)}
                        style={{
                          ...triageImportanceIdleStyle, ...touchChip,
                        }}
                        title="Other — normal backlog"
                      >
                        Other
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'stretch',
          gap: '8px',
          marginBottom: '12px',
        }}
      >
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            borderRadius: radius.card,
            padding: sidebarSize.segmentPadding,
            background: colors.segmentedTrack,
          }}
        >
          {(['vital', 'other'] as const).map((mode) => {
            const tasks = mode === 'vital' ? scopedVitalTasks : scopedOtherTasks;
            const selected = sidebarMode === mode;
            let overdue = 0;
            let due = 0;
            for (const task of tasks) {
              const status = dueById.get(task.id)?.status;
              if (status === 'overdue') overdue++;
              if (status === 'due') due++;
            }
            const counts = [overdue ? `${overdue} overdue` : '', due ? `${due} due` : ''].filter(Boolean).join(', ');

            return (
              <button
                key={mode}
                type="button"
                aria-pressed={selected}
                onClick={() => handleSidebarModeSelect(mode)}
                style={{
                  flex: 1,
                  textAlign: 'center',
                  padding: '8px',
                  cursor: 'pointer',
                  fontSize: typeSize.body,
                  color: colors.ink,
                  background: selected ? colors.surface : 'transparent',
                  boxShadow: selected ? shadow.segmented : undefined,
                  fontWeight: selected ? 700 : 500,
                  userSelect: 'none',
                  transition: 'all 0.2s ease',
                  borderRadius: radius.button,
                }}
              >
                {mode === 'vital' && <Star size={sidebarSize.star} fill={colors.coral} color={colors.coral} aria-hidden="true" style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: sidebarSize.starGap }} />}
                {mode === 'vital' ? 'Vital' : 'Other'}
                {counts && (
                  <span style={{ marginLeft: '6px', fontSize: typeSize.meta, fontWeight: 600, color: overdue ? colors.red : colors.amber }}>
                    {overdue > 0 && <span style={{ color: colors.red }}>{overdue} overdue</span>}
                    {overdue > 0 && due > 0 && ', '}
                    {due > 0 && <span style={{ color: colors.amber }}>{due} due</span>}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <TaskSidebar
        tasks={sidebarListTasks}
        dueById={dueById}
        singleColumn={isMobile}
        placedTasks={placedTasksMap}
        investments={investments}
        expandedTaskId={expandedTaskId}
        onExpandedTaskIdChange={setExpandedTaskId}
        reorderContext={plannerScope}
        onCalendarDragFromSidebarStart={handleSidebarCalendarDragStart}
        onCalendarDragFromSidebarEnd={handleSidebarCalendarDragEnd}
      />
    </>
  );

  return (
    <div
      style={{
        ...(isMobile
          ? {
              maxWidth: '1700px',
              margin: '0 auto',
              paddingLeft: '12px',
              paddingRight: '12px',
            }
          : {
              maxWidth: 'none',
              margin: 0,
              padding: DESKTOP_CONTENT_PADDING,
              background: colors.paper,
            }),
        height: '100%',
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        boxSizing: 'border-box',
      }}
    >
      {syncWarnings.length > 0 && (
        <div
          style={{
            flexShrink: 0,
            background: '#FFF4E5',
            border: '1px solid #FFD5AD',
            borderRadius: '12px',
            padding: '12px 16px',
            marginBottom: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <div style={{ fontSize: '13px', fontWeight: 700, color: '#663C00', display: 'flex', alignItems: 'center', gap: '8px' }}>
            ⚠️ Calendar Sync Warnings
          </div>
          {syncWarnings.map((w, idx) => (
            <div key={idx} style={{ fontSize: '12px', color: '#663C00' }}>• {w}</div>
          ))}
        </div>
      )}

      <div
        style={{
          display: 'flex',
          gap: 0,
          alignItems: 'stretch',
          flex: 1,
          minHeight: 0,
        }}
      >
        {/* Day Calendars — scrolls as one unit (nav + grids + footer note); Now bar and date headers stick */}
        <div style={isMobile ? { display: 'contents' } : {
          flex: 1, minWidth: 0, minHeight: 0, display: 'flex',
          background: colors.surface, border: `1px solid ${colors.line}`,
          borderRadius: radius.card, overflow: 'hidden',
        }}>
        <div
          ref={calendarScrollRef}
          style={{
            // Day changes resize the all-day row; don't let the browser nudge the scroll position.
            overflowAnchor: 'none',
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            background: isMobile ? colors.paper : colors.surface,
            borderRight: isMobile ? '1px solid #E7E3DF' : undefined,
            overflow: 'auto',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          <div
            style={{
              padding: isMobile ? '12px 12px' : 0,
              boxSizing: 'border-box',
              minWidth: isMobile ? 'min-content' : 0,
            }}
          >
          {/* Controls and the Now bar stay fixed; the day grids scroll beneath them. */}
          <div
            ref={stickyTopRef}
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 70,
              background: isMobile ? colors.paper : colors.surface,
              margin: isMobile ? '-12px -12px 0' : 0,
              padding: isMobile ? '12px 12px 0' : 0,
            }}
          >
          {isMobile && (inboxLink || unplacedDueCount > 0) && (
            <div style={{ marginBottom: '10px', display: 'grid', gap: '8px' }}>
              {inboxLink}
              {unplacedDueCount > 0 && (
                <button type="button" onClick={() => setDrawerOpen(true)} style={mobileDueBannerStyle}>
                  <span style={{ color: colors.amber }}>{unplacedDueCount} due or overdue</span>
                  <span aria-hidden>View ›</span>
                </button>
              )}
            </div>
          )}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: isMobile ? '12px' : 0,
            padding: isMobile ? undefined : '10px 12px',
            borderBottom: isMobile ? undefined : `1px solid ${colors.lineSoft}`,
          }}>
            <button onClick={goToToday} style={{ ...navBtn, ...touchTarget }}>
              Today
            </button>
            {isMobile ? <>
              <button
                type="button"
                onClick={navigateBack}
                disabled={calendarAtPastLimit}
                style={{
                  ...calendarToolbarButton, ...touchTarget,
                  ...(calendarAtPastLimit ? navBtnDisabled : {}),
                }}
                title={calendarAtPastLimit ? 'At earliest date in range' : 'Previous day'}
                aria-label={calendarAtPastLimit ? 'Previous day (disabled, at range start)' : 'Previous day'}
              >
                <ChevronLeft size={calendarSize.toolbarIcon} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={navigateForward}
                disabled={calendarAtFutureLimit}
                style={{
                  ...calendarToolbarButton, ...touchTarget,
                  ...(calendarAtFutureLimit ? navBtnDisabled : {}),
                }}
                title={calendarAtFutureLimit ? 'At latest date in range' : 'Next day'}
                aria-label={calendarAtFutureLimit ? 'Next day (disabled, at range end)' : 'Next day'}
              >
                <ChevronRight size={calendarSize.toolbarIcon} aria-hidden="true" />
              </button>

              <div style={{ flex: 1 }} />

            </> : <>
              <div style={{ display: 'flex', flexShrink: 0 }}>
                {([-jump, -1, 1, jump]).map((days, i) => {
                  const disabled = days < 0 ? calendarAtPastLimit : calendarAtFutureLimit;
                  const count = Math.abs(days);
                  const label = `${days < 0 ? 'Back' : 'Forward'} ${count} ${count === 1 ? 'day' : 'days'}`;
                  const title = disabled ? `${label} (disabled, at range ${days < 0 ? 'start' : 'end'})` : label;
                  const Icon = [ChevronsLeft, ChevronLeft, ChevronRight, ChevronsRight][i];
                  return (
                    <button key={days} type="button" onClick={() => navigateBy(days)} disabled={disabled}
                      title={title} aria-label={title}
                      style={{
                        ...calendarToolbarButton,
                        borderRadius: i === 0 ? '8px 0 0 8px' : i === 3 ? '0 8px 8px 0' : 0,
                        marginLeft: i ? -1 : 0,
                        ...(disabled ? navBtnDisabled : {}),
                      }}>
                      <Icon size={calendarSize.toolbarIcon} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
              <span aria-live="polite" style={{ flex: 1, minWidth: 0, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {rangeLabel}
              </span>
            </>}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: isMobile ? undefined : 0 }}>
              {!isMobile && (
                <button type="button" role="switch" aria-checked={showWeekends}
                  onClick={toggleWeekends}
                  style={{ ...navBtn, border: 'none', padding: 0, gap: 6, whiteSpace: 'nowrap' }}>
                  Weekends
                  <span aria-hidden="true" style={{
                    width: 28, height: 16, borderRadius: radius.pill, padding: 2,
                    background: showWeekends ? colors.ink : colors.controlBorder,
                    display: 'flex', alignItems: 'center',
                  }}>
                    <span style={{
                      width: 12, height: 12, borderRadius: radius.pill, background: colors.surface,
                      transform: `translateX(${showWeekends ? 12 : 0}px)`,
                      transition: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'none' : 'transform 180ms ease',
                    }} />
                  </span>
                </button>
              )}
              <button 
                onClick={handleRefresh}
                disabled={calendarQuery.isFetching}
                style={{ ...calendarToolbarButton, ...touchTarget, opacity: calendarQuery.isFetching ? 0.5 : 1 }}
                title="Refresh Calendar"
                aria-label="Refresh Calendar"
              >
                {calendarQuery.isFetching ? <LoaderCircle className="animate-spin" size={calendarSize.toolbarIcon} aria-hidden="true" /> : <RefreshCw size={calendarSize.toolbarIcon} aria-hidden="true" />}
              </button>

              {!isMobile && (
                <>
                  <select
                    aria-label="Days shown"
                    value={dayCount}
                    onChange={(e) => {
                      cancelSlide();
                      setDayCount(parseInt(e.target.value, 10) as DesktopCalendarDayCount);
                    }}
                    style={{ ...navBtn, height: calendarSize.toolbarHeight }}
                  >
                    {([2, 5] as const).map((count) => (
                      <option key={count} value={count}>
                        {count} Days
                      </option>
                    ))}
                  </select>
                  
                  <button 
                    onClick={() => setIsSettingsOpen(true)}
                    style={{ ...calendarToolbarButton, ...touchTarget }}
                    title="Calendar Settings"
                    aria-label="Calendar Settings"
                  >
                    <Settings size={calendarSize.toolbarIcon} aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
            {isMobile && (
              <button onClick={() => setDrawerOpen(true)} style={{ ...navBtn, ...touchTarget }}>
                Tasks
              </button>
            )}
          </div>

          {nowBar && (() => {
            const current = nowBar.event ?? nowBar.zone;
            const p = nowBar.zone ? getZoneChrome(nowBar.zone) : null;
            const nextChrome = nowBar.next?.kind === 'zone' ? getZoneChrome(nowBar.next.source) : null;
            return (
              <div
                aria-live="polite"
                style={{
                  height: `${NOW_BAR_HEIGHT_PX}px`,
                  margin: isMobile ? `0 0 ${NOW_BAR_GAP_PX}px` : '10px 12px 0',
                  boxSizing: 'border-box',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '0 10px',
                  borderRadius: radius.button,
                  background: p?.currentBackground ?? (nowBar.event ? getCalendarEventAccent(nowBar.event.color, nowBar.event.quiet).tint : colors.surface),
                  border: 'none',
                  color: p?.titleColor ?? (nowBar.event ? colors.slateText : nextChrome?.titleColor ?? colors.slateText),
                  fontSize: '13px',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                }}
              >
                {current ? (
                  <>
                    <span style={{ fontWeight: 700, fontSize: typeSize.calendarMeta }}>NOW</span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      <strong>{current.title}</strong> until {formatHourMinute(current.startHour + current.duration)}
                    </span>
                    {nowBar.next && (
                      <span style={{ marginLeft: 'auto', fontSize: typeSize.meta, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        next: {nowBar.next.title}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span style={{ fontWeight: 700, fontSize: typeSize.calendarMeta }}>NEXT</span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {nowBar.next!.title} at {formatHourMinute(nowBar.next!.startHour)}
                    </span>
                  </>
                )}
              </div>
            );
          })()}
          </div>

          <div style={{ display: 'flex', gap: 0 }}>
            {isMobile ? renderedDates.map(renderCalendar) : <>
              <DayCalendarGutter startHour={wakeUpHour} endHour={bedTimeHour} stickyTopPx={stickyTopPx} />
              <div ref={daysViewportRef} style={{
                flex: 1, minWidth: 0, overflowX: activeSlide ? 'clip' : undefined,
              }}>
                <div ref={daysTrackRef} style={{ display: 'flex', width: '100%' }}>
                  {renderedDates.map((date, i) => (
                    <div key={renderedKeys[i]} inert={!dateKeys.includes(renderedKeys[i])} style={{
                      position: 'relative', flexShrink: 0, minWidth: 0,
                      width: activeSlide ? activeSlide.columnWidth : `${100 / visibleDayCount}%`,
                      overflowX: activeSlide && isWeekend(date) ? 'clip' : undefined,
                      pointerEvents: dateKeys.includes(renderedKeys[i]) ? undefined : 'none',
                    }}>
                      <div style={{ width: activeSlide?.columnWidth ?? '100%' }}>
                        {renderCalendar(date, i)}
                      </div>
                      {date.getDay() === 1 && renderedKeys[i] !== dateKeys[0] && (
                        <div aria-hidden="true" style={{
                          position: 'absolute', top: 0, bottom: 0, left: 0, width: 3,
                          background: colors.weekLine, pointerEvents: 'none', zIndex: 61,
                        }} />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>}
          </div>

          {!apiConfigured && (
            <div
              style={{
                marginTop: '8px',
                paddingBottom: '8px',
                fontSize: '12px',
                color: '#9ca3af',
                fontStyle: 'italic',
                textAlign: 'center',
              }}
            >
              Showing sample events for today. Set VITE_API_BASE to connect your Google Calendar via iCal feeds.
            </div>
          )}
          </div>
        </div>

        </div>

        {!isMobile && <div aria-hidden="true" style={{ width: LIST_GAP_WIDTH, flexShrink: 0 }} />}

        {/* Task list — scrolls independently from calendar */}
        {!isMobile && (
          <div
            ref={listPaneScrollRef}
            style={{
              width: `${listPaneWidth}px`,
              background: colors.paper,
              flexShrink: 0,
              minHeight: 0,
              padding: 0,
              overflow: 'auto',
              WebkitOverflowScrolling: 'touch',
              boxSizing: 'border-box',
            }}
          >
            <div
              style={{
                // Always-on bottom slack: if this toggled with expand/collapse, scrollHeight would
                // change and the browser would clamp scrollTop, shifting the list when a card closes.
                paddingBottom: 'clamp(72px, 22vh, 320px)',
                boxSizing: 'border-box',
              }}
            >
              {sidebarContent}
            </div>
          </div>
        )}
      </div>

      {isMobile && (
        <SideDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          title={plannerScope === 'family' ? 'Family tasks' : 'Me'}
          scrollBodyRef={taskDrawerScrollRef}
        >
          <div
            style={{
              paddingBottom: 'clamp(56px, 18vh, 260px)',
              boxSizing: 'border-box',
            }}
          >
            {sidebarContent}
          </div>
        </SideDrawer>
      )}

      {calendarTask && (
        <TaskSheet
          task={calendarTask}
          onClose={() => setCalendarTaskId(null)}
          onComplete={(id) => completeTask.mutate(id)}
          onIcebox={(id) => iceboxTask.mutate(id)}
        />
      )}

      <CalendarSettingsDrawer
        open={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        hours={calendarHours}
        showFeeds={plannerScope === 'me'}
      />

    </div>
  );
}

const mobileDueBannerStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  width: '100%',
  minHeight: '40px',
  padding: '8px 14px',
  border: `1px solid ${colors.controlBorder}`,
  borderRadius: '12px',
  background: colors.surface,
  color: colors.ink,
  fontSize: '13px',
  fontWeight: 600,
  fontFamily: 'inherit',
  cursor: 'pointer',
  boxSizing: 'border-box',
};

const navBtn: React.CSSProperties = {
  ...calendarToolbarButton,
  width: 'auto',
  padding: '4px 10px',
  fontSize: typeSize.meta,
  fontWeight: 600,
  fontFamily: 'inherit',
};

const navBtnDisabled: React.CSSProperties = {
  opacity: 0.35,
  cursor: 'not-allowed',
};

/** Importance triage: idle state (both Vital and Other use this when unset). */
const triageImportanceIdleStyle: React.CSSProperties = {
  padding: '4px 10px',
  border: `1px solid ${colors.controlBorder}`,
  borderRadius: '999px',
  background: 'transparent',
  cursor: 'pointer',
  fontSize: '12px',
  fontWeight: 600,
  color: colors.ink2,
  fontFamily: 'inherit',
  transition: 'all 0.15s ease',
  flexShrink: 0,
};

const triageImportanceVitalActiveStyle: React.CSSProperties = {
  background: colors.coralSolid,
  borderColor: colors.coral,
  color: colors.surface,
};

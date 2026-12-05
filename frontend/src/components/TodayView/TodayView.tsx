import { useState, useMemo, useCallback, useEffect, useRef, useLayoutEffect } from 'react';
import { DayCalendar } from './DayCalendar';
import { TaskSidebar } from './TaskSidebar';
import {
  useVitalTasks,
  useOtherTasks,
  useInboxTasksV2,
  useCreateTask,
  useTriageTask,
  useUpdateTask,
  useCompleteTask,
  useIceboxTask,
  useDueSoonTasks,
  useRoutineTasks,
  isOverdueOrDueToday,
  type PlannerScope,
} from '../../hooks/useTasks';
import { useInvestments } from '../../hooks/useInvestments';
import { useAuth } from '../../hooks/useAuth';
import { readPlannerStorage, writePlannerStorage } from '../../plannerStorage';
import { useIsMobile, useViewportWidth } from '../../hooks/useViewport';
import { useToast } from '../shared/Toast';
import { TaskSheet } from '../shared/TaskSheet';
import { useCalendarFeeds, useEventsForRange } from '../../hooks/useCalendar';
import type { CalEvent, PlacedTaskDragPreview } from './dayCalendarTypes';
import type { CalendarEvent, Task, TaskSize } from '../../types';
import { SideDrawer } from '../shared/SideDrawer';
import { DueSoonSidebar } from './DueSoonSidebar';
import { CalendarFeedSettings } from './CalendarFeedSettings';
import {
  listCardStyle,
  listCardInnerStyle,
  listCardTitleStyle,
} from '../shared/listCardStyles';
import { formatTaskSizeForUi, sizeBadgeStyle } from '../shared/collapsedTaskMeta';
import {
  clampStartDateForCalendarScroll,
  isCalendarScrollAtFutureLimit,
  isCalendarScrollAtPastLimit,
} from '../../calendar/calendarLimits';
import { addDays, formatDateHeader, toDateKey } from './todayDateUtils';
import { markRoutineConflicts } from './dayCalendarUtils';
import { deadlineDayKey, projectOccurrences } from '@task-queue/shared';
import {
  calendarEventTypeForTask,
  icalToCalEvents,
  MOCK_CAL_EVENTS,
} from './todayCalendarBridge';
import { PX_PER_HOUR } from './dayCalendarConstants';
import { formatHourMinute, snapToGrid } from './dayCalendarUtils';
import { CALENDAR_FEED_PALETTE, hsl, hslAlpha, normalizeFeedColorId } from '../../theme/calendarFeedPalette';

/** Height of the sticky "Now" bar above the day grids, and the gap below it. */
const NOW_BAR_HEIGHT_PX = 34;
const NOW_BAR_GAP_PX = 8;
/** On load, the day grid opens this many hours before the current time. */
const AUTO_SCROLL_HOURS_BEFORE_NOW = 1;
import { isTaskVisibleInFamily, isTaskVisibleInMe } from '../../taskPolicy';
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
  if (idx < 0) return prevDateKey;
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

function eventOverlapsDateKey(event: CalendarEvent, dateKey: string): boolean {
  const dayStart = new Date(`${dateKey}T00:00:00`);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);

  const eventStart = new Date(event.start);
  const eventEnd = new Date(event.end);

  return eventEnd > dayStart && eventStart < dayEnd;
}

export interface TodayViewProps {
  plannerScope?: PlannerScope;
}

const TASK_LIST_PANE_WIDTH_PX = 600;
const MIN_DAY_COLUMN_WIDTH_PX = 140;

export function TodayView({ plannerScope = 'me' }: TodayViewProps) {
  const isMobile = useIsMobile();
  const viewportWidth = useViewportWidth();
  const { showToast } = useToast();
  // Finger-sized controls on phones; desktop keeps its compact sizes.
  const touchTarget: React.CSSProperties = isMobile ? { minHeight: '40px', minWidth: '40px' } : {};
  const touchChip: React.CSSProperties = isMobile ? { minHeight: '36px', padding: '6px 12px' } : {};
  const { user } = useAuth();
  const { data: investments = [] } = useInvestments('active');
  const { data: vitalTasks = [] } = useVitalTasks();
  const { data: otherTasks = [] } = useOtherTasks();
  const { data: inboxTasks = [] } = useInboxTasksV2();
  const createTask = useCreateTask();
  const triageTask = useTriageTask();
  const dueSoonTasks = useDueSoonTasks(plannerScope);
  const uid = user?.uid ?? '';

  const scopedTasks = useCallback((tasks: Task[]) => {
    const filtered = plannerScope === 'me'
      ? tasks.filter((task) => isTaskVisibleInMe(task, task.investmentId ? investments.find((investment) => investment.id === task.investmentId) : undefined, uid))
      : tasks.filter((task) => isTaskVisibleInFamily(task, task.investmentId ? investments.find((investment) => investment.id === task.investmentId) : undefined));
    return sortTasksWithinInvestments(filtered, investments, plannerScope, uid);
  }, [investments, plannerScope, uid]);

  const scopedVitalTasks = useMemo(() => scopedTasks(vitalTasks), [scopedTasks, vitalTasks]);
  const scopedOtherTasks = useMemo(() => scopedTasks(otherTasks), [scopedTasks, otherTasks]);
  const scopedInboxTasks = useMemo(() => scopedTasks(inboxTasks), [scopedTasks, inboxTasks]);
  const allSizedTasks = useMemo(() => [...scopedVitalTasks, ...scopedOtherTasks], [scopedVitalTasks, scopedOtherTasks]);
  const allRoutineTasks = useRoutineTasks();
  const routineTasks = useMemo(() => scopedTasks(allRoutineTasks), [scopedTasks, allRoutineTasks]);
  const routineTaskIds = useMemo(() => new Set(routineTasks.map((t) => t.id)), [routineTasks]);

  const [sidebarMode, setSidebarMode] = useState<SidebarMode>(() => {
    const saved = readPlannerStorage(plannerScope, 'sidebarMode');
    if (saved === 'vital' || saved === 'other') return saved;
    return 'vital';
  });
  const [sidebarOnlySmall, setSidebarOnlySmall] = useState(() =>
    readPlannerStorage(plannerScope, 'sidebarOnlySmall') === '1',
  );
  const dueSoonForSidebar = useMemo(
    () => (sidebarOnlySmall ? dueSoonTasks.filter((t) => t.size === 'S') : dueSoonTasks),
    [dueSoonTasks, sidebarOnlySmall],
  );
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const listPaneScrollRef = useRef<HTMLDivElement>(null);
  const taskDrawerScrollRef = useRef<HTMLDivElement>(null);

  const sidebarListTasks = useMemo(() => {
    const base = sidebarMode === 'vital' ? scopedVitalTasks : scopedOtherTasks;
    return sidebarOnlySmall ? base.filter((t) => t.size === 'S') : base;
  }, [sidebarMode, scopedVitalTasks, scopedOtherTasks, sidebarOnlySmall]);

  const listScrollStabilizeKey = useMemo(
    () =>
      [
        expandedTaskId,
        sidebarMode,
        sidebarOnlySmall,
        sidebarListTasks
          .map((t) => `${t.id}:${t.investmentId ?? ''}:${t.vital === true ? 1 : t.vital === false ? 0 : 'u'}:${t.deadline ?? ''}:${t.size ?? ''}`)
          .join('|'),
        dueSoonForSidebar.map((t) => `${t.id}:${t.deadline ?? ''}`).join('|'),
      ].join('\n'),
    [expandedTaskId, sidebarMode, sidebarOnlySmall, sidebarListTasks, dueSoonForSidebar],
  );

  const getTaskListScrollParent = useCallback(
    () => (isMobile ? taskDrawerScrollRef.current : listPaneScrollRef.current),
    [isMobile],
  );

  usePreserveExpandedTaskRowScroll(expandedTaskId, getTaskListScrollParent, listScrollStabilizeKey);
  const dayGridElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const [placedTaskDragPreview, setPlacedTaskDragPreview] = useState<PlacedTaskDragPreview | null>(null);
  const sidebarDropDurationHoursRef = useRef(2);
  const [dayCount, setDayCount] = useState<DesktopCalendarDayCount>(() =>
    desktopCalendarDayCountFromStorage(readPlannerStorage(plannerScope, 'dayCount')),
  );
  const [wakeUpHour, setWakeUpHour] = useState(() => {
    const saved = readPlannerStorage(plannerScope, 'wakeUpHour');
    return saved ? parseInt(saved, 10) : 5;
  });
  const [bedTimeHour, setBedTimeHour] = useState(() => {
    const saved = readPlannerStorage(plannerScope, 'bedTimeHour');
    return saved ? parseInt(saved, 10) : 23;
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [captureValue, setCaptureValue] = useState('');
  const [startDate, setStartDate] = useState<Date>(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });

  const [shouldBustCache, setShouldBustCache] = useState(false);

  useEffect(() => {
    writePlannerStorage(plannerScope, 'sidebarMode', sidebarMode);
  }, [plannerScope, sidebarMode]);
  useEffect(() => {
    writePlannerStorage(plannerScope, 'sidebarOnlySmall', sidebarOnlySmall ? '1' : '0');
  }, [plannerScope, sidebarOnlySmall]);
  /** After autosave, follow Vital/Other tab to match expanded task so it stays in-list before paint. */
  useLayoutEffect(() => {
    if (!expandedTaskId) return;
    const expanded = allSizedTasks.find((t) => t.id === expandedTaskId);
    if (!expanded) return;
    const want: SidebarMode = expanded.vital === true ? 'vital' : 'other';
    if (want !== sidebarMode) {
      setSidebarMode(want);
    }
  }, [expandedTaskId, allSizedTasks, sidebarMode]);

  /** If "only S" hides the expanded task, turn the filter off instead of closing the card. */
  useLayoutEffect(() => {
    if (!expandedTaskId || !sidebarOnlySmall) return;
    const expanded = allSizedTasks.find((t) => t.id === expandedTaskId);
    if (expanded && expanded.size !== 'S') {
      setSidebarOnlySmall(false);
    }
  }, [expandedTaskId, sidebarOnlySmall, allSizedTasks]);
  useEffect(() => {
    writePlannerStorage(plannerScope, 'dayCount', dayCount.toString());
  }, [plannerScope, dayCount]);
  useEffect(() => {
    writePlannerStorage(plannerScope, 'wakeUpHour', wakeUpHour.toString());
  }, [plannerScope, wakeUpHour]);
  useEffect(() => {
    writePlannerStorage(plannerScope, 'bedTimeHour', bedTimeHour.toString());
  }, [plannerScope, bedTimeHour]);

  // Five columns need room next to the task list; fall back to two days in a narrow window.
  const calendarPaneWidth = viewportWidth - TASK_LIST_PANE_WIDTH_PX;
  const visibleDayCount = isMobile
    ? 1
    : dayCount === 5 && calendarPaneWidth < 5 * MIN_DAY_COLUMN_WIDTH_PX
      ? 2
      : dayCount;

  const calendarAtPastLimit = useMemo(
    () => isCalendarScrollAtPastLimit(startDate, visibleDayCount),
    [startDate, visibleDayCount],
  );
  const calendarAtFutureLimit = useMemo(
    () => isCalendarScrollAtFutureLimit(startDate, visibleDayCount),
    [startDate, visibleDayCount],
  );

  useEffect(() => {
    setStartDate((prev) => clampStartDateForCalendarScroll(prev, visibleDayCount));
  }, [visibleDayCount]);

  // Compute visible dates
  const visibleDates = useMemo(() => {
    return Array.from({ length: visibleDayCount }, (_, i) => addDays(startDate, i));
  }, [startDate, visibleDayCount]);

  useEffect(() => {
    if (!isMobile) setDrawerOpen(false);
  }, [isMobile]);

  const dateKeys = useMemo(() => visibleDates.map(toDateKey), [visibleDates]);
  const calendarAllDayLayoutSyncKey = useMemo(() => dateKeys.join(','), [dateKeys]);
  const dateKeysRef = useRef(dateKeys);
  dateKeysRef.current = dateKeys;
  const todayKey = toDateKey(new Date());

  const updateTask = useUpdateTask();

  // Derived map for easy lookup
  const placedTasksMap = useMemo(() => {
    const map: Record<string, { date: string; startHour: number; duration: number }> = {};
    [...allSizedTasks, ...dueSoonTasks, ...routineTasks].forEach(t => {
      if (t.placement) {
        map[t.id] = t.placement;
      }
    });
    return map;
  }, [allSizedTasks, dueSoonTasks, routineTasks]);

  const schedulableCalendarTasks = useMemo(() => {
    const fromDueSoon = dueSoonTasks.filter(t => t.size != null);
    const byId = new Map<string, Task>();
    // Routines show at their usual time whether or not they have been sized.
    for (const t of [...allSizedTasks, ...fromDueSoon, ...routineTasks]) {
      byId.set(t.id, t);
    }
    return [...byId.values()];
  }, [allSizedTasks, dueSoonTasks, routineTasks]);

  const calendarQuery = useEventsForRange(dateKeys[0], Math.max(dateKeys.length, 1), shouldBustCache);
  const apiConfigured = calendarQuery.isConfigured;
  const syncWarnings = calendarQuery.data?.syncWarnings || [];

  const { data: calendarFeeds = [] } = useCalendarFeeds();
  const visibleFeedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const feed of calendarFeeds) {
      if (feed.hiddenByUser) continue;
      if (plannerScope === 'family') {
        if (feed.sharedWithFamily) ids.add(feed.id);
      } else {
        // Me view: own enabled feeds + shared feeds
        if (feed.isOwner && feed.enabled) ids.add(feed.id);
        else if (!feed.isOwner && feed.sharedWithFamily) ids.add(feed.id);
      }
    }
    return ids;
  }, [calendarFeeds, plannerScope]);

  /** Feeds drawn as background zones (an ideal-schedule calendar) rather than as events. */
  const backgroundFeedIds = useMemo(
    () => new Set(calendarFeeds.filter((f) => f.display === 'background').map((f) => f.id)),
    [calendarFeeds],
  );

  const handleRefresh = useCallback(() => {
    setShouldBustCache(true);
    // Reset the flag after a short delay so subsequent range changes use cache again
    setTimeout(() => setShouldBustCache(false), 1000);
  }, []);

  const handleInboxSetSize = useCallback((id: string, taskSize: TaskSize) => {
    triageTask.mutate({ id, size: taskSize });
  }, [triageTask]);

  const handleInboxSetVital = useCallback((id: string, taskVital: boolean) => {
    triageTask.mutate({ id, vital: taskVital });
  }, [triageTask]);

  // Build calendar events per day
  const eventsPerDay = useMemo(() => {
    const scopedEvents = calendarQuery.data?.events
      ? calendarQuery.data.events.filter(e => !e.feedId || visibleFeedIds.has(e.feedId))
      : [];
    const allRangeEvents = scopedEvents.length > 0 ? icalToCalEvents(scopedEvents) : [];

    return dateKeys.map((dateKey) => {
      const dayIcalEvents: CalEvent[] = [];
      for (const e of allRangeEvents) {
        let ce: CalendarEvent | undefined;
        if (e.id.startsWith('mirror-')) {
          const docId = e.id.slice('mirror-'.length);
          ce = calendarQuery.data?.events.find((ev) => ev.mirrorDocId === docId);
        } else if (e.id.startsWith('ical-')) {
          const idx = parseInt(e.id.replace('ical-', ''), 10);
          ce = calendarQuery.data?.events[idx];
        }
        if (!ce || !eventOverlapsDateKey(ce, dateKey)) continue;
        dayIcalEvents.push(ce.feedId && backgroundFeedIds.has(ce.feedId) ? { ...e, background: true } : e);
      }

      // Fallback logic
      const baseEvents = calendarQuery.data !== null && calendarQuery.data !== undefined
        ? dayIcalEvents
        : (dateKey === todayKey ? MOCK_CAL_EVENTS : []);

      const events: CalEvent[] = [...baseEvents];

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
        if (task.placement && task.placement.date === dateKey) {
          events.push({
            id: `task-${task.id}`,
            title: task.title,
            startHour: task.placement.startHour,
            duration: task.placement.duration,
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
            investmentName: investments.find(i => i.id === task.investmentId)?.name,
          });
        }
      }

      // Upcoming routine occurrences that have no task yet: drawn dashed at the usual time.
      const lastDateKey = dateKeys[dateKeys.length - 1];
      for (const task of routineTasks) {
        const occurrenceKey = deadlineDayKey(task.deadline);
        if (!occurrenceKey || !task.usualTime || dateKey <= occurrenceKey) continue;
        if (!projectOccurrences(task.recurrence, occurrenceKey, lastDateKey).includes(dateKey)) continue;
        if (task.placement?.date === dateKey) continue;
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
  }, [dateKeys, calendarQuery.data, visibleFeedIds, backgroundFeedIds, schedulableCalendarTasks, routineTasks, routineTaskIds, todayKey, placedTaskDragPreview, isMobile]);

  // Minute tick for the "Now" bar.
  const [nowTick, setNowTick] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNowTick(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  /** Today's current and next background zone, when today is on screen. */
  const nowBar = useMemo(() => {
    const idx = dateKeys.indexOf(todayKey);
    if (idx === -1) return null;
    const zones = (eventsPerDay[idx] ?? [])
      .filter((e) => e.background && !e.allDay)
      .sort((a, b) => a.startHour - b.startHour);
    if (zones.length === 0) return null;
    const h = nowTick.getHours() + nowTick.getMinutes() / 60;
    const current = zones.find((z) => h >= z.startHour && h < z.startHour + z.duration) ?? null;
    const after = current ? current.startHour + current.duration : h;
    const next = zones.find((z) => z !== current && z.startHour >= after) ?? null;
    if (!current && !next) return null;
    return { current, next };
  }, [dateKeys, todayKey, eventsPerDay, nowTick]);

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
    return Math.max(...eventsPerDay.map(dayEvents => dayEvents.filter(e => e.allDay).length), 0);
  }, [eventsPerDay]);

  const allDayHeightsRef = useRef<Map<string, number>>(new Map());
  const [allDayHeight, setAllDayHeight] = useState<number | undefined>(undefined);

  const handleAllDayHeightMeasured = useCallback((dk: string, height: number) => {
    const allowed = new Set(dateKeysRef.current);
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

  // Reset measurements when visible dates change
  useEffect(() => {
    allDayHeightsRef.current.clear();
    setAllDayHeight(undefined);
  }, [dateKeys.join(',')]);

  const registerDayGrid = useCallback((dk: string, el: HTMLDivElement | null) => {
    const m = dayGridElementsRef.current;
    if (el) m.set(dk, el);
    else m.delete(dk);
  }, []);

  const computeTimedDragPlacement = useCallback(
    (clientX: number, clientY: number, prevDateKey: string, duration: number): { dateKey: string; startHour: number } | null => {
      const grids = dayGridElementsRef.current;
      const dateKey = resolveStickyDateKey(grids, dateKeys, prevDateKey, clientX);
      const grid = grids.get(dateKey);
      if (!grid) return null;
      const rect = grid.getBoundingClientRect();
      const y = clientY - rect.top;
      let hour = wakeUpHour + y / PX_PER_HOUR;
      hour = snapToGrid(Math.max(wakeUpHour, Math.min(hour, bedTimeHour)));
      const startHour = Math.max(wakeUpHour, Math.min(hour, bedTimeHour - duration));
      return { dateKey, startHour };
    },
    [dateKeys, wakeUpHour, bedTimeHour],
  );

  const computeTimedDragPlacementIfInside = useCallback(
    (clientX: number, clientY: number, prevDateKey: string, duration: number): { dateKey: string; startHour: number } | null => {
      const grids = dayGridElementsRef.current;
      const dateKey = resolveStickyDateKey(grids, dateKeys, prevDateKey, clientX);
      const grid = grids.get(dateKey);
      if (!grid) return null;
      const rect = grid.getBoundingClientRect();
      if (clientY < rect.top || clientY > rect.bottom) return null;
      const y = clientY - rect.top;
      let hour = wakeUpHour + y / PX_PER_HOUR;
      hour = snapToGrid(Math.max(wakeUpHour, Math.min(hour, bedTimeHour)));
      const startHour = Math.max(wakeUpHour, Math.min(hour, bedTimeHour - duration));
      return { dateKey, startHour };
    },
    [dateKeys, wakeUpHour, bedTimeHour],
  );

  const computeAllDayDragDateKey = useCallback(
    (clientX: number, prevDateKey: string) =>
      resolveStickyDateKey(dayGridElementsRef.current, dateKeys, prevDateKey, clientX),
    [dateKeys],
  );

  // On a phone, a task tapped on the calendar opens right there instead of in the task list.
  const [calendarTaskId, setCalendarTaskId] = useState<string | null>(null);
  const calendarTask = useMemo(
    () => (calendarTaskId ? [...allSizedTasks, ...dueSoonTasks].find((t) => t.id === calendarTaskId) ?? null : null),
    [calendarTaskId, allSizedTasks, dueSoonTasks],
  );
  const completeTask = useCompleteTask();
  const iceboxTask = useIceboxTask();

  const focusPlacedTaskInList = useCallback(
    (taskId: string) => {
      const task = [...allSizedTasks, ...dueSoonTasks].find((t) => t.id === taskId);
      if (!task) return;

      if (isMobile) {
        setCalendarTaskId(taskId);
        return;
      }

      setSidebarMode(task.vital === true ? 'vital' : 'other');

      setExpandedTaskId(taskId);
      if (isMobile) setDrawerOpen(true);

      requestAnimationFrame(() => {
        const safe = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(taskId) : taskId;
        document.querySelector(`[data-task-row-id="${safe}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    },
    [allSizedTasks, dueSoonTasks, isMobile],
  );

  const handleSidebarCalendarDragStart = useCallback((task: Task) => {
    sidebarDropDurationHoursRef.current = defaultPlacementDurationHoursForTaskSize(task.size);
  }, []);

  const handleSidebarCalendarDragEnd = useCallback(() => {
    sidebarDropDurationHoursRef.current = 2;
  }, []);

  const handleTaskDrop = useCallback((taskId: string, startHour: number, dateKey: string) => {
    const task = [...allSizedTasks, ...dueSoonTasks].find(t => t.id === taskId);
    if (!task) return;
    const duration = task.placement?.duration ?? defaultPlacementDurationHoursForTaskSize(task.size);
    const clampedStart = Math.max(wakeUpHour, Math.min(startHour, bedTimeHour - duration));
    updateTask.mutate({
      id: taskId,
      data: {
        placement: {
          date: dateKey,
          startHour: clampedStart,
          duration,
        },
      },
    });
  }, [allSizedTasks, dueSoonTasks, updateTask, wakeUpHour, bedTimeHour]);

  const handleTaskMove = useCallback((taskId: string, startHour: number, dateKey: string) => {
    const task = [...allSizedTasks, ...dueSoonTasks].find(t => t.id === taskId);
    if (!task || !task.placement) return;
    updateTask.mutate({
      id: taskId,
      data: {
        placement: { ...task.placement, startHour, date: dateKey },
      },
    });
  }, [allSizedTasks, dueSoonTasks, updateTask]);

  const handleTaskAllDayMove = useCallback((taskId: string, dateKey: string) => {
    const task = [...allSizedTasks, ...dueSoonTasks].find(t => t.id === taskId);
    if (!task) return;
    const base = task.placement ?? { date: dateKey, startHour: 0, duration: 24 };
    updateTask.mutate({
      id: taskId,
      data: {
        placement: { ...base, date: dateKey },
      },
    });
  }, [allSizedTasks, dueSoonTasks, updateTask]);

  const handleTaskResize = useCallback((taskId: string, duration: number) => {
    const task = [...allSizedTasks, ...dueSoonTasks].find(t => t.id === taskId);
    if (!task || !task.placement) return;
    updateTask.mutate({
      id: taskId,
      data: {
        placement: { ...task.placement, duration },
      },
    });
  }, [allSizedTasks, dueSoonTasks, updateTask]);

  const handleTaskRemove = useCallback((taskId: string) => {
    updateTask.mutate({
      id: taskId,
      data: { placement: null },
    });
  }, [updateTask]);

  const handleCapture = () => {
    if (!captureValue.trim()) return;
    createTask.mutate({ title: captureValue.trim() });
    setCaptureValue('');
    // On a phone the inbox is inside the task drawer, so confirm the capture here.
    if (isMobile && !drawerOpen) showToast('Added to your inbox', 'success');
  };

  const unplacedDueCount = dueSoonForSidebar.filter(
    (task) => !task.placement && isOverdueOrDueToday(task.deadline),
  ).length;

  const handleSidebarModeSelect = useCallback(
    (mode: SidebarMode) => {
      if (mode === sidebarMode) return;
      if (expandedTaskId) {
        const nextBase = mode === 'vital' ? scopedVitalTasks : scopedOtherTasks;
        const nextList = sidebarOnlySmall ? nextBase.filter((t) => t.size === 'S') : nextBase;
        const inMain = nextList.some((t) => t.id === expandedTaskId);
        const inDueSoon = dueSoonForSidebar.some((t) => t.id === expandedTaskId);
        if (!inMain && !inDueSoon) {
          setExpandedTaskId(null);
        }
      }
      setSidebarMode(mode);
    },
    [
      sidebarMode,
      expandedTaskId,
      scopedVitalTasks,
      scopedOtherTasks,
      sidebarOnlySmall,
      dueSoonForSidebar,
    ],
  );

  const navigateBack = () =>
    setStartDate((prev) => clampStartDateForCalendarScroll(addDays(prev, -1), visibleDayCount));
  const navigateForward = () =>
    setStartDate((prev) => clampStartDateForCalendarScroll(addDays(prev, 1), visibleDayCount));
  const goToToday = () => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    setStartDate(clampStartDateForCalendarScroll(d, visibleDayCount));
  };

  const sidebarContent = (
    <>
      {dueSoonForSidebar.length > 0 && (
        <DueSoonSidebar
          tasks={dueSoonForSidebar}
          placedTasks={placedTasksMap}
          investments={investments}
          expandedTaskId={expandedTaskId}
          onExpandedTaskIdChange={setExpandedTaskId}
          onCalendarDragFromSidebarStart={handleSidebarCalendarDragStart}
          onCalendarDragFromSidebarEnd={handleSidebarCalendarDragEnd}
        />
      )}

      {/* Capture + Inbox */}
      <div style={{ marginBottom: '12px' }}>
        <input
          type="text"
          value={captureValue}
          onChange={e => setCaptureValue(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') handleCapture(); }}
          placeholder="+ Add a task..."
          style={{
            width: '100%',
            padding: '10px 14px',
            border: '1px solid #E7E3DF',
            borderRadius: '12px',
            fontSize: '14px',
            background: '#fff',
            color: '#1D212B',
            outline: 'none',
            fontFamily: 'inherit',
            boxSizing: 'border-box',
            transition: 'border-color 0.2s ease',
          }}
        />

        {inboxTasks.length > 0 && (
          <div style={{ marginTop: '8px' }}>
            {scopedInboxTasks.map(task => {
              // While size is unset, legacy docs often have vital:false; treat as “not chosen” so neither pill looks selected.
              const importanceForUi: boolean | null =
                task.size == null && task.vital === false ? null : task.vital;
              return (
                <div key={task.id} style={listCardStyle}>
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
                        width: '100%',
                        minWidth: 0,
                        whiteSpace: 'normal',
                        wordBreak: 'break-word',
                      }}
                    >
                      {task.title}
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
                      {(['S', 'M', 'L'] as const).map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => handleInboxSetSize(task.id, s)}
                          style={{
                            ...triageSizeBtnStyle, ...touchChip,
                            ...(task.size === s ? triageSizeBtnSelectedStyle : {}),
                          }}
                          title={`Size: ${formatTaskSizeForUi(s)}`}
                        >
                          {formatTaskSizeForUi(s)}
                        </button>
                      ))}
                      <span style={triageControlDividerStyle} aria-hidden>
                        |
                      </span>
                      <button
                        type="button"
                        onClick={() => handleInboxSetVital(task.id, true)}
                        style={{
                          ...triageImportanceIdleStyle, ...touchChip,
                          ...(importanceForUi === true ? triageImportanceVitalActiveStyle : {}),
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
                          ...(importanceForUi === false ? triageImportanceOtherActiveStyle : {}),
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
            border: '1px solid #E7E3DF',
            borderRadius: '12px',
            overflow: 'hidden',
            background: '#F2F0ED',
          }}
        >
          {(['vital', 'other'] as const).map((mode) => (
            <div
              key={mode}
              onClick={() => handleSidebarModeSelect(mode)}
              style={{
                flex: 1,
                textAlign: 'center',
                padding: '8px',
                cursor: 'pointer',
                fontSize: '14px',
                color: sidebarMode === mode ? '#fff' : '#1D212B',
                background: sidebarMode === mode ? '#EA6657' : 'transparent',
                fontWeight: sidebarMode === mode ? 700 : 500,
                userSelect: 'none',
                textTransform: 'capitalize',
                transition: 'all 0.2s ease',
                borderRadius: '12px',
              }}
            >
              {mode === 'vital' ? 'Vital' : 'Other'}
            </div>
          ))}
        </div>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            flexShrink: 0,
            padding: '6px 10px',
            border: '1px solid #E7E3DF',
            borderRadius: '12px',
            background: '#fff',
            cursor: 'pointer',
            userSelect: 'none',
            whiteSpace: 'nowrap',
            fontSize: '13px',
            color: '#1D212B',
            fontWeight: 500,
            boxSizing: 'border-box',
          }}
        >
          <input
            type="checkbox"
            checked={sidebarOnlySmall}
            onChange={(e) => setSidebarOnlySmall(e.target.checked)}
            style={{
              width: '14px',
              height: '14px',
              margin: 0,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          />
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            only
            <span style={sizeBadgeStyle}>{formatTaskSizeForUi('S')}</span>
          </span>
        </label>
      </div>

      <TaskSidebar
        tasks={sidebarListTasks}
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
              paddingLeft: 0,
              paddingRight: 0,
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
        <div
          ref={calendarScrollRef}
          style={{
            // Day changes resize the all-day row; don't let the browser nudge the scroll position.
            overflowAnchor: 'none',
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            background: '#FBFAF9',
            borderRight: '1px solid #E7E3DF',
            overflow: 'auto',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          <div
            style={{
              padding: '12px 12px',
              boxSizing: 'border-box',
              minWidth: 'min-content',
            }}
          >
          {/* Controls and the Now bar stay fixed; the day grids scroll beneath them. */}
          <div
            ref={stickyTopRef}
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 70,
              background: '#FBFAF9',
              margin: '-12px -12px 0',
              padding: '12px 12px 0',
            }}
          >
          {isMobile && (
            <div style={{ marginBottom: '10px', display: 'grid', gap: '8px' }}>
              <input
                type="text"
                value={captureValue}
                onChange={e => setCaptureValue(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleCapture(); }}
                enterKeyHint="done"
                placeholder="+ Add a task..."
                aria-label="Add a task"
                style={mobileCaptureInputStyle}
              />
              {unplacedDueCount > 0 && (
                <button type="button" onClick={() => setDrawerOpen(true)} style={mobileDueBannerStyle}>
                  <span>{unplacedDueCount} due or overdue</span>
                  <span aria-hidden>View ›</span>
                </button>
              )}
            </div>
          )}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '12px',
          }}>
            <button onClick={goToToday} style={{ ...navBtn, ...touchTarget, fontSize: '12px', padding: '4px 12px' }}>
              Today
            </button>
            <button
              type="button"
              onClick={navigateBack}
              disabled={calendarAtPastLimit}
              style={{
                ...navBtn, ...touchTarget,
                ...(calendarAtPastLimit ? navBtnDisabled : {}),
              }}
              title={calendarAtPastLimit ? 'At earliest date in range' : 'Previous day'}
              aria-label={calendarAtPastLimit ? 'Previous day (disabled, at range start)' : 'Previous day'}
            >
              ←
            </button>
            <button
              type="button"
              onClick={navigateForward}
              disabled={calendarAtFutureLimit}
              style={{
                ...navBtn, ...touchTarget,
                ...(calendarAtFutureLimit ? navBtnDisabled : {}),
              }}
              title={calendarAtFutureLimit ? 'At latest date in range' : 'Next day'}
              aria-label={calendarAtFutureLimit ? 'Next day (disabled, at range end)' : 'Next day'}
            >
              →
            </button>
            
            <div style={{ flex: 1 }} />

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button 
                onClick={handleRefresh}
                disabled={calendarQuery.isFetching}
                style={{ ...navBtn, ...touchTarget, padding: '4px 8px', fontSize: '14px', opacity: calendarQuery.isFetching ? 0.5 : 1 }}
                title="Refresh Calendar"
              >
                {calendarQuery.isFetching ? '⏳' : '🔄'}
              </button>

              {!isMobile && (
                <>
                  <select
                    value={dayCount}
                    onChange={(e) =>
                      setDayCount(parseInt(e.target.value, 10) as DesktopCalendarDayCount)
                    }
                    style={{
                      padding: '4px 8px',
                      border: '1px solid #E7E3DF',
                      borderRadius: '8px',
                      background: '#fff',
                      fontSize: '12px',
                      color: '#1D212B',
                      fontFamily: 'inherit',
                      cursor: 'pointer',
                      outline: 'none',
                    }}
                  >
                    {([2, 5] as const).map((count) => (
                      <option key={count} value={count}>
                        {count} Days
                      </option>
                    ))}
                  </select>
                  
                  <button 
                    onClick={() => setIsSettingsOpen(true)}
                    style={{ ...navBtn, ...touchTarget, padding: '4px 8px', fontSize: '14px' }}
                    title="Calendar Settings"
                  >
                    ⚙️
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
            const zone = nowBar.current ?? nowBar.next!;
            const p = CALENDAR_FEED_PALETTE[normalizeFeedColorId(zone.color)];
            return (
              <div
                aria-live="polite"
                style={{
                  height: `${NOW_BAR_HEIGHT_PX}px`,
                  marginBottom: `${NOW_BAR_GAP_PX}px`,
                  boxSizing: 'border-box',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '0 10px',
                  borderRadius: '8px',
                  background: nowBar.current ? hsl(p.bg) : '#FFFFFF',
                  border: `1px solid ${hslAlpha(p.border, 0.18)}`,
                  color: hsl(p.border),
                  fontSize: '13px',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                }}
              >
                {nowBar.current ? (
                  <>
                    <span style={{ fontWeight: 700 }}>Now</span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {nowBar.current.title} until {formatHourMinute(nowBar.current.startHour + nowBar.current.duration)}
                    </span>
                    {nowBar.next && (
                      <span style={{ marginLeft: 'auto', fontSize: '12px', opacity: 0.85, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        next: {nowBar.next.title}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span style={{ fontWeight: 700 }}>Next</span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {zone.title} at {formatHourMinute(zone.startHour)}
                    </span>
                  </>
                )}
              </div>
            );
          })()}
          </div>

          <div style={{ display: 'flex', gap: '0px' }}>
            {visibleDates.map((date, i) => (
              <DayCalendar
                key={dateKeys[i]}
                date={formatDateHeader(date, dateKeys[i] === todayKey)}
                dateKey={dateKeys[i]}
                events={eventsPerDay[i]}
                maxAllDayCount={maxAllDayCount}
                allDayHeight={allDayHeight}
                allDayLayoutSyncKey={calendarAllDayLayoutSyncKey}
                onAllDayHeightMeasured={handleAllDayHeightMeasured}
                startHour={wakeUpHour}
                endHour={bedTimeHour}
                compact
                stickyHeaderTop={stickyTopPx}
                showLabels={i === 0}
                isToday={dateKeys[i] === todayKey}
                registerDayGrid={registerDayGrid}
                onPlacedTaskInList={focusPlacedTaskInList}
                computeTimedDragPlacement={computeTimedDragPlacement}
                computeTimedDragPlacementIfInside={computeTimedDragPlacementIfInside}
                computeAllDayDragDateKey={computeAllDayDragDateKey}
                onTaskDrop={handleTaskDrop}
                onTaskMove={handleTaskMove}
                onTaskAllDayMove={handleTaskAllDayMove}
                onTaskResize={handleTaskResize}
                onTaskRemove={handleTaskRemove}
                onPlacedTaskDragPreviewChange={setPlacedTaskDragPreview}
                activePlacedDragTaskId={placedTaskDragPreview?.taskId ?? null}
                sidebarDropDurationHoursRef={sidebarDropDurationHoursRef}
              />
            ))}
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

        {/* Task list — scrolls independently from calendar */}
        {!isMobile && (
          <div
            ref={listPaneScrollRef}
            style={{
              width: `${TASK_LIST_PANE_WIDTH_PX}px`,
              flexShrink: 0,
              minHeight: 0,
              padding: '12px 16px',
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

      {isMobile && calendarTask && (
        <TaskSheet
          task={calendarTask}
          onClose={() => setCalendarTaskId(null)}
          onComplete={(id) => completeTask.mutate(id)}
          onIcebox={(id) => iceboxTask.mutate(id)}
        />
      )}

      <SideDrawer open={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} title="Calendar Settings">
        <div style={{ display: 'grid', gap: '20px', padding: '16px' }}>
          <div>
            <label style={settingLabelStyle}>Wake Up (Hour 0-23)</label>
            <input 
              type="number" 
              min="0" 
              max="23" 
              value={wakeUpHour} 
              onChange={e => setWakeUpHour(parseInt(e.target.value, 10) || 0)}
              style={settingInputStyle}
            />
          </div>
          <div>
            <label style={settingLabelStyle}>Go to Bed (Hour 0-23)</label>
            <input 
              type="number" 
              min="0" 
              max="23" 
              value={bedTimeHour} 
              onChange={e => setBedTimeHour(parseInt(e.target.value, 10) || 0)}
              style={settingInputStyle}
            />
          </div>
          <div style={{ fontSize: '13px', color: '#6b7280', lineHeight: 1.5 }}>
            Adjusting these will change the visible range of your daily calendar.
          </div>
          {plannerScope === 'me' && (
            <div style={{ borderTop: '1px solid #E7E3DF', paddingTop: '16px' }}>
              <CalendarFeedSettings />
            </div>
          )}
        </div>
      </SideDrawer>

    </div>
  );
}

const mobileCaptureInputStyle: React.CSSProperties = {
  width: '100%',
  minHeight: '44px',
  padding: '10px 14px',
  border: '1px solid #E7E3DF',
  borderRadius: '12px',
  fontSize: '16px',
  background: '#fff',
  color: '#1D212B',
  outline: 'none',
  fontFamily: 'inherit',
  boxSizing: 'border-box',
};

const mobileDueBannerStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  width: '100%',
  minHeight: '40px',
  padding: '8px 14px',
  border: '1px solid #F3C9C4',
  borderRadius: '12px',
  background: '#FDF1EF',
  color: '#B4443A',
  fontSize: '13px',
  fontWeight: 600,
  fontFamily: 'inherit',
  cursor: 'pointer',
  boxSizing: 'border-box',
};

const navBtn: React.CSSProperties = {
  padding: '4px 10px',
  border: '1px solid #E7E3DF',
  borderRadius: '8px',
  background: '#fff',
  cursor: 'pointer',
  fontSize: '16px',
  fontWeight: 600,
  color: '#1D212B',
  fontFamily: 'inherit',
  transition: 'all 0.15s ease',
};

const navBtnDisabled: React.CSSProperties = {
  opacity: 0.35,
  cursor: 'not-allowed',
};

/** Size triage: neutral “chip” look (distinct from importance pills). */
const triageSizeBtnStyle: React.CSSProperties = {
  padding: '4px 10px',
  border: '1px solid #C9C4BE',
  borderRadius: '6px',
  background: '#fff',
  cursor: 'pointer',
  fontSize: '12px',
  fontWeight: 700,
  color: '#1D212B',
  fontFamily: 'inherit',
  transition: 'all 0.15s ease',
  flexShrink: 0,
  minWidth: '32px',
};

const triageSizeBtnSelectedStyle: React.CSSProperties = {
  background: '#E8E4DF',
  borderColor: '#1D212B',
  boxShadow: 'inset 0 0 0 1px #1D212B',
};

/** Importance triage: idle state (both Vital and Other use this when unset). */
const triageImportanceIdleStyle: React.CSSProperties = {
  padding: '4px 10px',
  border: '1px solid #D4CFC9',
  borderRadius: '999px',
  background: 'transparent',
  cursor: 'pointer',
  fontSize: '12px',
  fontWeight: 600,
  color: '#5c6470',
  fontFamily: 'inherit',
  transition: 'all 0.15s ease',
  flexShrink: 0,
};

const triageImportanceVitalActiveStyle: React.CSSProperties = {
  background: '#EA6657',
  borderColor: '#EA6657',
  color: '#fff',
};

const triageImportanceOtherActiveStyle: React.CSSProperties = {
  background: '#475569',
  borderColor: '#475569',
  color: '#fff',
};

const triageControlDividerStyle: React.CSSProperties = {
  color: '#B8B2AB',
  fontSize: '13px',
  fontWeight: 300,
  userSelect: 'none',
  lineHeight: '26px',
  padding: '0 2px',
  flexShrink: 0,
};

const settingLabelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '14px',
  fontWeight: 500,
  color: '#1D212B',
  marginBottom: '6px',
};

const settingInputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  border: '1px solid #E7E3DF',
  borderRadius: '10px',
  fontSize: '14px',
  fontFamily: 'inherit',
  boxSizing: 'border-box',
};

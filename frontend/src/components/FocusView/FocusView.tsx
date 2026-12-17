import { RefreshCw, Settings, LoaderCircle } from 'lucide-react';
import { colors, calendarSize, calendarToolbarButton } from '../../theme/tokens';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { decodePlacementOnDay, localDayKey } from '@task-queue/shared';
import { journalTodayAction } from '../../api/dayNotes';
import { isRoutineTask } from '../../api/tasks';
import { useAuth } from '../../hooks/useAuth';
import { useCalendarFeeds, useEventsForRange } from '../../hooks/useCalendar';
import { useInvestments } from '../../hooks/useInvestments';
import {
  filterTasksByPlannerScope,
  useCompleteTask,
  useRoutineTasks,
  useSendTaskBackFromToday,
  useTasks,
} from '../../hooks/useTasks';
import { useIsMobile } from '../../hooks/useViewport';
import { firestoreTimeToMs } from '../../lib/firestoreTime';
import { usePendingCompletes } from '../../lib/pendingComplete';
import { CALENDAR_FEED_PALETTE, hslAlpha, hsl, normalizeFeedColorId } from '../../theme/calendarFeedPalette';
import { CalendarSettingsDrawer, useCalendarHours } from '../TodayView/CalendarSettingsDrawer';
import { DayCalendar } from '../TodayView/DayCalendar';
import { PX_PER_HOUR } from '../TodayView/dayCalendarConstants';
import type { CalendarQuickAddSlot, PlacedTaskDragPreview } from '../TodayView/dayCalendarTypes';
import { formatHourMinute, getTimedDragStart, markRoutineConflicts } from '../TodayView/dayCalendarUtils';
import { calendarEventTypeForTask, getCalendarEventsForDay, getNowZones } from '../TodayView/todayCalendarBridge';
import { formatDateHeader } from '../TodayView/todayDateUtils';
import { useCalendarTaskPlacement } from '../TodayView/useCalendarTaskPlacement';
import { DayNotesPanel } from './DayNotesPanel';

const buttonStyle: React.CSSProperties = {
  border: '1px solid #E7E3DF',
  borderRadius: '8px',
  background: '#fff',
  color: '#1D212B',
  fontFamily: 'inherit',
  fontSize: '13px',
  padding: '6px 12px',
  cursor: 'pointer',
};

export function FocusView() {
  const isMobile = useIsMobile();
  const { user } = useAuth();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = setInterval(tick, 60_000);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', tick);
    };
  }, []);

  const today = localDayKey(now);
  const hour = now.getHours() + now.getMinutes() / 60;
  const hours = useCalendarHours('me');
  const { wakeUpHour, bedTimeHour } = hours;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bustCache, setBustCache] = useState(false);
  const [quickAddSlot, setQuickAddSlot] = useState<CalendarQuickAddSlot | null>(null);
  const [placedTaskDragPreview, setPlacedTaskDragPreview] = useState<PlacedTaskDragPreview | null>(null);
  useEffect(() => {
    if (!bustCache) return;
    const timer = setTimeout(() => setBustCache(false), 1000);
    return () => clearTimeout(timer);
  }, [bustCache]);

  const calendarQuery = useEventsForRange(today, 1, bustCache);
  const { data: feeds } = useCalendarFeeds();
  const calendarEvents = useMemo(
    () => getCalendarEventsForDay(calendarQuery.data, feeds ?? [], 'me', today, today),
    [calendarQuery.data, feeds, today],
  );
  const { current, next } = getNowZones(calendarEvents, hour);

  const { data: activeTasks } = useTasks({ status: 'active' });
  const { data: completedTasks } = useTasks({ status: 'completed' });
  const { data: investments } = useInvestments('active');
  useRoutineTasks();
  const pendingCompletes = usePendingCompletes();
  const completeTask = useCompleteTask();
  const sendBack = useSendTaskBackFromToday();

  function completeFromToday(id: string) {
    if (!user) return;
    const date = localDayKey(new Date());
    completeTask.mutate(id, task => {
      void journalTodayAction(user.uid, { date, kind: 'done', text: `✓ Completed: ${task.title}`, taskId: id });
    });
  }

  function sendBackFromToday(id: string, title: string) {
    if (!user) return;
    const date = localDayKey(new Date());
    void sendBack.mutateAsync({ id, today }).then(changed => {
      if (changed) {
        return journalTodayAction(user.uid, { date, kind: 'back', text: `↩ Not today: ${title}`, taskId: id });
      }
    }).catch(() => {});
  }

  const placements = useMemo(() => {
    if (!investments || !user) return [];
    const completedToday = (completedTasks ?? []).filter((task) => {
      const ms = firestoreTimeToMs(task.completedAt);
      return ms !== 0 && localDayKey(new Date(ms)) === today;
    });
    const investmentById = new Map(investments.map((investment) => [investment.id, investment]));
    // During a completion refetch, prefer the committed record if both queries still contain it.
    const tasks = new Map([...(activeTasks ?? []), ...completedToday].map((task) => [task.id, task]));
    const pendingIds = new Set(pendingCompletes.map((task) => task.id));
    return filterTasksByPlannerScope([...tasks.values()], 'me', user.uid, investmentById).flatMap((task) => {
      const placement = decodePlacementOnDay(task.placement, today);
      if (!placement) return [];
      const completed = task.status === 'completed' || pendingIds.has(task.id);
      return [{ task, placement, completed, routine: isRoutineTask(task) }];
    });
  }, [activeTasks, completedTasks, investments, pendingCompletes, today, user]);

  const movableTasksById = useMemo(() => new Map(
    placements.filter(({ completed }) => !completed).map(({ task }) => [task.id, task]),
  ), [placements]);
  const placementHandlers = useCalendarTaskPlacement(movableTasksById, wakeUpHour, bedTimeHour);

  const events = useMemo(() => markRoutineConflicts([
    ...calendarEvents,
    ...placements.map(({ task, placement, completed, routine }) => {
      const visiblePlacement = !completed && placedTaskDragPreview?.taskId === task.id
        ? placedTaskDragPreview : placement;
      return {
        id: `task-${task.id}`,
        title: task.title,
        startHour: visiblePlacement.startHour,
        duration: visiblePlacement.duration,
        allDay: visiblePlacement.allDay,
        type: calendarEventTypeForTask(task),
        placedTaskId: task.id,
        completed,
        ...(routine ? { routine: 'current' as const } : {}),
      };
    }),
  ]), [calendarEvents, placements, placedTaskDragPreview]);

  const nowTasks = placements.filter(({ placement, completed }) => {
    if (completed || placement.allDay) return false;
    const { startHour, duration } = placement;
    const end = startHour + duration;
    return current
      ? startHour < current.startHour + current.duration && end > current.startHour
      : startHour <= hour && end > hour;
  }).sort((a, b) => a.placement.startHour - b.placement.startHour);
  const firstEnd = Math.min(...nowTasks.map(({ placement }) => placement.startHour + placement.duration));
  const nowTitle = current
    ? `${current.title} until ${formatHourMinute(current.startHour + current.duration)}`
    : Number.isFinite(firstEnd) ? `Until ${formatHourMinute(firstEnd)}` : null;
  const zoneColor = CALENDAR_FEED_PALETTE[normalizeFeedColorId(current?.color)];
  const taskChrome = { background: hslAlpha(CALENDAR_FEED_PALETTE.high.bg, 0.78), border: `1px dashed ${hsl(CALENDAR_FEED_PALETTE.high.foreground)}` };

  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const registerGrid = useCallback((_day: string, grid: HTMLDivElement | null) => {
    gridRef.current = grid;
  }, []);
  const computeTimedDragPlacement = useCallback(
    (_clientX: number, clientY: number, _prevDateKey: string, duration: number, insideOnly = false) => {
      const startHour = getTimedDragStart(gridRef.current, clientY, duration, wakeUpHour, bedTimeHour, insideOnly);
      return startHour === null ? null : { dateKey: today, startHour };
    },
    [today, wakeUpHour, bedTimeHour],
  );
  const computeTimedDragPlacementIfInside = useCallback(
    (clientX: number, clientY: number, prevDateKey: string, duration: number) =>
      computeTimedDragPlacement(clientX, clientY, prevDateKey, duration, true),
    [computeTimedDragPlacement],
  );
  useEffect(() => {
    if (isMobile) return;
    const scroll = scrollRef.current;
    const grid = gridRef.current;
    if (!scroll || !grid) return;
    const time = new Date();
    const hour = time.getHours() + time.getMinutes() / 60;
    const anchor = Math.min(Math.max(hour - 1, wakeUpHour), bedTimeHour);
    scroll.scrollTop = (anchor - wakeUpHour) * PX_PER_HOUR;
  }, [isMobile, today, wakeUpHour, bedTimeHour]);

  return (
    <div style={{
      height: '100%',
      maxWidth: '980px',
      marginInline: 'auto',
      display: 'flex',
      flexDirection: isMobile ? 'column' : 'row-reverse',
      overflow: isMobile ? 'auto' : 'hidden',
      background: colors.paper,
    }}>
      <aside style={{
        flex: isMobile ? '0 0 auto' : '0 1 460px',
        minWidth: isMobile ? 0 : '340px',
        padding: isMobile ? '12px' : '18px 20px',
        background: '#fff',
        borderLeft: isMobile ? undefined : '1px solid #E7E3DF',
        overflow: isMobile ? undefined : 'auto',
        boxSizing: 'border-box',
      }}>
        <section aria-labelledby="focus-now-heading" style={{ border: '1px solid #E7E3DF', borderRadius: '12px', overflow: 'hidden' }}>
          <div style={{
            display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '8px',
            padding: '10px 14px', background: hsl(zoneColor.bg),
          }}>
            <h2 id="focus-now-heading" style={{ margin: 0, fontSize: '11px', color: '#B4443A', textTransform: 'uppercase' }}>Now</h2>
            {nowTitle && <strong style={{ fontSize: '15px' }}>{nowTitle}</strong>}
            {next && (
              <span style={{ marginLeft: 'auto', fontSize: '12px', color: '#5c6470' }}>
                next: {next.title} at {formatHourMinute(next.startHour)}
              </span>
            )}
          </div>
          <div style={{ display: 'grid', gap: '10px', padding: '12px 14px' }}>
            {nowTasks.length === 0 && (
              <div style={{ color: '#6b7280', fontSize: '13px' }}>Nothing planned for this block.</div>
            )}
            {nowTasks.map(({ task, placement, routine }) => {
              const sendingBack = sendBack.isPending && sendBack.variables?.id === task.id;
              return (
                <div key={task.id} style={{
                  border: taskChrome.border, background: taskChrome.background, borderRadius: '10px', padding: '12px 14px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '8px' }}>
                    <strong style={{ flex: 1, overflowWrap: 'anywhere' }}>
                      {routine && <span aria-label="Routine">↻ </span>}{task.title}
                    </strong>
                    <span style={{ fontSize: '12px', color: '#5c6470', whiteSpace: 'nowrap' }}>
                      {formatHourMinute(placement.startHour)}–{formatHourMinute(placement.startHour + placement.duration)}
                    </span>
                  </div>
                  {task.notes && <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '4px', overflowWrap: 'anywhere' }}>{task.notes}</div>}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '10px' }}>
                    <button
                      type="button"
                      style={{ ...buttonStyle, background: '#1D212B', color: '#fff', borderColor: '#1D212B' }}
                      disabled={sendingBack}
                      onClick={() => completeFromToday(task.id)}
                    >
                      ✓ Complete
                    </button>
                    <button
                      type="button"
                      style={buttonStyle}
                      disabled={sendBack.isPending}
                      onClick={() => sendBackFromToday(task.id, task.title)}
                    >
                      Not today
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
        <div data-today-notes-slot>
          {user && <DayNotesPanel key={user.uid} uid={user.uid} today={today} />}
        </div>
      </aside>

      <section aria-label="Today's calendar" style={{
        display: 'flex', flexDirection: 'column', flex: isMobile ? '0 0 auto' : 1, minWidth: 0, minHeight: 0, padding: '12px',
      }}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginBottom: '8px' }}>
          <button
            type="button"
            aria-label="Refresh Calendar"
            title="Refresh Calendar"
            style={{ ...calendarToolbarButton, opacity: calendarQuery.isFetching ? 0.5 : 1 }}
            disabled={calendarQuery.isFetching}
            onClick={() => setBustCache(true)}
          >
            {calendarQuery.isFetching ? <LoaderCircle className="animate-spin" size={calendarSize.toolbarIcon} aria-hidden="true" /> : <RefreshCw size={calendarSize.toolbarIcon} aria-hidden="true" />}
          </button>
          {!isMobile && (
            <button type="button" aria-label="Calendar Settings" title="Calendar Settings" style={calendarToolbarButton} onClick={() => setSettingsOpen(true)}>
              <Settings size={calendarSize.toolbarIcon} aria-hidden="true" />
            </button>
          )}
        </div>
        {!calendarQuery.isConfigured && (
          <div style={{ marginBottom: '8px', fontSize: '12px', color: '#6b7280', textAlign: 'right' }}>
            Showing sample calendar events.
          </div>
        )}
        <div ref={scrollRef} style={{ overflow: isMobile ? undefined : 'auto', minHeight: 0 }}>
          <DayCalendar
            date={formatDateHeader(now, true)}
            dateKey={today}
            events={events}
            allDayLayoutSyncKey={today}
            startHour={wakeUpHour}
            endHour={bedTimeHour}
            compact={isMobile}
            stickyHeaderTop={isMobile ? undefined : 0}
            isToday
            showEmptyAllDayRow
            registerDayGrid={registerGrid}
            onTaskComplete={completeFromToday}
            {...placementHandlers}
            computeTimedDragPlacement={computeTimedDragPlacement}
            computeTimedDragPlacementIfInside={computeTimedDragPlacementIfInside}
            computeAllDayDragDateKey={() => today}
            onPlacedTaskDragPreviewChange={setPlacedTaskDragPreview}
            activePlacedDragTaskId={placedTaskDragPreview?.taskId ?? null}
            quickAddSlot={quickAddSlot}
            onQuickAddSlotChange={setQuickAddSlot}
            quickAddInsideColumn
          />
        </div>
      </section>
      <CalendarSettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} hours={hours} showFeeds />
    </div>
  );
}

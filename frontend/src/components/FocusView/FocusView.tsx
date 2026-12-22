import { RefreshCw, Settings, LoaderCircle, Star } from 'lucide-react';
import { colors, calendarSize, calendarToolbarButton, focusSize, radius, typeSize, shadow } from '../../theme/tokens';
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
import { getCalendarEventAccent, getZoneChrome } from '../../theme/calendarFeedPalette';
import { CalendarSettingsDrawer, useCalendarHours } from '../TodayView/CalendarSettingsDrawer';
import { DayCalendar } from '../TodayView/DayCalendar';
import { PX_PER_HOUR } from '../TodayView/dayCalendarConstants';
import type { CalendarQuickAddSlot, PlacedTaskDragPreview } from '../TodayView/dayCalendarTypes';
import { allDayContentSyncKey, formatHourMinute, getTimedDragStart, markRoutineConflicts } from '../TodayView/dayCalendarUtils';
import { calendarEventTypeForTask, getCalendarEventsForDay, getNowAndNext } from '../TodayView/todayCalendarBridge';
import { formatDateHeader } from '../TodayView/todayDateUtils';
import { useCalendarTaskPlacement } from '../TodayView/useCalendarTaskPlacement';
import { DayNotesPanel } from './DayNotesPanel';

const buttonStyle: React.CSSProperties = {
  border: 0,
  borderRadius: radius.button,
  background: colors.surface,
  color: colors.ink,
  fontFamily: 'inherit',
  fontSize: focusSize.label,
  fontWeight: 600,
  padding: focusSize.buttonPadding,
};

function formatMinutes(total: number) {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (!hours) return `${minutes} min`;
  return minutes ? `${hours} hr ${minutes} min` : `${hours} hr`;
}

function formatZoneRange(start: number, end: number) {
  const format = (hour: number) => {
    const minutes = Math.round(hour * 60);
    const date = new Date(Date.UTC(2000, 0, 1, 0, minutes));
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  };
  const from = format(start);
  const to = format(end);
  return `${from.slice(-2) === to.slice(-2) ? from.slice(0, -3) : from} – ${to}`;
}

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

  const { zone, event, next } = getNowAndNext(calendarEvents, hour, placements);
  const current = event ?? zone;
  const taskWindow = zone ?? event;
  const nowTasks = placements.filter(({ placement, completed }) => {
    if (completed || placement.allDay) return false;
    const { startHour, duration } = placement;
    const end = startHour + duration;
    return taskWindow
      ? startHour < taskWindow.startHour + taskWindow.duration && end > taskWindow.startHour
      : startHour <= hour && end > hour;
  }).sort((a, b) => a.placement.startHour - b.placement.startHour);
  const firstEnd = Math.min(...nowTasks.map(({ placement }) => placement.startHour + placement.duration));
  const nowTitle = current?.title ?? (Number.isFinite(firstEnd) ? `Until ${formatHourMinute(firstEnd)}` : 'Nothing scheduled right now');
  const currentChrome = zone ? getZoneChrome(zone) : null;
  const eventAccent = event ? getCalendarEventAccent(event.color, event.quiet) : null;
  const nowLabelColor = currentChrome?.titleColor ?? (event ? colors.slateMeta : colors.ink);
  const nextChrome = next?.kind === 'zone' ? getZoneChrome(next.source) : null;
  const nextVital = next?.kind === 'task' && next.source.vital;
  const nextStripe = nextChrome?.stripeColor ?? (next?.kind === 'event' ? getCalendarEventAccent(next.source.color, next.source.quiet).bar : nextVital ? colors.coral : colors.controlBorder);
  const nextLabelColor = nextChrome?.titleColor ?? (next?.kind === 'event' ? colors.slateMeta : colors.ink2);
  const elapsedPercent = current ? Math.round(((hour - current.startHour) / current.duration) * 100) : 0;
  const nextTaskCount = next ? placements.filter(({ placement, completed }) =>
    !completed && !placement.allDay && placement.startHour < next.startHour + next.duration
    && placement.startHour + placement.duration > next.startHour,
  ).length : 0;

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
      maxWidth: focusSize.maxWidth,
      marginInline: 'auto',
      padding: isMobile ? focusSize.phonePadding : focusSize.gap,
      gap: focusSize.gap,
      display: 'flex',
      flexDirection: isMobile ? 'column' : 'row',
      overflow: isMobile ? 'auto' : 'hidden',
      background: colors.paper,
      boxSizing: 'border-box',
    }}>
      <aside style={{
        flex: isMobile ? '0 0 auto' : '3 1 0',
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: focusSize.cardGap,
        overflow: isMobile ? undefined : 'auto',
      }}>
        <h1 style={{ fontSize: typeSize.display, fontWeight: 700, color: colors.ink, flexShrink: 0 }}>
          {now.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}
        </h1>
        <section aria-labelledby="focus-now-heading" style={{
          background: currentChrome?.currentBackground ?? (eventAccent?.tint ?? colors.surface),
          color: nowLabelColor,
          borderRadius: radius.now,
          padding: isMobile ? focusSize.gap : focusSize.nowPadding,
          display: 'flex', flexDirection: 'column', gap: focusSize.contentGap, flexShrink: 0,
        }}>
          <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: focusSize.rowGap }}>
            <h2 id="focus-now-heading" style={{ fontSize: focusSize.label, fontWeight: 700, letterSpacing: focusSize.labelSpacing, textTransform: 'uppercase' }}>Now</h2>
            {current && <>
              <strong style={{ fontSize: typeSize.section, fontWeight: 600 }}>{Math.max(0, Math.round((current.startHour + current.duration - hour) * 60))} min left</strong>
              <span style={{ marginLeft: 'auto', fontSize: typeSize.section }}>{formatZoneRange(current.startHour, current.startHour + current.duration)}</span>
            </>}
          </div>
          <div style={{ fontSize: typeSize.now, fontWeight: 700, lineHeight: 1.05, letterSpacing: '-0.01em', overflowWrap: 'anywhere', color: currentChrome?.deepColor ?? (eventAccent?.title ?? colors.ink) }}>{nowTitle}</div>
          {event && zone && currentChrome && <div style={{ fontSize: typeSize.body, color: currentChrome.titleColor }}>During {zone.title}</div>}
          {current && (
            <div role="img" aria-label={`${elapsedPercent} percent of this block has passed`} style={{
              height: focusSize.progressHeight, borderRadius: radius.pill, background: colors.translucentSurface, overflow: 'hidden',
            }}>
              <div style={{ width: `${elapsedPercent}%`, height: '100%', background: nowLabelColor, borderRadius: radius.pill }} />
            </div>
          )}
          <div style={{ display: 'grid', gap: focusSize.contentGap }}>
            {current && nowTasks.length === 0 && (
              <div style={{ fontSize: focusSize.emptyText }}>Nothing planned for this block.</div>
            )}
            {nowTasks.map(({ task, placement, routine }) => {
              const sendingBack = sendBack.isPending && sendBack.variables?.id === task.id;
              return (
                <div key={task.id} style={{
                  border: `1px solid ${colors.line}`, background: colors.surface, color: colors.ink,
                  borderRadius: radius.button, padding: focusSize.taskPadding, boxShadow: shadow.card,
                }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: focusSize.buttonGap }}>
                    <strong style={{ flex: 1, overflowWrap: 'anywhere', fontSize: typeSize.body, fontWeight: 600 }}>
                      {routine && <span aria-label="Routine">↻ </span>}{task.title}
                    </strong>
                    <span style={{ fontSize: typeSize.meta, color: colors.ink3, whiteSpace: 'nowrap' }}>
                      {formatHourMinute(placement.startHour)}–{formatHourMinute(placement.startHour + placement.duration)}
                    </span>
                  </div>
                  {task.notes && <div style={{ fontSize: typeSize.meta, color: colors.ink2, marginTop: focusSize.smallGap, overflowWrap: 'anywhere' }}>{task.notes}</div>}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: focusSize.buttonGap, marginTop: focusSize.contentGap }}>
                    <button
                      type="button"
                      style={{ ...buttonStyle, background: colors.ink, color: colors.surface, opacity: sendingBack ? 0.5 : 1 }}
                      disabled={sendingBack}
                      onClick={() => completeFromToday(task.id)}
                    >
                      ✓ Complete
                    </button>
                    <button
                      type="button"
                      style={{ ...buttonStyle, opacity: sendBack.isPending ? 0.5 : 1 }}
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
        {next && (
          <section aria-labelledby="focus-next-heading" style={{
            background: colors.surface, border: `1px solid ${colors.line}`, borderRadius: radius.now,
            padding: isMobile ? focusSize.gap : focusSize.nextPadding, display: 'flex', gap: focusSize.gap, flexShrink: 0,
          }}>
            <div aria-hidden="true" style={{ width: focusSize.nextStripe, flexShrink: 0, borderRadius: radius.pill, background: nextStripe }} />
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: focusSize.smallGap }}>
              <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: focusSize.rowGap, color: nextLabelColor }}>
                <h2 id="focus-next-heading" style={{ fontSize: typeSize.meta, fontWeight: 700, letterSpacing: focusSize.labelSpacing, textTransform: 'uppercase' }}>Next</h2>
                <span style={{ fontSize: typeSize.body, fontWeight: 600 }}>in {formatMinutes(Math.max(0, Math.round((next.startHour - hour) * 60)))}</span>
              </div>
              <div style={{ fontSize: typeSize.next, fontWeight: 700, lineHeight: 1.15, overflowWrap: 'anywhere', color: colors.ink }}>{nextVital && <Star size={calendarSize.star} fill={colors.coral} color={colors.coral} aria-hidden="true" style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: radius.chip }} />}{next.title}</div>
              <div style={{ fontSize: typeSize.body, color: colors.ink2 }}>
                {formatZoneRange(next.startHour, next.startHour + next.duration)} · {next.kind === 'event' ? 'Calendar' : next.kind === 'task' ? 'Task' : nextTaskCount ? `${nextTaskCount} planned` : 'nothing planned'}
              </div>
            </div>
          </section>
        )}
        <div data-today-notes-slot style={{ flexShrink: 0 }}>
          {user && <DayNotesPanel key={user.uid} uid={user.uid} today={today} />}
        </div>
      </aside>

      <section aria-label="Today's calendar" style={{
        display: 'flex', flexDirection: 'column', flex: isMobile ? '0 0 auto' : '2 1 0', minHeight: 0,
        maxWidth: isMobile ? undefined : focusSize.calendarMaxWidth,
        minWidth: isMobile ? 0 : focusSize.calendarMinWidth,
        background: colors.surface, border: `1px solid ${colors.line}`, borderRadius: radius.card,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: focusSize.buttonGap, padding: focusSize.toolbarPadding, borderBottom: `1px solid ${colors.lineSoft}` }}>
          <h2 style={{ flex: 1, fontSize: typeSize.section, fontWeight: 700, color: colors.ink }}>Rest of today</h2>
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
          <div style={{ padding: focusSize.buttonGap, fontSize: typeSize.meta, color: colors.ink3, textAlign: 'right' }}>
            Showing sample calendar events.
          </div>
        )}
        <div ref={scrollRef} style={{ overflow: isMobile ? undefined : 'auto', minHeight: 0 }}>
          <DayCalendar
            whiteCard
            date={formatDateHeader(now, true)}
            dateKey={today}
            events={events}
            allDayLayoutSyncKey={`${today}:${allDayContentSyncKey(events)}`}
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

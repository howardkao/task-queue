import { useState } from 'react';
import { CalendarClock, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Task } from '../../types';
import { useUpdateTask } from '../../hooks/useTasks';
import { defaultPlacementDurationHoursForTaskSize } from '../../lib/taskSizePlacement';
import { readPlannerStorage } from '../../plannerStorage';
import { addDays, toDateKey } from '../TodayView/todayDateUtils';

const DURATION_OPTIONS: Array<{ hours: number; label: string }> = [
  { hours: 0.25, label: '15 min' },
  { hours: 0.5, label: '30 min' },
  { hours: 0.75, label: '45 min' },
  { hours: 1, label: '1 hr' },
  { hours: 1.5, label: '1.5 hr' },
  { hours: 2, label: '2 hr' },
  { hours: 3, label: '3 hr' },
];

function hourToTimeValue(hour: number): string {
  const totalMinutes = Math.round(hour * 60);
  return `${String(Math.floor(totalMinutes / 60)).padStart(2, '0')}:${String(totalMinutes % 60).padStart(2, '0')}`;
}

function timeValueToHour(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return hours + (minutes || 0) / 60;
}

function formatClock(hour: number): string {
  const totalMinutes = Math.round(hour * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  const display = h % 12 === 0 ? 12 : h % 12;
  return `${display}${m === 0 ? '' : `:${String(m).padStart(2, '0')}`}${h >= 12 ? 'pm' : 'am'}`;
}

function formatDay(dateKey: string): string {
  const today = toDateKey(new Date());
  if (dateKey === today) return 'Today';
  if (dateKey === toDateKey(addDays(new Date(), 1))) return 'Tomorrow';
  return new Date(`${dateKey}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function formatDuration(hours: number): string {
  return DURATION_OPTIONS.find((option) => option.hours === hours)?.label ?? `${Math.round(hours * 60)} min`;
}

/** The calendar only draws the hours between the planner's wake and bed settings. */
function plannerDayBounds(): { start: number; end: number } {
  const start = parseInt(readPlannerStorage('me', 'wakeUpHour') ?? '', 10);
  const end = parseInt(readPlannerStorage('me', 'bedTimeHour') ?? '', 10);
  return { start: Number.isFinite(start) ? start : 8, end: Number.isFinite(end) ? end : 22 };
}

/** Next quarter hour from now, kept inside the planner's visible day. */
function defaultStartHour(): number {
  const now = new Date();
  const next = Math.ceil((now.getHours() * 60 + now.getMinutes() + 1) / 15) / 4;
  const { start, end } = plannerDayBounds();
  return Math.min(Math.max(next, start), end - 1);
}

const fieldClass = cn(
  'h-10 px-3 text-[14px] rounded-md bg-card border border-input text-foreground',
  'focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring',
);
const quietButtonClass = 'h-10 px-3 text-[13px] font-medium rounded-md border border-border text-foreground hover:bg-secondary';

/**
 * Put a task on the calendar, move it, or take it off, without dragging.
 * This is the only way to schedule on a phone, where the task list covers the calendar.
 */
export function TaskScheduleSection({ task }: { task: Task }) {
  const updateTask = useUpdateTask();
  const placement = task.placement ?? null;
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(() => placement?.date ?? toDateKey(new Date()));
  const [time, setTime] = useState(() => hourToTimeValue(placement?.startHour ?? defaultStartHour()));
  const [duration, setDuration] = useState(
    () => placement?.duration ?? defaultPlacementDurationHoursForTaskSize(task.size),
  );

  const todayKey = toDateKey(new Date());
  const tomorrowKey = toDateKey(addDays(new Date(), 1));
  const durationOptions = DURATION_OPTIONS.some((option) => option.hours === duration)
    ? DURATION_OPTIONS
    : [...DURATION_OPTIONS, { hours: duration, label: formatDuration(duration) }].sort((a, b) => a.hours - b.hours);

  const save = () => {
    if (!date || !time) return;
    const { start, end } = plannerDayBounds();
    const startHour = Math.min(Math.max(timeValueToHour(time), start), Math.max(start, end - duration));
    updateTask.mutate({ id: task.id, data: { placement: { date, startHour, duration } } });
    setTime(hourToTimeValue(startHour));
    setOpen(false);
  };

  const remove = () => {
    updateTask.mutate({ id: task.id, data: { placement: null } });
    setOpen(false);
  };

  if (!open) {
    return (
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {placement ? (
          <>
            <span className="flex items-center gap-1.5 text-[13px] text-foreground">
              <CalendarClock className="h-4 w-4 text-foreground/60" />
              {formatDay(placement.date)} at {formatClock(placement.startHour)} · {formatDuration(placement.duration)}
            </span>
            <button type="button" className={quietButtonClass} onClick={() => setOpen(true)}>Change</button>
            <button type="button" className={quietButtonClass} onClick={remove}>Take off calendar</button>
          </>
        ) : (
          <button type="button" className={cn(quietButtonClass, 'flex items-center gap-1.5')} onClick={() => setOpen(true)}>
            <CalendarClock className="h-4 w-4" />
            Schedule
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mb-4 rounded-lg border border-border bg-secondary/40 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">On the calendar</span>
        <button
          type="button"
          className="-m-2 flex h-10 w-10 items-center justify-center text-foreground/60 hover:text-foreground"
          onClick={() => setOpen(false)}
          aria-label="Cancel scheduling"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={cn(quietButtonClass, date === todayKey && 'bg-primary text-primary-foreground border-primary hover:bg-primary')}
          onClick={() => setDate(todayKey)}
        >
          Today
        </button>
        <button
          type="button"
          className={cn(quietButtonClass, date === tomorrowKey && 'bg-primary text-primary-foreground border-primary hover:bg-primary')}
          onClick={() => setDate(tomorrowKey)}
        >
          Tomorrow
        </button>
        <input
          type="date"
          aria-label="Day"
          className={fieldClass}
          value={date}
          onChange={(event) => { if (event.target.value) setDate(event.target.value); }}
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          type="time"
          aria-label="Start time"
          step={900}
          className={fieldClass}
          value={time}
          onChange={(event) => setTime(event.target.value)}
        />
        <select
          aria-label="Length"
          className={fieldClass}
          value={duration}
          onChange={(event) => setDuration(Number(event.target.value))}
        >
          {durationOptions.map((option) => (
            <option key={option.hours} value={option.hours}>{option.label}</option>
          ))}
        </select>
        <button
          type="button"
          className="h-10 rounded-md bg-primary px-4 text-[13px] font-semibold text-primary-foreground disabled:opacity-50"
          disabled={!date || !time || updateTask.isPending}
          onClick={save}
        >
          {placement ? 'Save' : 'Put on calendar'}
        </button>
      </div>
    </div>
  );
}

import { colors, radius, typeSize } from '../../theme/tokens';
import { useMemo, useState } from 'react';
import type { DayPlan, DayRetro, DailyPlanningRecord, PlannedActivity } from '@task-queue/shared';
import { useEventsForRange, useCalendarFeeds } from '../../hooks/useCalendar';
import { useDailyPlanningRecord, useSaveDayPlan, useSaveDayRetro } from '../../hooks/useDailyPlanning';
import { useTasks } from '../../hooks/useTasks';
import { useAuth } from '../../hooks/useAuth';
import { addDays, toDateKey } from '../TodayView/todayDateUtils';

function nextDateKey(date: string): string {
  const day = new Date(`${date}T12:00:00`);
  day.setDate(day.getDate() + 1);
  return toDateKey(day);
}

function formatDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric',
  });
}

function minuteToTime(value: number | null): string {
  if (value === null) return '';
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}

function timeToMinute(value: string): number | null {
  if (!value) return null;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

/** Display time in the 12-hour form the rest of the app uses, e.g. "9:45am". */
function formatClock(minute: number): string {
  const hours = Math.floor(minute / 60);
  const display = hours % 12 === 0 ? 12 : hours % 12;
  return `${display}:${String(minute % 60).padStart(2, '0')}${hours >= 12 ? 'pm' : 'am'}`;
}

function activityTime(activity: PlannedActivity): string {
  return activity.startMinute === null ? 'Unplaced' : `${formatClock(activity.startMinute)} · ${activity.durationMinutes} min`;
}

const EVENING_START_HOUR = 17;

const inputClass = 'w-full rounded-[var(--slice-button)] border border-[var(--slice-control)] bg-[var(--slice-surface)] px-3 py-2 text-[length:var(--slice-body)] text-[var(--slice-ink)]';
const buttonClass = 'rounded-[var(--slice-button)] bg-[var(--slice-ink)] px-4 py-2 text-[length:var(--slice-body)] font-medium text-[var(--slice-surface)] disabled:opacity-50';
const quietButtonClass = 'rounded-[var(--slice-button)] border border-[var(--slice-control)] px-3 py-2 text-[length:var(--slice-body)] text-[var(--slice-ink)] hover:bg-[var(--slice-hover)] disabled:opacity-50';

function RetroEditor({ date }: { date: string }) {
  const query = useDailyPlanningRecord(date);
  const save = useSaveDayRetro();
  const [editing, setEditing] = useState<{ value: DayRetro; baseVersion: number } | null>(null);
  const draft = editing?.value ?? query.data?.retro ?? { summary: '', carryForward: '' };
  const dirty = editing !== null;

  const changeDraft = (value: DayRetro) => {
    setEditing({ value, baseVersion: editing?.baseVersion ?? query.data?.version ?? 0 });
  };

  const saveDraft = () => {
    save.mutate({ date, retro: draft, expectedVersion: editing?.baseVersion ?? query.data?.version ?? 0 }, {
      onSuccess: () => setEditing(null),
    });
  };

  const refresh = async () => {
    await query.refetch();
    setEditing(null);
    save.reset();
  };

  return (
    <section className="rounded-[var(--slice-card)] border border-[var(--slice-line)] bg-[var(--slice-surface)] p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[length:var(--slice-meta)] font-semibold text-[var(--slice-ink3)]">Evening retro</p>
          <h2 className="mt-1 text-[length:var(--slice-section)] font-semibold">{formatDate(date)}</h2>
        </div>
        <button className={quietButtonClass} onClick={refresh} type="button">Refresh</button>
      </div>
      <details className="mb-4 text-[length:var(--slice-body)] text-[var(--slice-ink3)]">
        <summary className="cursor-pointer py-1 font-medium">How this works</summary>
        <p className="mt-1">
          For an ordinary evening, ask your connected AI to start an evening review. Returning after time away? Ask it to start a re-entry review: old tasks stay unverified while you describe what is current. Save only the concise summary you approve. All saved versions are visible to your household, so editing later does not redact an earlier version.
        </p>
      </details>
      <label className="mb-4 block text-[length:var(--slice-body)] font-medium">
        What happened and mattered
        <textarea
          className={`${inputClass} mt-1 min-h-28 resize-y`}
          value={draft.summary}
          onChange={(event) => changeDraft({ ...draft, summary: event.target.value })}
          placeholder="A short, confirmed account of the day"
        />
      </label>
      <label className="block text-[length:var(--slice-body)] font-medium">
        Carry forward
        <textarea
          className={`${inputClass} mt-1 min-h-20 resize-y`}
          value={draft.carryForward}
          onChange={(event) => changeDraft({ ...draft, carryForward: event.target.value })}
          placeholder="Anything worth remembering for future planning"
        />
      </label>
      <div className="mt-4 flex items-center gap-3">
        <button className={buttonClass} type="button" disabled={!dirty || save.isPending || query.isLoading} onClick={saveDraft}>Save retro</button>
        {save.isSuccess && !dirty && <span className="text-[length:var(--slice-meta)] text-[var(--slice-ink3)]">Saved</span>}
      </div>
      {save.isError && <p className="mt-2 text-[length:var(--slice-body)] text-[var(--slice-red)]">{save.error.message}</p>}
      {query.isError && <p className="mt-2 text-[length:var(--slice-body)] text-[var(--slice-red)]">{query.error.message}</p>}
      {query.data && query.data.revisions.some((revision) => revision.kind === 'retro') && (
        <details className="mt-6 border-t border-[var(--slice-line)] pt-4 text-[length:var(--slice-body)]">
          <summary className="cursor-pointer font-medium">Retro history</summary>
          <ol className="mt-3 space-y-3">
            {[...query.data.revisions].reverse().filter((revision) => revision.kind === 'retro').map((revision) => (
              <li key={revision.version} className="rounded-[var(--slice-button)] bg-[var(--slice-paper)] p-3">
                <div className="text-[length:var(--slice-meta)] text-[var(--slice-ink3)]">{new Date(revision.changedAt).toLocaleString()} · {revision.source}</div>
                <div className="mt-1">{revision.retro?.summary || 'Empty summary'}</div>
                {revision.retro?.carryForward && <div className="mt-1 text-[length:var(--slice-meta)] text-[var(--slice-ink3)]">Carry forward: {revision.retro.carryForward}</div>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}

function PlanEditor({ date, record }: { date: string; record: DailyPlanningRecord | undefined }) {
  const query = useDailyPlanningRecord(date);
  const save = useSaveDayPlan();
  const [editing, setEditing] = useState<{ value: DayPlan; baseVersion: number } | null>(null);
  const draft = editing?.value ?? query.data?.plan ?? { note: '', activities: [] };
  const dirty = editing !== null;

  const changeDraft = (value: DayPlan) => {
    setEditing({ value, baseVersion: editing?.baseVersion ?? query.data?.version ?? 0 });
  };

  const setActivity = (id: string, update: Partial<PlannedActivity>) => {
    changeDraft({
      ...draft,
      activities: draft.activities.map((activity) => activity.id === id ? { ...activity, ...update } : activity),
    });
  };

  const addActivity = () => {
    changeDraft({
      ...draft,
      activities: [...draft.activities, { id: crypto.randomUUID(), title: '', startMinute: null, durationMinutes: null }],
    });
  };

  const refresh = async () => {
    await query.refetch();
    setEditing(null);
    save.reset();
  };

  return (
    <section className="rounded-[var(--slice-card)] border border-[var(--slice-line)] bg-[var(--slice-surface)] p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[length:var(--slice-meta)] font-semibold text-[var(--slice-ink3)]">{date === toDateKey(new Date()) ? "Today's plan" : 'Next-day plan'}</p>
          <h2 className="mt-1 text-[length:var(--slice-section)] font-semibold">{formatDate(date)}</h2>
        </div>
        <button className={quietButtonClass} onClick={refresh} type="button">Refresh</button>
      </div>
      <p className="mb-4 text-[length:var(--slice-body)] text-[var(--slice-ink3)]">Choose what you want to advance. You control placement; leave an activity unplaced if you are still deciding.</p>
      <label className="block text-[length:var(--slice-body)] font-medium">
        Focus and reasoning
        <textarea
          className={`${inputClass} mt-1 min-h-20 resize-y`}
          value={draft.note}
          onChange={(event) => changeDraft({ ...draft, note: event.target.value })}
          placeholder="Why this is a good use of tomorrow"
        />
      </label>
      <div className="mt-5 flex items-center justify-between gap-3">
        <h3 className="text-[length:var(--slice-body)] font-semibold">Activities</h3>
        <button className={quietButtonClass} type="button" onClick={addActivity} disabled={draft.activities.length >= 30}>Add activity</button>
      </div>
      {draft.activities.length === 0 && <p className="mt-3 text-[length:var(--slice-body)] text-[var(--slice-ink3)]">Nothing selected yet.</p>}
      <div className="mt-3 space-y-3">
        {draft.activities.map((activity) => (
          <div key={activity.id} className="rounded-[var(--slice-button)] border border-[var(--slice-line)] bg-[var(--slice-paper)] p-3">
            <div className="flex items-start gap-2">
              <input
                className={inputClass}
                aria-label="Activity title"
                value={activity.title}
                onChange={(event) => setActivity(activity.id, { title: event.target.value })}
                placeholder="What might you do?"
              />
              <button
                className="rounded-[var(--slice-button)] px-3 py-2 text-[length:var(--slice-body)] text-[var(--slice-ink3)] hover:text-[var(--slice-red)]"
                type="button"
                aria-label={`Remove ${activity.title || 'activity'}`}
                onClick={() => {
                  changeDraft({ ...draft, activities: draft.activities.filter((item) => item.id !== activity.id) });
                }}
              >Remove</button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <label className="text-[length:var(--slice-meta)] text-[var(--slice-ink3)]">Start time
                <input className={`${inputClass} mt-1`} type="time" value={minuteToTime(activity.startMinute)} onChange={(event) => setActivity(activity.id, { startMinute: timeToMinute(event.target.value) })} />
              </label>
              <label className="text-[length:var(--slice-meta)] text-[var(--slice-ink3)]">Minutes
                <input className={`${inputClass} mt-1`} type="number" min="5" max="720" step="5" value={activity.durationMinutes ?? ''} onChange={(event) => setActivity(activity.id, { durationMinutes: event.target.value ? Number(event.target.value) : null })} />
              </label>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button
          className={buttonClass}
          type="button"
          disabled={!dirty || save.isPending || query.isLoading}
          onClick={() => save.mutate({ date, plan: draft, expectedVersion: editing?.baseVersion ?? query.data?.version ?? 0 }, {
            onSuccess: () => setEditing(null),
          })}
        >Save plan</button>
        {save.isSuccess && !dirty && <span className="text-[length:var(--slice-meta)] text-[var(--slice-ink3)]">Saved</span>}
      </div>
      {save.isError && <p className="mt-2 text-[length:var(--slice-body)] text-[var(--slice-red)]">{save.error.message}</p>}
      {query.isError && <p className="mt-2 text-[length:var(--slice-body)] text-[var(--slice-red)]">{query.error.message}</p>}
      {record && record.revisions.some((revision) => revision.kind === 'plan') && (
        <details className="mt-6 border-t border-[var(--slice-line)] pt-4 text-[length:var(--slice-body)]">
          <summary className="cursor-pointer font-medium">Plan history ({record.revisions.filter((revision) => revision.kind === 'plan').length})</summary>
          <ol className="mt-3 space-y-3">
            {[...record.revisions].reverse().filter((revision) => revision.kind === 'plan').map((revision) => (
              <li key={revision.version} className="rounded-[var(--slice-button)] bg-[var(--slice-paper)] p-3">
                <div className="text-[length:var(--slice-meta)] text-[var(--slice-ink3)]">{new Date(revision.changedAt).toLocaleString()} · {revision.source}</div>
                {revision.plan && <div className="mt-1">{revision.plan.note || 'Plan updated'}{revision.plan.activities.length > 0 && <div className="mt-1 text-[length:var(--slice-meta)]">{revision.plan.activities.map((item) => `${item.title} (${activityTime(item)})`).join(' · ')}</div>}</div>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}

function CalendarContext({ date, planned }: { date: string; planned: PlannedActivity[] }) {
  const calendar = useEventsForRange(date, 1);
  const { data: feeds = [] } = useCalendarFeeds();
  const { data: tasks = [] } = useTasks({ status: 'active' });
  const { user } = useAuth();
  const events = useMemo(() => {
    const visibleIds = new Set(feeds.filter((feed) =>
      !feed.hiddenByUser && ((feed.isOwner && feed.enabled) || (!feed.isOwner && feed.sharedWithFamily)),
    ).map((feed) => feed.id));
    const start = new Date(`${date}T00:00:00`);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return (calendar.data?.events ?? [])
      .filter((event) => (!event.feedId || visibleIds.has(event.feedId)) && new Date(event.end) > start && new Date(event.start) < end)
      .sort((a, b) => a.start.localeCompare(b.start));
  }, [calendar.data, date, feeds]);
  const placed = tasks.filter((task) => task.placement?.date === date && (
    task.responsibleUids.includes(user?.uid ?? '') || task.creatorUid === user?.uid
  ));
  const placedTitles = new Set(placed.map((task) => task.title.trim().toLowerCase()));
  const timeline = [
    ...events.map((event, index) => ({
      id: event.mirrorDocId ?? `event-${index}`,
      title: event.title,
      time: event.allDay ? 'All day' : `${new Date(event.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}–${new Date(event.end).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`,
      sort: event.allDay ? -1 : new Date(event.start).getHours() * 60 + new Date(event.start).getMinutes(),
      source: event.calendarName || 'Calendar',
    })),
    ...placed.map((task) => ({
      id: `task-${task.id}`,
      title: task.title,
      time: `${formatClock(Math.round((task.placement?.startHour ?? 0) * 60))} · ${Math.round((task.placement?.duration ?? 0) * 60)} min`,
      sort: Math.round((task.placement?.startHour ?? 0) * 60),
      source: 'Task on your calendar',
    })),
    // A planned activity that already exists as a placed task is listed once, as the task.
    ...planned.filter((activity) => !placedTitles.has(activity.title.trim().toLowerCase())).map((activity) => ({
      id: `plan-${activity.id}`,
      title: activity.title,
      time: activityTime(activity),
      sort: activity.startMinute ?? 1441,
      source: 'In the plan, not on the calendar yet',
    })),
  ].sort((a, b) => a.sort - b.sort);

  return (
    <section className="rounded-[var(--slice-card)] border border-[var(--slice-line)] bg-[var(--slice-surface)] p-5 shadow-sm">
      <h2 className="text-[length:var(--slice-body)] font-semibold">The day in context</h2>
      <p className="mt-1 text-[length:var(--slice-meta)] text-[var(--slice-ink3)]">Calendar events are read-only. Some busy events may be optional or compatible with another activity.</p>
      {timeline.length === 0 && <p className="mt-4 text-[length:var(--slice-body)] text-[var(--slice-ink3)]">No events or planned activities shown for this day.</p>}
      <ul className="mt-3 space-y-2">
        {timeline.map((item) => (
          <li key={item.id} className="rounded-[var(--slice-button)] bg-[var(--slice-paper)] px-3 py-2 text-[length:var(--slice-body)]">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium">{item.title}</span>
              <span className="text-[length:var(--slice-meta)] text-[var(--slice-ink3)]">{item.time}</span>
            </div>
            <div className="mt-0.5 text-[length:var(--slice-meta)] text-[var(--slice-ink3)]">{item.source}</div>
          </li>
        ))}
      </ul>
      {calendar.data?.syncWarnings?.length ? <p className="mt-3 text-[length:var(--slice-meta)] text-[var(--slice-red)]">Calendar sync warning: {calendar.data.syncWarnings.join('; ')}</p> : null}
    </section>
  );
}

export function PlanningView({ onOpenPlanner }: { onOpenPlanner: () => void }) {
  // Before the evening, the plan that matters is today's (made last night) and
  // the latest review is yesterday's. From 5pm on, review today and plan tomorrow.
  const [retroDate, setRetroDate] = useState(() => {
    const now = new Date();
    return toDateKey(now.getHours() < EVENING_START_HOUR ? addDays(now, -1) : now);
  });
  const [planDate, setPlanDate] = useState(() => nextDateKey(retroDate));
  const planQuery = useDailyPlanningRecord(planDate);
  const planFirst = planDate === toDateKey(new Date());

  return (
    <div className="h-full overflow-y-auto" style={themeStyle}>
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[length:var(--slice-meta)] font-semibold text-[var(--slice-ink)]">Planning pilot</p>
            <h1 className="mt-1 text-[length:var(--slice-display)] font-bold">{planFirst ? 'Today’s plan & last review' : 'Evening review & tomorrow'}</h1>
            <p className="mt-1 text-[length:var(--slice-body)] text-[var(--slice-ink3)]">The conversation happens in your connected AI. This is its durable, editable planning record.</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-[length:var(--slice-meta)] text-[var(--slice-ink3)]">Review day
              <input className={`${inputClass} mt-1`} type="date" value={retroDate} onChange={(event) => { if (event.target.value) setRetroDate(event.target.value); }} />
            </label>
            <label className="text-[length:var(--slice-meta)] text-[var(--slice-ink3)]">Plan day
              <input className={`${inputClass} mt-1`} type="date" value={planDate} onChange={(event) => { if (event.target.value) setPlanDate(event.target.value); }} />
            </label>
            <button className={quietButtonClass} type="button" onClick={onOpenPlanner}>Open current planner</button>
          </div>
        </div>
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_1fr]">
          <RetroEditor key={retroDate} date={retroDate} />
          <div className={`space-y-5 ${planFirst ? 'order-first' : ''}`}>
            <CalendarContext date={planDate} planned={planQuery.data?.plan?.activities ?? []} />
            <PlanEditor key={planDate} date={planDate} record={planQuery.data} />
          </div>
        </div>
      </div>
    </div>
  );
}

const themeStyle = {
  background: colors.paper,
  color: colors.ink,
  '--slice-paper': colors.paper,
  '--slice-surface': colors.surface,
  '--slice-ink': colors.ink,
  '--slice-ink3': colors.ink3,
  '--slice-line': colors.line,
  '--slice-control': colors.controlBorder,
  '--slice-red': colors.red,
  '--slice-hover': colors.quietHover,
  '--slice-display': `${typeSize.display}px`,
  '--slice-section': `${typeSize.section}px`,
  '--slice-body': `${typeSize.body}px`,
  '--slice-meta': `${typeSize.meta}px`,
  '--slice-card': `${radius.card}px`,
  '--slice-button': `${radius.button}px`,
} as React.CSSProperties;

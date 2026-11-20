import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listTasks } from '../../api/tasks';
import { useReactivateTask } from '../../hooks/useTasks';
import { useAuth } from '../../hooks/useAuth';
import { firestoreTimeToMs } from '@/lib/firestoreTime';
import { isTaskVisibleInFamily, isTaskVisibleInMe } from '../../taskPolicy';
import { useInvestments } from '../../hooks/useInvestments';

const MAX_SHOWN = 60;

function dayLabel(ms: number): string {
  const day = new Date(ms);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (day.toDateString() === today.toDateString()) return 'Today';
  if (day.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return day.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}

/** Recently completed tasks, newest first, with a way to reopen one completed by mistake. */
export function CompletedView() {
  const { user } = useAuth();
  const { data: investments = [] } = useInvestments('active');
  const { data: tasks = [], isLoading } = useQuery({
    queryKey: ['tasks', 'completed'],
    queryFn: () => listTasks({ status: 'completed' }),
    enabled: !!user,
  });
  const reopen = useReactivateTask();

  const groups = useMemo(() => {
    const uid = user?.uid ?? '';
    const investmentById = new Map(investments.map((investment) => [investment.id, investment]));
    const recent = tasks
      .filter((task) => {
        const investment = task.investmentId ? investmentById.get(task.investmentId) : undefined;
        return isTaskVisibleInMe(task, investment, uid) || isTaskVisibleInFamily(task, investment);
      })
      .map((task) => ({ task, at: firestoreTimeToMs(task.completedAt) }))
      .filter((entry) => entry.at > 0)
      .sort((a, b) => b.at - a.at)
      .slice(0, MAX_SHOWN);
    const byDay: Array<{ label: string; entries: typeof recent }> = [];
    for (const entry of recent) {
      const label = dayLabel(entry.at);
      const last = byDay[byDay.length - 1];
      if (last?.label === label) last.entries.push(entry);
      else byDay.push({ label, entries: [entry] });
    }
    return byDay;
  }, [tasks, investments, user?.uid]);

  return (
    <div className="h-full overflow-y-auto bg-background">
      <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
        <h1 className="text-xl font-semibold">Completed</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          The most recent {MAX_SHOWN} tasks you finished. Reopen one to put it back on your list.
        </p>
        {isLoading && <p className="mt-8 text-center text-sm text-muted-foreground">Loading...</p>}
        {!isLoading && groups.length === 0 && (
          <p className="mt-8 text-center text-sm italic text-muted-foreground">Nothing completed yet.</p>
        )}
        {groups.map((group) => (
          <section key={group.label} className="mt-6">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group.label}</h2>
            <ul className="mt-2 space-y-2">
              {group.entries.map(({ task, at }) => (
                <li key={task.id} className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium break-words">{task.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                      {task.recurrence ? ' · repeats' : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="min-h-10 shrink-0 rounded-md border border-border px-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
                    disabled={reopen.isPending}
                    onClick={() => reopen.mutate({ id: task.id })}
                  >
                    Reopen
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

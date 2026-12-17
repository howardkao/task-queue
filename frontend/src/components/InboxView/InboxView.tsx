import { useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { colors, radius, typeSize, listSize, calendarSize } from '../../theme/tokens';
import { useQueryClient } from '@tanstack/react-query';
import { isTriaged } from '@task-queue/shared';
import { applyInboxDecision, type InboxDecision } from '../../api/tasks';
import { useCreateTask } from '../../hooks/useTasks';
import { useInvestments } from '../../hooks/useInvestments';
import { firestoreTimeToMs } from '../../lib/firestoreTime';
import type { Investment, Task } from '../../types';
import { formatDateHeader } from '../TodayView/todayDateUtils';

const actions = [
  { action: 'icebox', label: 'Icebox' },
  { action: 'next', label: 'Next week' },
  { action: 'delete', label: 'Delete' },
] as const;

const resultLabels = {
  triage: 'into your lists',
  next: 'left for next week',
  icebox: 'to the icebox',
  delete: 'deleted',
  failed: 'failed',
};

type Draft = {
  vital?: boolean;
  investmentId?: string;
  action?: (typeof actions)[number]['action'] | null;
  error?: string;
};

interface InboxViewProps {
  uid: string;
  tasks: Task[];
  meTasks: Task[];
  investments: Investment[];
  loading: boolean;
  loadError: boolean;
}

const normalizeTitle = (title: string) => title.trim().toLowerCase();
const controlClass = 'h-9 border disabled:opacity-45';
const controlStyle = { background: colors.surface, color: colors.ink, borderColor: colors.controlBorder, borderRadius: radius.button, fontSize: listSize.controlText };
const hoverVars = { '--slice-red': colors.red } as React.CSSProperties;
const buttonClass = `${controlClass} px-2.5`;

export function InboxView({ uid, tasks, meTasks, investments, loading, loadError }: InboxViewProps) {
  const [capture, setCapture] = useState('');
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ text: string; failed: boolean }>();
  const submittingRef = useRef(false);
  const createTask = useCreateTask();
  const queryClient = useQueryClient();
  const { data: allInvestments = investments } = useInvestments();

  const rows = useMemo(() => (
    tasks.map(task => ({ task, capturedAt: firestoreTimeToMs(task.createdAt) }))
      .sort((a, b) => a.capturedAt - b.capturedAt)
  ), [tasks]);

  const duplicates = useMemo(() => {
    const names = new Map(allInvestments.map(investment => [investment.id, investment.name]));
    const byTitle = new Map<string, string>();
    for (const task of meTasks) {
      if (!isTriaged(task)) continue;
      const title = normalizeTitle(task.title);
      const investment = task.investmentId ? names.get(task.investmentId) : undefined;
      if (!byTitle.has(title) || investment) byTitle.set(title, investment ?? 'your lists');
    }
    return byTitle;
  }, [allInvestments, meTasks]);

  const decisions = rows.flatMap(({ task }) => {
    const draft = drafts[task.id];
    if (!draft) return [];
    let decision: InboxDecision;
    if (draft.action) {
      decision = { action: draft.action };
    } else if (draft.vital !== undefined) {
      decision = { action: 'triage', vital: draft.vital, investmentId: draft.investmentId };
    } else {
      return [];
    }
    return [{ task, decision }];
  });

  function setDraft(id: string, patch: Partial<Draft>) {
    setDrafts(current => ({ ...current, [id]: { ...current[id], ...patch, error: undefined } }));
    setResult(undefined);
  }

  async function submit() {
    if (submittingRef.current || decisions.length === 0) return;
    submittingRef.current = true;
    setSubmitting(true);
    setResult(undefined);

    const outcomes = await Promise.allSettled(decisions.map(({ task, decision }) => applyInboxDecision(task, decision)));
    const counts = { triage: 0, next: 0, icebox: 0, delete: 0, failed: 0 };
    const errors = new Map<string, string>();
    outcomes.forEach((outcome, index) => {
      const { task, decision } = decisions[index]!;
      if (outcome.status === 'fulfilled') {
        counts[decision.action]++;
      } else {
        counts.failed++;
        errors.set(task.id, outcome.reason instanceof Error ? outcome.reason.message : 'Please try again.');
      }
    });
    setDrafts(current => {
      const next = { ...current };
      for (const { task } of decisions) {
        const error = errors.get(task.id);
        if (error !== undefined) next[task.id] = { ...next[task.id], error };
        else delete next[task.id];
      }
      return next;
    });
    const parts = (Object.keys(counts) as Array<keyof typeof counts>)
      .filter(key => counts[key] > 0)
      .map(key => `${counts[key]} ${resultLabels[key]}`);
    setResult({ text: `Done: ${parts.join(', ')}.`, failed: counts.failed > 0 });
    if (counts.failed < decisions.length) await queryClient.invalidateQueries({ queryKey: ['tasks'] });
    submittingRef.current = false;
    setSubmitting(false);
  }

  const undecided = rows.length - decisions.length;

  return (
    <div className="h-full overflow-auto" style={{ ...hoverVars, background: colors.paper, color: colors.ink }}>
      <div className="mx-auto flex w-full max-w-[980px] flex-col gap-2.5 px-3 pt-[18px] pb-10 sm:px-5">
        <div className="flex items-baseline gap-2.5">
          <h1 style={{ fontSize: typeSize.display, fontWeight: 700 }}>Inbox</h1>
          <span style={{ fontSize: typeSize.body, color: colors.ink3 }}>{rows.length} to decide</span>
        </div>
        <form onSubmit={event => {
          event.preventDefault();
          const title = capture.trim();
          if (!title || createTask.isPending) return;
          createTask.mutate({ title }, {
            onSuccess: () => setCapture(current => current.trim() === title ? '' : current),
          });
        }}>
          <input
            type="text"
            aria-label="Add a task"
            enterKeyHint="done"
            placeholder="+ Add a task..."
            value={capture}
            onChange={event => setCapture(event.target.value)}
            className="w-full border px-3 py-2"
            style={{ ...controlStyle, borderRadius: listSize.captureRadius, fontSize: listSize.inboxTitle }}
          />
        </form>
        {result && (
          <div role="status" className="border px-3 py-2"
            style={{ ...controlStyle, borderColor: colors.line, color: result.failed ? colors.red : colors.ink }}>
            {result.text}
          </div>
        )}
        {loadError ? (
          <p role="alert" className="py-4" style={{ fontSize: typeSize.body, color: colors.red }}>Couldn’t load the Inbox.</p>
        ) : rows.length === 0 && (
          <p className="py-4" style={{ fontSize: typeSize.body, color: colors.ink3 }}>{loading ? 'Loading Inbox…' : 'Inbox is empty.'}</p>
        )}
        <div className="grid gap-2.5">
          {rows.map(({ task, capturedAt }) => {
            const draft = drafts[task.id];
            const duplicate = duplicates.get(normalizeTitle(task.title));
            return (
              <div key={task.id} role="group" aria-label={task.title} style={{
                background: colors.surface,
                border: `1px solid ${draft?.action === 'delete' ? colors.red : colors.line}`,
                borderRadius: radius.card,
                padding: listSize.inboxCardPadding, gap: listSize.inboxGap,
              }} className="relative flex flex-wrap items-center">
                <div className="min-w-0 basis-full wrap-break-word" style={{ paddingRight: listSize.trashReserve }}>
                  <div style={{ fontSize: listSize.inboxTitle, fontWeight: 600 }}>{task.title}</div>
                  <div style={{ fontSize: typeSize.calendarTitle, color: colors.ink3 }}>
                    Captured {capturedAt ? formatDateHeader(new Date(capturedAt), false) : 'on an unknown day'}
                    {duplicate && <span style={{ color: colors.red }}> · Already in {duplicate}</span>}
                    {task.inboxDeferCount > 0 && <> · left for next week {task.inboxDeferCount}× before</>}
                  </div>
                </div>
                <div className="flex gap-1">
                  {[true, false].map(vital => {
                    const selected = !draft?.action && draft?.vital === vital;
                    return (
                      <button
                        key={String(vital)}
                        type="button"
                        aria-pressed={selected}
                        disabled={submitting}
                        onClick={() => setDraft(task.id, { vital, action: null })}
                        className={buttonClass}
                        style={{ ...controlStyle, fontWeight: 700, ...(selected ? {
                          background: vital ? colors.coralSolid : colors.ink,
                          borderColor: vital ? colors.coralSolid : colors.ink,
                          color: colors.surface,
                        } : {}) }}
                      >
                        {vital ? <>{selected && <span aria-hidden="true">★ </span>}Vital</> : 'Other'}
                      </button>
                    );
                  })}
                </div>
                <select
                  aria-label="Investment"
                  value={draft?.investmentId ?? ''}
                  disabled={submitting}
                  onChange={event => setDraft(task.id, { investmentId: event.target.value, action: null })}
                  className={`${controlClass} max-w-full px-1 sm:max-w-44`}
                  style={controlStyle}
                >
                  <option value="">+ Investment</option>
                  {investments.map(investment => (
                    <option key={investment.id} value={investment.id}>{investment.name}</option>
                  ))}
                </select>
                <div className="flex gap-1">
                  {actions.map(({ action, label }) => {
                    const selected = draft?.action === action;
                    const deleteDenied = action === 'delete' && task.ownerUid !== uid;
                    return (
                      <button
                        key={action}
                        type="button"
                        aria-pressed={selected}
                        title={deleteDenied ? 'Only the task owner can delete it' : undefined}
                        disabled={submitting || deleteDenied}
                        onClick={() => setDraft(task.id, { action: selected ? null : action })}
                        aria-label={action === 'delete' ? 'Delete task' : undefined}
                        className={action === 'delete'
                          ? 'absolute inline-flex items-center justify-center disabled:opacity-45 hover:text-[var(--slice-red)]!'
                          : buttonClass}
                        style={action === 'delete' ? {
                          right: listSize.inboxInsetX, top: listSize.inboxInsetY,
                          width: calendarSize.toolbarWidth, height: calendarSize.toolbarHeight,
                          borderRadius: radius.button, color: selected ? colors.red : colors.ink3,
                          background: selected ? colors.quietHover : 'transparent',
                        } : { ...controlStyle, fontWeight: 700, ...(selected ? {
                          background: colors.ink, color: colors.surface, borderColor: colors.ink,
                        } : {}) }}
                      >
                        {action === 'delete' ? <Trash2 size={calendarSize.toolbarIcon} aria-hidden="true" /> : label}
                      </button>
                    );
                  })}
                </div>
                {draft?.error && <p role="alert" className="basis-full" style={{ fontSize: typeSize.meta, color: colors.red }}>{draft.error}</p>}
              </div>
            );
          })}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={submit}
            disabled={submitting || decisions.length === 0}
            className="px-4 py-2"
            style={{ borderRadius: radius.button, fontSize: typeSize.body, fontWeight: 700,
              background: submitting || decisions.length === 0 ? colors.segmentedTrack : colors.ink,
              color: submitting || decisions.length === 0 ? colors.ink2 : colors.surface,
            }}
          >
            {submitting ? 'Submitting…' : `Submit ${decisions.length} ${decisions.length === 1 ? 'decision' : 'decisions'}`}
          </button>
          {undecided > 0 && <span style={{ fontSize: typeSize.meta, color: colors.ink3 }}>{undecided} undecided stay in the Inbox.</span>}
        </div>
      </div>
    </div>
  );
}

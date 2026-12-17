import { useState, useEffect, useEffectEvent, useLayoutEffect, useRef, useCallback, type RefObject } from 'react';
import { colors, radius, editorTheme } from '../../theme/tokens';
import type { CSSProperties } from 'react';
import { X, Trash2, Check, Snowflake, Calendar, Clock, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Task, RecurrenceRule, Classification, Priority } from '../../types';
import { useUpdateTask, useDeleteTask } from '../../hooks/useTasks';
import { useInvestments } from '../../hooks/useInvestments';
import { useInitiatives } from '../../hooks/useInitiatives';
import { TaskRecurrenceSection } from './TaskRecurrenceSection';
import { TaskScheduleSection } from './TaskScheduleSection';
import {
  buildEditableState,
  dayOfWeekFromDate,
  normalizeRecurrence,
  parseDeadline,
  recurrenceEquals,
  recurrenceToMode,
  inputsToUsualTime,
  usualStartToInput,
  usualTimeEquals,
  type EditableTaskState,
  type RecurrenceMode,
} from './taskEditPanelModel';
import { getTaskCreatorUid, isFamilyInvestment } from '../../taskPolicy';
import { TASK_TITLE_FIELD_RIGHT_INSET_PX } from './taskTitleFieldConstants';
import type { InlineEditableTitleHandle } from './InlineEditableTitle';

interface TaskEditPanelProps {
  task: Task;
  onClose: () => void;
  onComplete?: (id: string) => void;
  onIcebox?: (id: string) => void;
  titleEditorRef?: RefObject<InlineEditableTitleHandle | null>;
  /** When true, removes top border so the panel flows seamlessly from a hidden collapsed row. */
  seamless?: boolean;
}

export function TaskEditPanel({ task, onClose, onComplete, onIcebox, titleEditorRef, seamless }: TaskEditPanelProps) {
  const { mutateAsync: updateTask } = useUpdateTask();
  const deleteTask = useDeleteTask();
  const { data: investments = [] } = useInvestments('active');
  const normalizedRecurrence = normalizeRecurrence(task.recurrence);
  const creatorUid = getTaskCreatorUid(task);

  const initialDeadline = parseDeadline(task.deadline);
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [classification, setClassification] = useState<Classification>(task.classification);
  const [priority, setPriority] = useState<Priority>(task.priority || 'low');
  const [projectId, setProjectId] = useState(task.projectId || '');
  const [deadlineDate, setDeadlineDate] = useState(initialDeadline.date);
  const [deadlineTime, setDeadlineTime] = useState(initialDeadline.time);
  const [showTime, setShowTime] = useState(!!initialDeadline.time);

  const [showNotes, setShowNotes] = useState(!!task.notes);
  const [showDeadline, setShowDeadline] = useState(!!task.deadline);
  const [showRecurrence, setShowRecurrence] = useState(!!normalizedRecurrence);
  const [usualStart, setUsualStart] = useState(usualStartToInput(task.usualTime));
  const [usualDurationMin, setUsualDurationMin] = useState(
    task.usualTime ? Math.round(task.usualTime.duration * 60) : 60,
  );
  const [responsibleUids, setResponsibleUids] = useState(task.responsibleUids);
  const [excludeFromFamily, setExcludeFromFamily] = useState(task.excludeFromFamily);
  const [familyPinned, setFamilyPinned] = useState(task.familyPinned);

  // v2 fields
  const [vital, setVital] = useState(task.vital);
  const [investmentId, setInvestmentId] = useState<string | null>(task.investmentId);
  const [initiativeId, setInitiativeId] = useState<string | null>(task.initiativeId);
  const { data: initiatives = [] } = useInitiatives(investmentId ?? undefined);
  const selectedInvestment = investments.find((investment) => investment.id === investmentId) ?? null;

  const [recMode, setRecMode] = useState<RecurrenceMode>(recurrenceToMode(normalizedRecurrence));
  const [weeklyDays, setWeeklyDays] = useState<string[]>(
    normalizedRecurrence?.freq === 'weekly' && normalizedRecurrence.days ? normalizedRecurrence.days : [],
  );
  const [periodicallyValue, setPeriodicallyValue] = useState(
    normalizedRecurrence?.freq === 'periodically' ? normalizedRecurrence.interval || 1 : 7,
  );
  const [periodicallyUnit, setPeriodicallyUnit] = useState<'hours' | 'days' | 'weeks'>(
    normalizedRecurrence?.freq === 'periodically' ? normalizedRecurrence.periodUnit || 'days' : 'days',
  );
  const [customUnit, setCustomUnit] = useState<'weekly' | 'monthly'>(
    normalizedRecurrence?.freq === 'custom' ? normalizedRecurrence.customUnit || 'weekly' : 'weekly',
  );
  const [customInterval, setCustomInterval] = useState(
    normalizedRecurrence?.freq === 'custom' ? normalizedRecurrence.interval || 1 : 2,
  );
  const [customDays, setCustomDays] = useState<string[]>(
    normalizedRecurrence?.freq === 'custom' && normalizedRecurrence.days ? normalizedRecurrence.days : [],
  );
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const autosaveTimeoutRef = useRef<number | null>(null);
  const savedStateRef = useRef<EditableTaskState>(buildEditableState(task));
  const pendingSaveRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const pendingScheduleRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const savingDraftRef = useRef(false);
  const completingRef = useRef(false);
  const [completing, setCompleting] = useState(false);

  const titleRef = useRef<HTMLTextAreaElement>(null);
  const titleRowRef = useRef<HTMLDivElement>(null);
  const titleMeasureRef = useRef<HTMLSpanElement>(null);

  const syncTitleFieldLayout = useCallback(() => {
    const el = titleRef.current;
    const wrap = titleRowRef.current;
    const mirror = titleMeasureRef.current;
    if (!el || !wrap || !mirror) return;
    const cs = getComputedStyle(wrap);
    const pl = parseFloat(cs.paddingLeft) || 0;
    const pr = parseFloat(cs.paddingRight) || 0;
    const maxW = wrap.clientWidth - pl - pr;
    const needed = Math.ceil(mirror.getBoundingClientRect().width);
    const w = Math.min(Math.max(needed, 1), maxW);
    el.style.width = `${w}px`;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  useLayoutEffect(() => {
    if (seamless) return;
    syncTitleFieldLayout();
  }, [title, seamless, syncTitleFieldLayout]);

  useEffect(() => {
    if (seamless) return;
    const wrap = titleRowRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => syncTitleFieldLayout());
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [seamless, syncTitleFieldLayout]);

  const buildRecurrence = useCallback((): RecurrenceRule | null => {
    if (!showRecurrence) return null;
    switch (recMode) {
      case 'daily':
        return { freq: 'daily' };
      case 'weekly':
        return weeklyDays.length > 0 ? { freq: 'weekly', days: weeklyDays } : { freq: 'weekly' };
      case 'monthly':
        return { freq: 'monthly' };
      case 'yearly':
        return { freq: 'yearly' };
      case 'periodically':
        return { freq: 'periodically', interval: periodicallyValue, periodUnit: periodicallyUnit };
      case 'custom': {
        const base: RecurrenceRule = { freq: 'custom', customUnit, interval: customInterval };
        if (customUnit === 'weekly' && customDays.length > 0) base.days = customDays;
        return base;
      }
      default:
        return null;
    }
  }, [
    showRecurrence,
    recMode,
    weeklyDays,
    periodicallyValue,
    periodicallyUnit,
    customUnit,
    customInterval,
    customDays,
  ]);

  const buildCurrentState = useCallback((): EditableTaskState => {
    const deadlineStr =
      showDeadline && deadlineDate ? (deadlineTime ? `${deadlineDate}T${deadlineTime}` : deadlineDate) : null;
    return {
      title,
      notes,
      classification,
      priority,
      projectId: projectId || null,
      deadline: deadlineStr,
      recurrence: buildRecurrence(),
      usualTime: showRecurrence && recMode !== '' && recMode !== 'periodically'
        ? inputsToUsualTime(usualStart, usualDurationMin)
        : null,
      responsibleUids,
      excludeFromFamily,
      familyPinned,
      vital,
      investmentId,
      initiativeId,
    };
  }, [
    title,
    notes,
    classification,
    priority,
    projectId,
    showDeadline,
    deadlineDate,
    deadlineTime,
    buildRecurrence,
    showRecurrence,
    recMode,
    usualStart,
    usualDurationMin,
    responsibleUids,
    excludeFromFamily,
    familyPinned,
    vital,
    investmentId,
    initiativeId,
  ]);

  const buildUpdateData = useCallback((current: EditableTaskState): Partial<Task> => {
    const data: Partial<Task> = {};
    const saved = savedStateRef.current;
    if (!seamless && current.title !== saved.title) data.title = current.title;
    if (current.notes !== saved.notes) data.notes = current.notes;
    if (current.classification !== saved.classification) data.classification = current.classification;
    if (current.priority !== saved.priority) data.priority = current.priority;
    if (current.projectId !== saved.projectId) data.projectId = current.projectId;
    if (current.deadline !== saved.deadline) data.deadline = current.deadline;
    if (!recurrenceEquals(current.recurrence, saved.recurrence)) data.recurrence = current.recurrence;
    if (!usualTimeEquals(current.usualTime, saved.usualTime)) data.usualTime = current.usualTime;
    if (JSON.stringify(current.responsibleUids) !== JSON.stringify(saved.responsibleUids)) data.responsibleUids = current.responsibleUids;
    if (current.excludeFromFamily !== saved.excludeFromFamily) data.excludeFromFamily = current.excludeFromFamily;
    if (current.familyPinned !== saved.familyPinned) data.familyPinned = current.familyPinned;
    // v2 fields
    if (current.vital !== saved.vital) data.vital = current.vital;
    if (current.investmentId !== saved.investmentId) data.investmentId = current.investmentId;
    if (current.initiativeId !== saved.initiativeId) data.initiativeId = current.initiativeId;
    return data;
  }, [seamless]);

  const persistDraft = useCallback(
    (current: EditableTaskState) => {
      const save = pendingSaveRef.current.then(async () => {
        const data = buildUpdateData(current);
        if (Object.keys(data).length === 0) return true;
        savingDraftRef.current = true;
        setSaveState('saving');
        try {
          await updateTask({ id: task.id, data });
          savedStateRef.current = current;
          setSaveState('saved');
          return true;
        } catch {
          setSaveState('error');
          return false;
        } finally {
          savingDraftRef.current = false;
        }
      });
      pendingSaveRef.current = save;
      return save;
    },
    [buildUpdateData, task.id, updateTask],
  );

  const flushAutosave = useCallback(() => {
    if (autosaveTimeoutRef.current !== null) {
      window.clearTimeout(autosaveTimeoutRef.current);
      autosaveTimeoutRef.current = null;
    }
    return persistDraft(buildCurrentState());
  }, [buildCurrentState, persistDraft]);

  const syncSavedTask = useEffectEvent(() => {
    if (completingRef.current || savingDraftRef.current || autosaveTimeoutRef.current !== null) return;
    const initialDeadline = parseDeadline(task.deadline);
    const normalizedRecurrence = normalizeRecurrence(task.recurrence);
    savedStateRef.current = buildEditableState(task);
    setSaveState('idle');
    setTitle(task.title);
    setNotes(task.notes);
    setClassification(task.classification);
    setPriority(task.priority || 'low');
    setProjectId(task.projectId || '');
    setDeadlineDate(initialDeadline.date);
    setDeadlineTime(initialDeadline.time);
    setShowTime(!!initialDeadline.time);
    setShowNotes(!!task.notes);
    setShowDeadline(!!task.deadline);
    setShowRecurrence(!!normalizedRecurrence);
    setUsualStart(usualStartToInput(task.usualTime));
    setUsualDurationMin(task.usualTime ? Math.round(task.usualTime.duration * 60) : 60);
    setResponsibleUids(task.responsibleUids);
    setExcludeFromFamily(task.excludeFromFamily);
    setFamilyPinned(task.familyPinned);
    setVital(task.vital);
    setInvestmentId(task.investmentId);
    setInitiativeId(task.initiativeId);
    setRecMode(recurrenceToMode(normalizedRecurrence));
    setWeeklyDays(
      normalizedRecurrence?.freq === 'weekly' && normalizedRecurrence.days ? normalizedRecurrence.days : [],
    );
    setPeriodicallyValue(
      normalizedRecurrence?.freq === 'periodically' ? normalizedRecurrence.interval || 1 : 7,
    );
    setPeriodicallyUnit(
      normalizedRecurrence?.freq === 'periodically' ? normalizedRecurrence.periodUnit || 'days' : 'days',
    );
    setCustomUnit(
      normalizedRecurrence?.freq === 'custom' ? normalizedRecurrence.customUnit || 'weekly' : 'weekly',
    );
    setCustomInterval(
      normalizedRecurrence?.freq === 'custom' ? normalizedRecurrence.interval || 1 : 2,
    );
    setCustomDays(
      normalizedRecurrence?.freq === 'custom' && normalizedRecurrence.days ? normalizedRecurrence.days : [],
    );
  });

  useEffect(() => {
    syncSavedTask();
  }, [task]);

  useEffect(() => {
    if (completingRef.current) return;
    const current = buildCurrentState();
    const data = buildUpdateData(current);
    if (autosaveTimeoutRef.current !== null) {
      window.clearTimeout(autosaveTimeoutRef.current);
      autosaveTimeoutRef.current = null;
    }
    if (!savingDraftRef.current && Object.keys(data).length === 0) return;
    autosaveTimeoutRef.current = window.setTimeout(() => {
      autosaveTimeoutRef.current = null;
      void persistDraft(current);
    }, 900);
  }, [buildCurrentState, buildUpdateData, persistDraft]);

  const saveOnUnmount = useEffectEvent(() => {
    if (autosaveTimeoutRef.current !== null) void flushAutosave();
  });
  useEffect(() => () => saveOnUnmount(), []);

  // Escape closes the panel (saving first), unless a native picker or select has focus handling of its own.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || completingRef.current) return;
      flushAutosave();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flushAutosave, onClose]);

  const handleComplete = async () => {
    if (!onComplete || completingRef.current) return;
    completingRef.current = true;
    setCompleting(true);
    const [draftSaved, titleSaved, scheduleSaved] = await Promise.all([
      flushAutosave(),
      titleEditorRef?.current?.save() ?? true,
      pendingScheduleRef.current,
    ]);
    if (draftSaved && titleSaved && scheduleSaved) {
      onComplete(task.id);
      onClose();
    } else {
      setSaveState('error');
    }
    completingRef.current = false;
    setCompleting(false);
  };

  const saveSchedule = (placement: Task['placement']) => {
    const save = flushAutosave().then(async (draftSaved) => {
      if (!draftSaved) return false;
      setSaveState('saving');
      try {
        await updateTask({ id: task.id, data: { placement } });
        setSaveState('saved');
        return true;
      } catch {
        setSaveState('error');
        return false;
      }
    });
    pendingSaveRef.current = save;
    pendingScheduleRef.current = save;
    return save;
  };

  const handleDelete = () => {
    deleteTask.mutate(task.id);
    onClose();
  };

  const handleRecModeChange = (mode: RecurrenceMode) => {
    setRecMode(mode);
    if (mode === 'weekly' && weeklyDays.length === 0 && deadlineDate) {
      setWeeklyDays([dayOfWeekFromDate(deadlineDate)]);
    }
    if (mode === 'custom' && customUnit === 'weekly' && customDays.length === 0 && deadlineDate) {
      setCustomDays([dayOfWeekFromDate(deadlineDate)]);
    }
    if (mode === 'periodically') {
      if (periodicallyUnit === 'hours') setPeriodicallyValue(24);
      else if (periodicallyUnit === 'weeks') setPeriodicallyValue(2);
      else setPeriodicallyValue(3);
    }
  };

  const handlePeriodicallyUnitChange = (unit: 'hours' | 'days' | 'weeks') => {
    setPeriodicallyUnit(unit);
    if (unit === 'hours') setPeriodicallyValue(24);
    else if (unit === 'weeks') setPeriodicallyValue(2);
    else setPeriodicallyValue(3);
  };

  const toggleDay = (day: string, days: string[], setDays: (d: string[]) => void) => {
    if (days.includes(day) && days.length <= 1) return;
    setDays(days.includes(day) ? days.filter((d) => d !== day) : [...days, day]);
  };

  const removeField = (field: 'notes' | 'project' | 'deadline' | 'recurrence') => {
    switch (field) {
      case 'notes':
        setShowNotes(false);
        setNotes('');
        break;
      case 'project':
        setProjectId('');
        break;
      case 'deadline':
        setShowDeadline(false);
        setDeadlineDate('');
        setDeadlineTime('');
        setShowRecurrence(false);
        setRecMode('');
        break;
      case 'recurrence':
        setShowRecurrence(false);
        setRecMode('');
        break;
    }
  };

  const showDueField = () => {
    setShowDeadline(true);
    if (!deadlineDate) {
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      setDeadlineDate(today);
    }
  };
  const showRecurrenceField = () => {
    setShowRecurrence(true);
    if (!recMode) handleRecModeChange('weekly');
  };

  return (
    <fieldset
      disabled={completing}
      style={editorTheme as CSSProperties}
      className={cn(
        'min-w-0 p-3 bg-card animate-in slide-in-from-top-2 duration-200',
        !seamless && 'border-t border-border',
      )}
      onClick={(e) => e.stopPropagation()}
    >
      {!seamless && (
        <div
          ref={titleRowRef}
          className="relative mb-4 w-full box-border"
          style={{ paddingRight: TASK_TITLE_FIELD_RIGHT_INSET_PX }}
        >
          <span
            ref={titleMeasureRef}
            aria-hidden
            className={cn(
              'invisible absolute left-0 top-0 -z-10 whitespace-pre-wrap px-3 py-2',
              'text-[15px] font-semibold text-foreground leading-snug w-max max-w-none pointer-events-none',
            )}
          >
            {title.length > 0 ? title : '\u00a0'}
          </span>
          <textarea
            ref={titleRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            rows={1}
            className={cn(
              'block min-w-0 max-w-full px-3 py-2 text-[15px] font-semibold text-foreground leading-snug',
              'bg-transparent border-0 resize-none overflow-hidden',
              'focus:outline-none',
              'placeholder:text-muted-foreground',
            )}
            placeholder="Task title..."
          />
        </div>
      )}

      {/* Vital and investment */}
      <div className="mb-4">
        <div className="flex flex-wrap items-center gap-3">
          <label
            style={{ borderRadius: radius.pill, border: `1px solid ${vital === true ? colors.coralSolid : colors.coral}`, background: vital === true ? colors.coralSolid : colors.surface, color: vital === true ? colors.surface : colors.coralDeep }}
            className={cn(
              'flex items-center gap-2 h-8 px-3 cursor-pointer transition-colors',
            )}
          >
            <input
              type="checkbox"
              checked={vital === true}
              onChange={(e) => setVital(e.target.checked ? true : false)}
              className="rounded border-input" style={{ accentColor: colors.coralSolid }}
            />
            <span className="text-[13px] font-medium">Vital?</span>
          </label>

          {investmentId && selectedInvestment ? (
            <span
              className={cn(
                'inline-flex max-w-full items-center gap-1.5 h-8 px-3 rounded-lg text-[13px] font-medium',
                'bg-secondary text-foreground border border-border',
              )}
            >
              <span className="truncate">{selectedInvestment.name}</span>
              <button
                type="button"
                onClick={() => {
                  setInvestmentId(null);
                  setInitiativeId(null);
                  setExcludeFromFamily(false);
                  setResponsibleUids([creatorUid]);
                }}
                className="shrink-0 p-0.5 hover:bg-secondary rounded transition-colors"
                title="Remove investment" aria-label="Remove investment"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ) : (
            <div className="relative max-w-full">
              <select
                aria-label="Investment"
                value=""
                onChange={(e) => {
                  const val = e.target.value || null;
                  setInvestmentId(val);
                  setInitiativeId(null);
                  const nextInvestment = investments.find((investment) => investment.id === val) ?? null;
                  if (isFamilyInvestment(nextInvestment ?? undefined)) {
                    if (!excludeFromFamily) setResponsibleUids([]);
                  } else {
                    setExcludeFromFamily(false);
                    setResponsibleUids([creatorUid]);
                  }
                }}
                className={cn(
                  'h-8 max-w-full pl-7 pr-3 text-[13px] rounded-lg appearance-none cursor-pointer',
                  'bg-card border border-input text-foreground',
                  'focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring',
                )}
              >
                <option value="">+ Investment</option>
                {investments.map(inv => (
                  <option key={inv.id} value={inv.id}>{inv.name}</option>
                ))}
              </select>
              <Plus className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-foreground/60 pointer-events-none" />
            </div>
          )}
        </div>
      </div>

      {/* Notes / due: add-links on one row (collapsed only); fields stacked full-width below */}
      <div className="mb-4 space-y-3">
        {(!showNotes || !showDeadline) && (
          <div className="flex flex-wrap items-center gap-3">
            {!showNotes && (
              <button
                type="button"
                onClick={() => setShowNotes(true)}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg',
                  'text-[12px] font-medium text-foreground hover:bg-secondary transition-all duration-150',
                )}
              >
                <Plus className="w-3 h-3" />
                Notes
              </button>
            )}
            {!showDeadline && (
              <button
                type="button"
                onClick={showDueField}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg',
                  'text-[12px] font-medium text-foreground hover:bg-secondary transition-all duration-150',
                )}
              >
                <Plus className="w-3 h-3" />
                Due
              </button>
            )}
          </div>
        )}

        {showNotes && (
          <div className="relative w-full">
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notes..."
              className={cn(
                'w-full min-h-[60px] px-3 py-2 text-[13px] text-foreground leading-relaxed',
                'bg-card border border-input rounded-lg resize-y',
                'focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring',
                'transition-all duration-150 placeholder:text-muted-foreground',
              )}
            />
            <button
              type="button"
              onClick={() => removeField('notes')}
              className="absolute top-2 right-2 p-1 text-foreground/60 hover:text-foreground transition-colors"
              title="Remove notes" aria-label="Remove notes"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {showDeadline && (
          <div className="w-full">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Calendar className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-foreground/60 pointer-events-none" />
                <input
                  type="date"
                  aria-label="Due date"
                  required={false}
                  value={deadlineDate}
                  onChange={(e) => setDeadlineDate(e.target.value)}
                  className={cn(
                    'h-8 pl-8 pr-3 text-[13px] rounded-lg',
                    'bg-card border border-input text-foreground',
                    'focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring',
                    'transition-all duration-150',
                  )}
                />
              </div>
              {showTime ? (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <div className="relative">
                    <Clock className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-foreground/60 pointer-events-none" />
                    <input
                      type="time"
                      aria-label="Due time"
                      required={false}
                      value={deadlineTime}
                      onChange={(e) => setDeadlineTime(e.target.value)}
                      className={cn(
                        'h-8 pl-8 pr-3 text-[13px] rounded-lg',
                        'bg-card border border-input text-foreground',
                        'focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring',
                        'transition-all duration-150',
                      )}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDeadlineTime('');
                      setShowTime(false);
                    }}
                    className="text-[11px] text-foreground hover:underline px-1"
                  >
                    Date only
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowTime(true)}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-foreground hover:bg-secondary rounded-lg transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  Time
                </button>
              )}
              <button
                type="button"
                onClick={() => removeField('deadline')}
                className="p-1.5 text-foreground/60 hover:text-foreground transition-colors"
                title="Remove deadline" aria-label="Remove deadline"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {showDeadline && showRecurrence && (
        <TaskRecurrenceSection
          recMode={recMode}
          onRecModeChange={handleRecModeChange}
          onRemoveRecurrence={() => removeField('recurrence')}
          weeklyDays={weeklyDays}
          onToggleWeeklyDay={(day) => toggleDay(day, weeklyDays, setWeeklyDays)}
          periodicallyValue={periodicallyValue}
          onPeriodicallyValueChange={setPeriodicallyValue}
          periodicallyUnit={periodicallyUnit}
          onPeriodicallyUnitChange={handlePeriodicallyUnitChange}
          customInterval={customInterval}
          onCustomIntervalChange={setCustomInterval}
          customUnit={customUnit}
          onCustomUnitChange={setCustomUnit}
          customDays={customDays}
          onToggleCustomDay={(day) => toggleDay(day, customDays, setCustomDays)}
          usualStart={usualStart}
          onUsualStartChange={setUsualStart}
          usualDurationMin={usualDurationMin}
          onUsualDurationChange={setUsualDurationMin}
        />
      )}

      {showDeadline && !showRecurrence && (
        <button
          type="button"
          onClick={showRecurrenceField}
          className={cn(
            'mb-4 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg',
            'text-[12px] font-medium text-foreground hover:bg-secondary transition-all duration-150',
          )}
        >
          <Plus className="w-3 h-3" />
          Repeats
        </button>
      )}

      {investmentId && initiatives.length > 0 && (
        <div className="mb-4">
          <label className="block text-[11px] font-medium text-foreground mb-2">
            Initiative
          </label>
          <select
            aria-label="Initiative"
            value={initiativeId || ''}
            onChange={(e) => setInitiativeId(e.target.value || null)}
            className={cn(
              'w-full h-8 px-3 text-[13px] rounded-lg',
              'bg-card border border-input text-foreground',
              'focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring',
            )}
          >
            <option value="">No initiative</option>
            {initiatives.map(init => (
              <option key={init.id} value={init.id}>{init.name}</option>
            ))}
          </select>
        </div>
      )}

      <TaskScheduleSection key={task.id} task={task} onSave={saveSchedule} />

      <div className="flex flex-wrap items-center gap-x-1 gap-y-0 pt-2 border-t border-border">
        {/* Complete sits with the other task actions on the left, away from the bottom-right corner where people reach to close. */}
        {onComplete && (
          <button
            type="button"
            onClick={handleComplete}
            className="mr-1 inline-flex h-10 items-center gap-1 rounded-lg bg-primary px-2 text-[12px] font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            Complete
          </button>
        )}
        {!confirmingDelete ? (
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            className={cn(
              'flex items-center justify-center gap-1 h-10 px-1 rounded-lg text-[12px]',
              'text-muted-foreground hover:text-destructive',
              'transition-all duration-150',
            )}
            title="Delete task"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </button>
        ) : (
          <button
            type="button"
            onClick={handleDelete}
            className={cn(
              'flex items-center justify-center h-10 px-3 rounded-lg',
              'bg-destructive text-destructive-foreground font-medium text-[13px]',
              'hover:bg-destructive/90 transition-all duration-150',
            )}
            title="Confirm delete"
          >
            Confirm delete
          </button>
        )}
        {onIcebox && (
          <button
            type="button"
            onClick={() => {
              flushAutosave();
              onIcebox(task.id);
              onClose();
            }}
            className={cn(
              'flex items-center justify-center gap-1 h-10 px-1 rounded-lg text-[12px]',
              'text-muted-foreground hover:text-foreground hover:bg-secondary',
              'transition-all duration-150',
            )}
            title="Move to the icebox"
          >
            <Snowflake className="w-3.5 h-3.5" />
            Icebox
          </button>
        )}

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              flushAutosave();
              onClose();
            }}
            className="h-10 px-3 rounded-lg border border-input bg-card text-[12px] font-medium text-foreground hover:bg-secondary"
          >
            Close
          </button>
        </div>
        <div className="basis-full text-[11px] text-muted-foreground" aria-live="polite">
          {(completing || saveState === 'saving') && (
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: colors.amber }} />
              Saving...
            </span>
          )}
          {!completing && saveState === 'saved' && (
            <span className="flex items-center gap-1 text-foreground">
              <Check className="w-3 h-3" />
              Saved
            </span>
          )}
          {!completing && saveState === 'error' && <span className="text-destructive">Save failed</span>}
        </div>
      </div>
    </fieldset>
  );
}

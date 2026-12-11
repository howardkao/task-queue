import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent, RefObject } from 'react';
import { localDayKey } from '@task-queue/shared';
import { useCreateTask, useDeleteTask } from '../../hooks/useTasks';
import { useToast } from './Toast';

const dueOptions = ['Today', 'Tomorrow', 'Next Fri', 'Pick a date'] as const;
type DueOption = typeof dueOptions[number];

const destinations = {
  Inbox: { vital: null, note: 'Sorted later, with the rest of the Inbox.' },
  Vital: { vital: true, note: 'Goes straight into Vital, uncategorized.' },
  Other: { vital: false, note: 'Goes straight into Other, uncategorized.' },
} as const;
const destinationOptions = ['Inbox', 'Vital', 'Other'] as const;
type Destination = typeof destinationOptions[number];

function getDeadline(due: DueOption | null, pickedDate: string) {
  if (!due) return undefined;
  if (due === 'Pick a date') return pickedDate || undefined;
  const day = new Date();
  if (due === 'Tomorrow') day.setDate(day.getDate() + 1);
  if (due === 'Next Fri') day.setDate(day.getDate() + ((5 - day.getDay() + 7) % 7 || 7));
  return localDayKey(day);
}

interface AddTaskPopoverProps {
  isMobile: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onClose: (restoreFocus: boolean) => void;
}

export function AddTaskPopover({ isMobile, triggerRef, onClose }: AddTaskPopoverProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const [title, setTitle] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const [notes, setNotes] = useState('');
  const [due, setDue] = useState<DueOption | null>(null);
  const [pickedDate, setPickedDate] = useState('');
  const [destination, setDestination] = useState<Destination>('Inbox');
  const createTask = useCreateTask();
  const deleteTask = useDeleteTask();
  const { showToast } = useToast();

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (formRef.current?.contains(event.target) || triggerRef.current?.contains(event.target)) return;
      onClose(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      onClose(true);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, triggerRef]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle || createTask.isPending) return;

    try {
      const task = await createTask.mutateAsync({
        title: trimmedTitle,
        notes: notes.trim(),
        deadline: getDeadline(due, pickedDate),
        vital: destinations[destination].vital,
      });
      if (formRef.current) onClose(true);
      showToast(`Added to ${destination}: ${task.title}`, 'success', {
        label: 'Undo',
        onClick: () => deleteTask.mutate(task.id),
      });
    } catch {
      // The app's mutation error handler shows the error. Keep the draft for retry.
    }
  };

  const submitDisabled = !title.trim() || createTask.isPending;

  return (
    <form
      ref={formRef}
      id="header-add-task"
      role="dialog"
      aria-labelledby="header-add-title-label"
      onSubmit={handleSubmit}
      style={{
        position: 'absolute', top: isMobile ? '100%' : 'calc(100% + 8px)',
        right: 0, left: isMobile ? 0 : undefined,
        width: isMobile ? undefined : '440px', maxWidth: isMobile ? undefined : 'calc(100vw - 24px)',
        maxHeight: 'calc(100dvh - 76px)', overflowY: 'auto', boxSizing: 'border-box',
        background: '#fff', border: '1px solid #E7E3DF', borderRadius: '12px',
        boxShadow: '0 14px 36px rgba(29,33,43,0.16)', padding: '14px', zIndex: 80,
        display: 'grid', gap: '10px', colorScheme: 'light',
      }}
    >
      <label
        id="header-add-title-label"
        htmlFor="header-add-title"
        style={{ ...hintStyle, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase' }}
      >
        New task
      </label>
      <input
        id="header-add-title"
        type="text"
        autoFocus
        enterKeyHint="done"
        value={title}
        onChange={event => setTitle(event.target.value)}
        placeholder="What came up?"
        style={{ ...fieldStyle, padding: '10px 12px', fontSize: isMobile ? '16px' : '15px' }}
      />
      {!showDetails && (
        <button
          type="button"
          onClick={() => setShowDetails(true)}
          style={{ ...buttonStyle, justifySelf: 'start', border: 'none', padding: 0, color: '#6A7181' }}
        >
          + Add details: notes, due date, where it goes
        </button>
      )}
      {showDetails && (
        <div style={{ ...sectionStyle, display: 'grid', gap: '10px' }}>
          <div style={fieldGroupStyle}>
            <label htmlFor="header-add-notes" style={labelStyle}>Notes</label>
            <textarea
              id="header-add-notes"
              autoFocus
              value={notes}
              onChange={event => setNotes(event.target.value)}
              placeholder="Optional"
              style={{ ...fieldStyle, fontSize: isMobile ? '16px' : '13px', minHeight: '54px', resize: 'vertical' }}
            />
          </div>
          <div role="group" aria-labelledby="header-add-due-label" style={fieldGroupStyle}>
            <span id="header-add-due-label" style={labelStyle}>Due</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
              {dueOptions.map(option => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={due === option}
                  onClick={() => setDue(due === option ? null : option)}
                  style={{
                    ...buttonStyle, padding: '4px 10px', borderRadius: '999px',
                    ...(due === option ? darkButtonStyle : {}),
                  }}
                >
                  {option}
                </button>
              ))}
              {due === 'Pick a date' && (
                <input
                  type="date"
                  aria-label="Due date"
                  value={pickedDate}
                  onChange={event => setPickedDate(event.target.value)}
                  style={{ ...fieldStyle, padding: '3px 6px', fontSize: isMobile ? '16px' : '12px' }}
                />
              )}
            </div>
          </div>
          <div role="group" aria-labelledby="header-add-destination-label" style={fieldGroupStyle}>
            <span id="header-add-destination-label" style={labelStyle}>Goes to</span>
            <div style={{ display: 'flex', gap: '2px', padding: '3px', background: '#F2F0ED', borderRadius: '9px' }}>
              {destinationOptions.map(option => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={destination === option}
                  onClick={() => setDestination(option)}
                  style={{
                    ...buttonStyle, flex: 1, border: 'none', padding: '6px 8px', fontWeight: 500,
                    background: destination === option ? '#fff' : 'transparent',
                    color: destination === option ? '#1D212B' : '#6A7181',
                  }}
                >
                  {option}
                </button>
              ))}
            </div>
            <span style={hintStyle}>{destinations[destination].note}</span>
          </div>
        </div>
      )}
      <div style={{ ...sectionStyle, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
        {!isMobile && <span style={hintStyle}>Enter adds it. Esc closes.</span>}
        <button type="button" onClick={() => onClose(true)} style={{ ...buttonStyle, marginLeft: 'auto' }}>
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitDisabled}
          style={{ ...buttonStyle, ...darkButtonStyle, fontWeight: 600, opacity: submitDisabled ? 0.55 : 1 }}
        >
          Add to {destination}
        </button>
      </div>
    </form>
  );
}

const buttonStyle: CSSProperties = {
  border: '1px solid #E7E3DF', borderRadius: '8px', background: '#fff',
  padding: '7px 12px', fontFamily: 'inherit', fontSize: '12px', color: '#1D212B', cursor: 'pointer',
};
const darkButtonStyle: CSSProperties = {
  background: '#1D212B', borderColor: '#1D212B', color: '#fff',
};
const fieldStyle: CSSProperties = {
  border: '1px solid #E7E3DF', borderRadius: '8px', padding: '8px 10px',
  background: '#fff', color: '#1D212B', fontFamily: 'inherit', minWidth: 0,
};
const labelStyle: CSSProperties = { fontSize: '12px', fontWeight: 500, color: '#4B5262' };
const hintStyle: CSSProperties = { fontSize: '11px', color: '#6A7181' };
const fieldGroupStyle: CSSProperties = { display: 'grid', gap: '4px' };
const sectionStyle: CSSProperties = { borderTop: '1px solid #EFEDEB', paddingTop: '10px' };

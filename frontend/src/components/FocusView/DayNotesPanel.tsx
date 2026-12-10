import { useRef, useState } from 'react';
import { localDayKey } from '@task-queue/shared';
import { DAY_NOTE_MAX_LENGTH, journalTodayAction, prepareDayNote } from '../../api/dayNotes';
import { useDayNotes } from '../../hooks/useDayNotes';
import { useCreateTask } from '../../hooks/useTasks';

export function DayNotesPanel({ uid, today }: { uid: string; today: string }) {
  const notes = useDayNotes(uid, today);
  const createTask = useCreateTask();
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const savingRef = useRef(false);

  async function submit(toInbox: boolean) {
    const text = draft.trim();
    if (!text || savingRef.current) return;

    const date = localDayKey(new Date());
    savingRef.current = true;
    setSaving(true);
    setFeedback(undefined);
    try {
      if (toInbox) {
        const task = await createTask.mutateAsync({ title: text });
        void journalTodayAction(uid, { date, kind: 'inbox', text: `→ Inbox: ${text}`, taskId: task.id });
        setFeedback({ text: 'Captured to the Inbox.' });
      } else {
        await prepareDayNote(uid, { date, kind: 'note', text })();
      }
      setDraft('');
    } catch {
      setFeedback({ text: toInbox ? 'Couldn’t send to the Inbox.' : 'Couldn’t save the note.', error: true });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="day-notes-heading" className="mt-4">
      <h2 id="day-notes-heading" className="mb-2 text-[11px] font-semibold tracking-wide text-[#6b7280] uppercase">
        Notes for tonight’s retro
      </h2>
      <form
        className="flex gap-1.5"
        onSubmit={event => {
          event.preventDefault();
          void submit(false);
        }}
      >
        <input
          aria-label="Note"
          type="text"
          enterKeyHint="done"
          placeholder="How’s it going? Enter to add"
          maxLength={DAY_NOTE_MAX_LENGTH}
          value={draft}
          readOnly={saving}
          onChange={event => {
            setDraft(event.target.value);
            setFeedback(undefined);
          }}
          className="min-w-0 flex-1 rounded-lg border border-[#E7E3DF] bg-white px-3 py-2 text-base sm:text-[13px]"
        />
        <button
          type="submit"
          disabled={saving || !draft.trim()}
          className="rounded-lg border border-[#E7E3DF] bg-white px-3 text-[13px] disabled:opacity-50"
        >
          Add
        </button>
      </form>
      <div className="mt-1 text-xs text-[#6b7280]">
        Is it a task, not a note?{' '}
        <button
          type="button"
          disabled={saving || !draft.trim()}
          onClick={() => void submit(true)}
          className="text-[#B4443A] underline disabled:opacity-50"
        >
          Send it to the Inbox
        </button>
        {feedback && (
          <span role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'text-[#B4443A]' : undefined}>
            {' '}{feedback.text}
          </span>
        )}
      </div>
      <div className="mt-2.5">
        {notes?.failed ? (
          <p role="alert" className="text-[13px] text-[#B4443A]">Couldn’t load today’s notes.</p>
        ) : notes?.entries.length === 0 ? (
          <p className="text-[13px] text-[#6b7280]">Nothing yet today.</p>
        ) : notes && (
          <ul>
            {notes.entries.map(entry => {
              const time = entry.at.toDate();
              return (
                <li key={entry.id} className="flex gap-2.5 border-b border-[#EFEDEB] py-1.5">
                  <time dateTime={time.toISOString()} className="basis-16 shrink-0 text-xs text-[#6b7280]">
                    {time.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                  </time>
                  <span className={`min-w-0 flex-1 text-[13px] [overflow-wrap:anywhere] ${
                    entry.kind === 'done' ? 'text-[#1E5631]' : entry.kind === 'note' ? 'text-[#1D212B]' : 'text-[#6b7280]'
                  }`}>
                    {entry.text}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

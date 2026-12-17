import { useRef, useState } from 'react';
import { localDayKey } from '@task-queue/shared';
import { DAY_NOTE_MAX_LENGTH, journalTodayAction, prepareDayNote } from '../../api/dayNotes';
import { useDayNotes } from '../../hooks/useDayNotes';
import { useCreateTask } from '../../hooks/useTasks';
import { colors, focusSize, radius, typeSize } from '../../theme/tokens';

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
    <section aria-labelledby="day-notes-heading" style={{
      background: colors.surface, border: `1px solid ${colors.line}`, borderRadius: radius.card,
      padding: focusSize.notesPadding, display: 'flex', flexDirection: 'column', gap: focusSize.contentGap,
    }}>
      <h2 id="day-notes-heading" style={{ fontSize: typeSize.section, fontWeight: 700, color: colors.ink }}>
        Notes for tonight’s retro
      </h2>
      <form
        style={{ display: 'flex', gap: focusSize.buttonGap }}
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
          style={{
            minWidth: 0, flex: 1, borderRadius: radius.button, border: `1px solid ${colors.controlBorder}`,
            background: colors.surface, color: colors.ink, padding: focusSize.inputPadding, fontSize: focusSize.input,
          }}
        />
        <button
          type="submit"
          disabled={saving || !draft.trim()}
          style={{
            border: `1px solid ${colors.controlBorder}`, borderRadius: radius.button, background: colors.paper,
            color: colors.ink, fontSize: focusSize.label, fontWeight: 600, padding: focusSize.buttonPadding,
            opacity: saving || !draft.trim() ? 0.5 : 1,
          }}
        >
          Add
        </button>
      </form>
      <div style={{ color: colors.ink3, fontSize: typeSize.meta }}>
        Is it a task, not a note?{' '}
        <button
          type="button"
          disabled={saving || !draft.trim()}
          onClick={() => void submit(true)}
          style={{
            color: colors.ink, fontWeight: 600, textDecoration: 'underline',
            opacity: saving || !draft.trim() ? 0.5 : 1,
          }}
        >
          Send it to the Inbox
        </button>
        {feedback && (
          <span role={feedback.error ? 'alert' : 'status'} style={{ color: feedback.error ? colors.red : colors.ink2 }}>
            {' '}{feedback.text}
          </span>
        )}
      </div>
      <div style={{ borderTop: `1px solid ${colors.lineSoft}`, paddingTop: focusSize.contentGap }}>
        {notes?.failed ? (
          <p role="alert" style={{ fontSize: focusSize.label, color: colors.red }}>Couldn’t load today’s notes.</p>
        ) : notes?.entries.length === 0 ? (
          <p style={{ fontSize: focusSize.label, color: colors.ink3 }}>Nothing yet today.</p>
        ) : notes && (
          <ul>
            {notes.entries.map(entry => {
              const time = entry.at.toDate();
              return (
                <li key={entry.id} style={{ display: 'flex', gap: focusSize.contentGap, borderBottom: `1px solid ${colors.lineSoft}`, paddingBlock: radius.chip }}>
                  <time dateTime={time.toISOString()} style={{ flexBasis: focusSize.notesTimeWidth, flexShrink: 0, fontSize: typeSize.meta, color: colors.ink3 }}>
                    {time.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                  </time>
                  <span style={{
                    minWidth: 0, flex: 1, fontSize: focusSize.label, overflowWrap: 'anywhere',
                    color: entry.kind === 'note' || entry.kind === 'done' ? colors.ink : colors.ink3,
                  }}>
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

import {
  collection, doc, onSnapshot, query, serverTimestamp, setDoc, where, type Timestamp,
} from 'firebase/firestore';
import { db } from '../firebase';

export const DAY_NOTE_MAX_LENGTH = 2000;

interface NewDayNote {
  date: string;
  kind: 'note' | 'done' | 'back' | 'inbox';
  text: string;
  taskId?: string;
}

export interface DayNote extends NewDayNote {
  id: string;
  ownerUid: string;
  at: Timestamp;
}

export function prepareDayNote(ownerUid: string, note: NewDayNote) {
  const ref = doc(collection(db, 'dayNotes', ownerUid, 'entries'));
  return () => setDoc(ref, { ...note, ownerUid, at: serverTimestamp() });
}

export async function journalTodayAction(ownerUid: string, note: NewDayNote): Promise<void> {
  try {
    const text = Array.from(note.text).slice(0, DAY_NOTE_MAX_LENGTH).join('');
    const save = prepareDayNote(ownerUid, { ...note, text });
    // An ambiguous failure may already have created this entry. Retry the same ID.
    await save().catch(() => save());
  } catch {
    // Journaling is best effort after the task has committed.
  }
}

export function subscribeToDayNotes(
  ownerUid: string,
  date: string,
  onEntries: (entries: DayNote[]) => void,
  onError: () => void,
) {
  const entries = query(collection(db, 'dayNotes', ownerUid, 'entries'), where('date', '==', date));
  return onSnapshot(entries, snapshot => {
    const notes = snapshot.docs.map(entry => ({
      ...entry.data({ serverTimestamps: 'estimate' }),
      id: entry.id,
    }) as DayNote);
    onEntries(notes.sort((a, b) => a.at.seconds - b.at.seconds || a.at.nanoseconds - b.at.nanoseconds));
  }, onError);
}

import { useEffect, useState } from 'react';
import { subscribeToDayNotes, type DayNote } from '../api/dayNotes';

export function useDayNotes(uid: string, date: string) {
  const [result, setResult] = useState<{ uid: string; date: string; entries: DayNote[]; failed: boolean }>();
  useEffect(() => subscribeToDayNotes(
    uid,
    date,
    entries => setResult({ uid, date, entries, failed: false }),
    () => setResult({ uid, date, entries: [], failed: true }),
  ), [uid, date]);

  return result?.uid === uid && result.date === date ? result : undefined;
}

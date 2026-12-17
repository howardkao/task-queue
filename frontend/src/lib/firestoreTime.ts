/**
 * Normalize Firestore timestamps, ISO strings, Dates, and numeric ms into milliseconds.
 */
export function firestoreTimeToMs(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (typeof o.toDate === 'function') {
      const d = (o.toDate as () => Date)();
      const t = d.getTime();
      return Number.isNaN(t) ? 0 : t;
    }
    const sec =
      typeof o.seconds === 'number'
        ? o.seconds
        : typeof o._seconds === 'number'
          ? o._seconds
          : null;
    if (sec != null) return sec * 1000;
  }
  if (typeof value === 'string' || value instanceof Date) {
    const parsed = new Date(value).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

/**
 * Deadlines behave as local-day values when saved without a time.
 * Handles raw YYYY-MM-DD and legacy UTC-midnight ISO strings as date-only.
 */
export function deadlineToLocalMs(value: unknown): number {
  if (typeof value === 'string') {
    const s = value.trim();
    if (!s) return 0;

    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const d = new Date(`${s}T00:00:00`);
      const t = d.getTime();
      return Number.isNaN(t) ? 0 : t;
    }

    const utcMidnight = /^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.000)?Z$/.exec(s)?.[1];
    if (utcMidnight) {
      const d = new Date(`${utcMidnight}T00:00:00`);
      const t = d.getTime();
      return Number.isNaN(t) ? 0 : t;
    }
  }

  return firestoreTimeToMs(value);
}

/** e.g. "Apr 5, 5:44pm" for sidebar history blurbs */
export function formatLastCompletedLabel(timestamp: unknown): string {
  if (timestamp == null || timestamp === '') return '';
  try {
    const ms = firestoreTimeToMs(timestamp);
    if (ms === 0) return '';
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return '';
    const datePart = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const timePart = d
      .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
      .replace(/\s/g, '')
      .toLowerCase();
    return `${datePart}, ${timePart}`;
  } catch {
    return '';
  }
}

export function getAgeDaysFromCreated(createdAt: unknown): number {
  const ms = firestoreTimeToMs(createdAt);
  if (ms === 0) return 0;
  const created = new Date(ms);
  const now = new Date();
  return Math.floor((now.getTime() - created.getTime()) / (1000 * 60 * 60 * 24));
}

/** Short date for activity rails (month + day only). */
export function formatFirestoreDateShort(ts: unknown): string {
  const ms = firestoreTimeToMs(ts);
  if (ms === 0) return '';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

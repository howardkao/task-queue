import { assertDayKey } from '@task-queue/shared';

const DAY_MS = 24 * 60 * 60 * 1000;

export function nextDay(date: string): string {
  assertDayKey(date);
  const utc = Date.parse(`${date}T00:00:00.000Z`);
  return new Date(utc + DAY_MS).toISOString().slice(0, 10);
}

export function planningDates(timeZone: string) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  function localDateTime(instant: Date): string {
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(({ type, value }) => [type, value]));
    return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
  }

  function dayKey(instant: Date): string {
    return localDateTime(instant).slice(0, 10);
  }

  function midnight(date: string): string {
    const target = `${date}T00:00:00`;
    const utc = Date.parse(`${target}Z`);
    let before = utc - DAY_MS;
    let after = utc + DAY_MS;
    // Try the offsets on both sides of midnight. Use the first instant when midnight repeats.
    for (const instant of [before, after]) {
      const offset = Date.parse(`${localDateTime(new Date(instant))}Z`) - instant;
      const candidate = new Date(utc - offset);
      if (localDateTime(candidate) === target) return candidate.toISOString();
    }
    // Some transitions skip midnight. Find the first instant on or after the requested date.
    while (after - before > 1) {
      const mid = Math.floor((before + after) / 2);
      if (dayKey(new Date(mid)) < date) before = mid;
      else after = mid;
    }
    return new Date(after).toISOString();
  }

  function range(date: string): { start: string; end: string } {
    const tomorrow = nextDay(date);
    return { start: midnight(date), end: midnight(tomorrow) };
  }

  return { dayKey, range };
}

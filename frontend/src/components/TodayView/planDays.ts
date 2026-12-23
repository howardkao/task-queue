import { addDays } from './todayDateUtils';

export function isWeekend(date: Date): boolean {
  return date.getDay() === 0 || date.getDay() === 6;
}

export function normalizeStart(date: Date, showWeekends: boolean): Date {
  while (!showWeekends && isWeekend(date)) date = addDays(date, 1);
  return date;
}

export function stepVisibleDays(date: Date, n: number, showWeekends: boolean): Date {
  const direction = Math.sign(n);
  for (let remaining = Math.abs(n); remaining > 0;) {
    date = addDays(date, direction);
    if (showWeekends || !isWeekend(date)) remaining--;
  }
  return date;
}

export function visibleDays(start: Date, count: number, showWeekends: boolean): Date[] {
  const dates: Date[] = [];
  let date = normalizeStart(start, showWeekends);
  for (let i = 0; i < count; i++) {
    dates.push(date);
    date = stepVisibleDays(date, 1, showWeekends);
  }
  return dates;
}

export function calendarDayDistance(from: Date, to: Date): number {
  const utcDay = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return (utcDay(to) - utcDay(from)) / 86_400_000;
}

import { useLayoutEffect, useRef, useState } from 'react';
import { addDays, toDateKey } from './todayDateUtils';
import { calendarDayDistance, isWeekend } from './planDays';

interface Position {
  x: number;
  weekendWidth: number;
}

interface Slide {
  dates: Date[];
  targetKey: string;
  from: Position;
  to: Position;
  duration: number;
  anchor?: Date;
  columnWidth: number;
}

const rangeKey = (dates: Date[], showWeekends: boolean) =>
  `${dates.map(toDateKey).join(',')}|${showWeekends}`;

export function useDaySlide(targetDates: Date[], showWeekends: boolean, enabled: boolean) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const origin = useRef(targetDates[0]);
  const position = useRef<Position | null>(null);
  const frame = useRef(0);
  const [slide, setSlide] = useState<Slide | null>(null);

  const x = (date: Date, weekendWidth: number) => {
    const distance = calendarDayDistance(origin.current, date);
    let columns = 0;
    for (let i = Math.min(0, distance); i < Math.max(0, distance); i++) {
      columns += isWeekend(addDays(origin.current, i)) ? weekendWidth : 1;
    }
    return distance < 0 ? -columns : columns;
  };

  const active = enabled && slide?.targetKey === rangeKey(targetDates, showWeekends) ? slide : null;
  const dates = active?.dates ?? targetDates;

  const begin = (next: Date[], nextShowWeekends: boolean, toggle = false) => {
    cancelAnimationFrame(frame.current);
    const width = viewportRef.current?.clientWidth ?? 0;
    if (!enabled || !width || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setSlide(null);
      return;
    }

    const weekendWidth = Number(nextShowWeekends);
    const from = active && position.current
      ? position.current
      : { x: x(targetDates[0], Number(showWeekends)), weekendWidth: Number(showWeekends) };
    const to = { x: x(next[0], weekendWidth), weekendWidth };
    const distance = Math.abs(to.x - from.x);
    if (!distance && from.weekendWidth === to.weekendWidth) {
      setSlide(null);
      return;
    }

    const first = dates[0] < next[0] ? dates[0] : next[0];
    const last = dates[dates.length - 1] > next[next.length - 1] ? dates[dates.length - 1] : next[next.length - 1];
    const rendered: Date[] = [];
    for (let date = first; date <= last; date = addDays(date, 1)) {
      if (!isWeekend(date) || from.weekendWidth > 0 || weekendWidth > 0) rendered.push(date);
    }
    setSlide({
      dates: rendered,
      targetKey: rangeKey(next, nextShowWeekends),
      from,
      to,
      duration: toggle ? 240 : Math.min(320, 140 + 40 * distance),
      anchor: toggle ? targetDates[0] : undefined,
      columnWidth: width / next.length,
    });
  };

  useLayoutEffect(() => {
    const track = trackRef.current;
    const viewport = viewportRef.current;
    if (!active || !track || !viewport) {
      position.current = null;
      if (track) track.style.transform = '';
      if (slide) setSlide(null);
      return;
    }
    const columns = Array.from(track.children) as HTMLDivElement[];
    const draw = (p: number) => {
      const { from, to, anchor, dates, columnWidth } = active;
      const weekendWidth = from.weekendWidth + (to.weekendWidth - from.weekendWidth) * p;
      const offset = anchor
        ? x(anchor, weekendWidth) + (from.x - x(anchor, from.weekendWidth)) * (1 - p)
          + (to.x - x(anchor, to.weekendWidth)) * p
        : from.x + (to.x - from.x) * p;
      position.current = { x: offset, weekendWidth };
      track.style.transform = `translateX(${(x(dates[0], weekendWidth) - offset) * columnWidth}px)`;
      columns.forEach((column, i) => {
        column.style.width = `${columnWidth * (isWeekend(dates[i]) ? weekendWidth : 1)}px`;
      });
    };
    draw(0);
    let start: number | undefined;
    const tick = (time: number) => {
      start ??= time;
      const p = Math.min(1, (time - start) / active.duration);
      draw(1 - (1 - p) ** 3);
      if (p < 1) frame.current = requestAnimationFrame(tick);
      else setSlide(null);
    };
    frame.current = requestAnimationFrame(tick);
    const width = viewport.clientWidth;
    const observer = new ResizeObserver(() => {
      if (viewport.clientWidth !== width) setSlide(null);
    });
    observer.observe(viewport);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMotionChange = () => { if (motion.matches) setSlide(null); };
    motion.addEventListener('change', onMotionChange);
    return () => {
      cancelAnimationFrame(frame.current);
      observer.disconnect();
      motion.removeEventListener('change', onMotionChange);
    };
  }, [active, slide]);

  const cancel = () => {
    cancelAnimationFrame(frame.current);
    setSlide(null);
  };

  return { dates, active, viewportRef, trackRef, begin, cancel };
}

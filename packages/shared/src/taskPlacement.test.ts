import { describe, expect, it } from 'vitest';
import { decodePlacementOnDay } from './taskPlacement.js';

describe('decodePlacementOnDay', () => {
  const day = '2026-12-09';
  const placement = { date: day, startHour: 0, duration: 24 };

  it('returns null for missing placements or placements on another day', () => {
    expect(decodePlacementOnDay(undefined, day)).toBeNull();
    expect(decodePlacementOnDay(null, day)).toBeNull();
    expect(decodePlacementOnDay({ ...placement, allDay: true }, '2026-12-10')).toBeNull();
  });

  it('recognizes a midnight-to-midnight span even without a flag', () => {
    expect(decodePlacementOnDay(placement, day)).toEqual({ ...placement, allDay: true });
    expect(decodePlacementOnDay({ ...placement, allDay: false }, day)?.allDay).toBe(true);
  });

  it('recognizes an explicitly all-day placement', () => {
    expect(decodePlacementOnDay({ ...placement, startHour: 9, duration: 1, allDay: true }, day)?.allDay).toBe(true);
  });

  it('keeps shorter and non-midnight starts timed', () => {
    expect(decodePlacementOnDay({ ...placement, duration: 23 }, day)?.allDay).toBe(false);
    expect(decodePlacementOnDay({ ...placement, startHour: 1 }, day)?.allDay).toBe(false);
  });
});

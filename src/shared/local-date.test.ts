import { expect, it } from 'vitest';
import { addDaysIso, addMinutesLocal, compareIso, todayIso } from './local-date.ts';

it('finds the local day across midnight in Paris', () => {
  const now = Date.parse('2026-06-30T22:30:00Z');
  expect(todayIso(now, 'Europe/Paris')).toBe('2026-07-01');
  expect(todayIso(now, 'UTC')).toBe('2026-06-30');
});

it('carries wall-clock dates over months, leap days and years', () => {
  expect(addDaysIso('2028-03-01', -1)).toBe('2028-02-29');
  expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
  expect(addMinutesLocal('2026-04-30', '23:45', 30)).toEqual({ date: '2026-05-01', time: '00:15' });
  expect(addMinutesLocal('2026-03-29', '01:30', 120)).toEqual({ date: '2026-03-29', time: '03:30' });
  expect(compareIso('2027-01-01', '2026-12-31')).toBe(1);
  expect(compareIso('2027-01-01', '2027-01-01')).toBe(0);
});

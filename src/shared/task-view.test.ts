import { expect, it } from 'vitest';
import { calendarStatus, effectiveDate, taskSections, visibleTasks } from './task-view.ts';
import { makeTask } from './test-helpers.ts';

const today = '2027-01-02';
const slot = { date: today, time: '10:00', durationMin: 60 };

it('hides deleted tasks and skips empty groups', () => {
  const deleted = makeTask('Supprimée', { deletedAt: 0 });
  expect(visibleTasks([deleted])).toEqual([]);
  expect(taskSections([deleted], today)).toEqual([]);
});

it('prioritises the planned date, then orders by day, time and creation', () => {
  const a = makeTask('Matin', { slot, dueDate: '2027-02-01' });
  const b = makeTask('Midi', { slot: { ...slot, time: '12:00' } });
  const c = makeTask('Journée', { dueDate: today });
  const d = makeTask('Retard', { dueDate: '2027-01-01' });
  const e = makeTask('Ensuite', { dueDate: '2027-01-03' });
  const f = makeTask('Après', { slot, createdAt: 2 });
  expect(effectiveDate(a)).toBe(today);
  expect(taskSections([f, b, d, e, c, a], today)).toEqual([
    { key: 'today', title: 'Aujourd’hui', rows: [d, c, a, f, b] },
    { key: 'upcoming', title: 'Prochainement', rows: [e] },
  ]);
});

it('puts newest undated tasks and newest completions first', () => {
  const a = makeTask('A');
  const b = makeTask('B', { createdAt: 5 });
  const c = makeTask('C', { done: true, doneAt: 2, slot });
  const d = makeTask('D', { done: true, doneAt: 3 });
  expect(taskSections([a, c, d, b], today)).toEqual([
    { key: 'someday', title: 'Sans date', rows: [b, a] },
    { key: 'done', title: 'Fait', rows: [d, c] },
  ]);
});

it('distinguishes calendar states including pending local changes', () => {
  const calendar = { id: 'c', name: 'Foyer', setBy: 'u1', setAt: 1 };
  const t = makeTask('Test', { slot });
  expect(calendarStatus(makeTask('Test'), calendar, false)).toBe('none');
  expect(calendarStatus(t, null, false)).toBe('noCalendar');
  expect(calendarStatus(t, calendar, true)).toBe('waiting');
  expect(calendarStatus({ ...t, calendarRev: 1 }, calendar, false)).toBe('waiting');
  expect(calendarStatus(t, calendar, false)).toBe('synced');
});

it('keeps scope when merging both collections in date order', () => {
  const shared = { ...makeTask('A', { dueDate: '2027-01-05' }), scope: 'household' as const };
  const personal = { ...makeTask('B', { dueDate: '2027-01-04' }), scope: 'personal' as const };
  const [section] = taskSections(visibleTasks([shared, personal]), today);
  expect(section!.rows.map((task) => task.scope)).toEqual(['personal', 'household']);
});

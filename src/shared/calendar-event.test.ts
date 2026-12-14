import { describe, expect, it } from 'vitest';
import { CALENDAR_SCOPES, eventBody, eventIdFor, INSERT_ONLY, needsSync, planSync } from './calendar-event.ts';
import { makeTask } from './test-helpers.ts';
import type { HouseholdCalendar } from './types.ts';

const ZONE = 'Europe/Paris';
const cal: HouseholdCalendar = { id: 'cal-a', name: 'Famille', setBy: 'u1', setAt: 1 };
const other: HouseholdCalendar = { id: 'cal-b', name: 'Autre', setBy: 'u1', setAt: 1 };
const timed = { date: '2026-12-20', time: '18:00', durationMin: 60 };

describe('eventIdFor', () => {
  it('uses only the characters Google allows, and is deterministic', () => {
    const id = eventIdFor('AbCdEfGhIjKlMnOpQrSt');
    expect(id).toMatch(/^[a-v0-9]{5,1024}$/);
    expect(eventIdFor('AbCdEfGhIjKlMnOpQrSt')).toBe(id);
  });

  it('does not collide for different tasks', () => {
    const ids = new Set(['a', 'b', 'ab', 'ba', 'aa', 'A', 'task1', 'task2', 'task10'].map(eventIdFor));
    expect(ids.size).toBe(9);
  });

  it('matches a known base32hex value', () => {
    expect(eventIdFor('foobar')).toBe('todo' + 'cpnmuoj1e8');
  });
});

describe('eventBody', () => {
  it('makes an all-day event ending the next day', () => {
    const body = eventBody(makeTask('Colis', { id: 't1', slot: { date: '2026-12-31', time: null, durationMin: 60 } }), ZONE);
    expect(body.start).toEqual({ date: '2026-12-31' });
    expect(body.end).toEqual({ date: '2027-01-01' });
    expect(body.extendedProperties.private.tmyTodoTaskId).toBe('t1');
  });

  it('makes a timed event, past midnight too', () => {
    const body = eventBody(makeTask('Soirée', { slot: { date: '2026-12-31', time: '23:30', durationMin: 120 } }), ZONE);
    expect(body.start).toEqual({ dateTime: '2026-12-31T23:30:00', timeZone: ZONE });
    expect(body.end).toEqual({ dateTime: '2027-01-01T01:30:00', timeZone: ZONE });
  });

  it('adds the place and the note, and a footer alone when there is no note', () => {
    const plain = eventBody(makeTask('A', { slot: timed }), ZONE);
    expect(plain.description).toBe('— tâche _todo');
    expect('location' in plain).toBe(false);
    const full = eventBody(makeTask('A', { slot: timed, note: 'Apporter la carte', place: 'Poste' }), ZONE);
    expect(full.description).toBe('Apporter la carte\n\n— tâche _todo');
    expect(full.location).toBe('Poste');
  });

  it('marks a done task with a tick, grey and free', () => {
    const open = eventBody(makeTask('A', { slot: timed }), ZONE);
    expect(open).toMatchObject({ summary: 'A', colorId: null, transparency: 'opaque', status: 'confirmed' });
    const done = eventBody(makeTask('A', { slot: timed, done: true }), ZONE);
    expect(done).toMatchObject({ summary: '✓ A', colorId: '8', transparency: 'transparent' });
  });

  it('refuses a task without a slot', () => {
    expect(() => eventBody(makeTask('A'), ZONE)).toThrow();
  });
});

it('asks for the two Calendar scopes and sets no reminder on insert', () => {
  expect(CALENDAR_SCOPES).toHaveLength(2);
  expect(INSERT_ONLY.reminders).toEqual({ useDefault: false, overrides: [] });
});

describe('needsSync', () => {
  it('waits for a revision ahead or a tombstone, never for a pending write or an Undo timer', () => {
    expect(needsSync(makeTask('A', { calendarRev: 1 }), false)).toBe(true);
    expect(needsSync(makeTask('A', { calendarRev: 1, calendarSyncedRev: 1 }), false)).toBe(false);
    expect(needsSync(makeTask('A', { calendarRev: 1 }), true)).toBe(false);
    expect(needsSync(makeTask('A', { deletedAt: 5 }), false)).toBe(true);
    expect(needsSync(makeTask('A', { deletedAt: 5, purgeAfter: 9 }), false)).toBe(false);
  });
});

describe('planSync', () => {
  const ref = { calendarId: 'cal-a', eventId: 'todoabc' };

  it('purges a tombstone with no agenda and no event', () => {
    expect(planSync(makeTask('A', { deletedAt: 5 }), null, ZONE)).toEqual({ kind: 'purge' });
  });

  it('removes the event of a tombstone, then purges', () => {
    expect(planSync(makeTask('A', { deletedAt: 5, calendarEvent: ref }), cal, ZONE)).toEqual({ kind: 'remove', target: ref, thenPurge: true });
    expect(planSync(makeTask('A', { deletedAt: 5, calendarEvent: ref }), null, ZONE)).toEqual({ kind: 'remove', target: ref, thenPurge: true });
  });

  it('removes the event it may have made without knowing it', () => {
    const task = makeTask('A', { id: 't1', deletedAt: 5, slot: timed });
    expect(planSync(task, cal, ZONE)).toEqual({ kind: 'remove', target: { calendarId: 'cal-a', eventId: eventIdFor('t1') }, thenPurge: true });
  });

  it('cannot act on a live task without an agenda', () => {
    expect(planSync(makeTask('A', { slot: timed, calendarRev: 1 }), null, ZONE)).toBeNull();
  });

  it('inserts a planned task with the deterministic id', () => {
    const task = makeTask('A', { id: 't1', slot: timed, calendarRev: 1 });
    const action = planSync(task, cal, ZONE);
    expect(action).toMatchObject({ kind: 'upsert', target: { calendarId: 'cal-a', eventId: eventIdFor('t1') }, removeOld: null });
  });

  it('keeps the event id it already has in this agenda', () => {
    const task = makeTask('A', { slot: timed, calendarRev: 2, calendarEvent: ref });
    expect(planSync(task, cal, ZONE)).toMatchObject({ kind: 'upsert', target: ref, removeOld: null });
  });

  it('moves the event when the agenda changed', () => {
    const task = makeTask('A', { id: 't1', slot: timed, calendarRev: 2, calendarEvent: ref });
    expect(planSync(task, other, ZONE)).toMatchObject({
      kind: 'upsert',
      target: { calendarId: 'cal-b', eventId: eventIdFor('t1') },
      removeOld: ref,
    });
  });

  it('removes the event of a task taken off the planning, keeping the task', () => {
    expect(planSync(makeTask('A', { calendarRev: 3, calendarEvent: ref }), cal, ZONE)).toEqual({ kind: 'remove', target: ref, thenPurge: false });
  });

  it('only marks a task synced when it has neither slot nor event', () => {
    expect(planSync(makeTask('A', { calendarRev: 1 }), cal, ZONE)).toEqual({ kind: 'markSynced' });
  });
});

it('targets the personal agenda and removes a previous household event', () => {
  const personal = { id: 'cal-p', name: 'Perso' };
  const task = makeTask('A', { slot: timed, calendarRev: 1 });
  const old = { calendarId: cal.id, eventId: eventIdFor(task.id) };
  expect(planSync(task, personal, ZONE)).toMatchObject({ kind: 'upsert', target: { calendarId: 'cal-p' }, removeOld: null });
  expect(planSync({ ...task, calendarEvent: old }, personal, ZONE)).toMatchObject({ kind: 'upsert', removeOld: old });
});

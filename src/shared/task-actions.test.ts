import { expect, it } from 'vitest';
import { clearableDone, deleteKind, doneWrite, editWrite, newTask, slotEquals, tombstoneWrite, undeleteWrite } from './task-actions.ts';
import { makeTask } from './test-helpers.ts';

const slot = { date: '2027-01-01', time: null, durationMin: 60 };
const calendar = { id: 'c', name: 'Foyer', setBy: 'u1', setAt: 1 };
const task = makeTask('Test');

it('starts open and optionally planned and claimed', () => {
  expect({ id: task.id, ...newTask({ title: ' Test ' }, 1, 'u1') }).toEqual(task);
  expect(newTask({ title: 'Test', place: ' Ici ', slot, claimedBy: 'u2' }, 2, 'u2')).toMatchObject({
    place: 'Ici', claimedBy: 'u2', claimedAt: 2, calendarRev: 1, calendarSyncedRev: 0, slot,
  });
});

it('patches just the changed fields and leaves the revision alone for a deadline', () => {
  const fields = { ...task, dueDate: slot.date };
  expect(editWrite(task, fields, 2, 'u2')).toEqual({ patch: { dueDate: slot.date, updatedAt: 2, updatedBy: 'u2' }, bumpRev: false });
  expect(editWrite(task, { ...task, title: ' Test ' }, 2, 'u2').patch).toEqual({});
  for (const change of [{ title: 'Autre' }, { place: 'Ici' }, { note: 'Texte' }, { slot }]) {
    expect(editWrite(task, { ...task, ...change }, 2, 'u2')).toEqual({ patch: { ...change, updatedAt: 2, updatedBy: 'u2' }, bumpRev: true });
  }
  // The form saves itself while the title is being retyped.
  expect(editWrite(task, { ...task, title: ' ', note: 'Texte' }, 2, 'u2').patch).toEqual({ note: 'Texte', updatedAt: 2, updatedBy: 'u2' });
  expect(slotEquals(slot, { ...slot })).toBe(true);
  expect(slotEquals(slot, null)).toBe(false);
  expect(slotEquals(slot, { ...slot, durationMin: 30 })).toBe(false);
  expect(slotEquals(slot, { ...slot, time: '10:00' })).toBe(false);
});

it('assigns and releases without a new revision, and leaves an unchanged claim alone', () => {
  expect(editWrite(task, { ...task, claimedBy: 'u2' }, 3, 'u1')).toEqual({ patch: { claimedBy: 'u2', claimedAt: 3, updatedAt: 3, updatedBy: 'u1' }, bumpRev: false });
  const claimed = { ...task, claimedBy: 'u2', claimedAt: 3 };
  expect(editWrite(claimed, { ...claimed, claimedBy: null }, 4, 'u1')).toEqual({ patch: { claimedBy: null, claimedAt: null, updatedAt: 4, updatedBy: 'u1' }, bumpRev: false });
  expect(editWrite(claimed, { ...claimed, title: 'Autre' }, 5, 'u1').patch).toEqual({ title: 'Autre', updatedAt: 5, updatedBy: 'u1' });
});

it('records and resets completion', () => {
  expect(doneWrite(true, 3, 'u2')).toMatchObject({ patch: { done: true, doneBy: 'u2', doneAt: 3 }, bumpRev: true });
  expect(doneWrite(false, 4, 'u1').patch).toMatchObject({ done: false, doneBy: null, doneAt: null });
});

it('retains task references when an event could exist', () => {
  expect(deleteKind({ ...task, slot }, { id: 'cal-p', name: 'Perso' })).toBe('tombstone');
  expect(deleteKind(task, calendar)).toBe('hard');
  expect(deleteKind({ ...task, slot }, null)).toBe('hard');
  expect(deleteKind({ ...task, slot }, calendar)).toBe('tombstone');
  expect(deleteKind({ ...task, calendarEvent: { calendarId: 'c', eventId: 'e' } }, null)).toBe('tombstone');
  expect(tombstoneWrite(5, 'u1')).toMatchObject({ patch: { deletedAt: 5 }, bumpRev: true });
  expect(undeleteWrite(6, 'u1')).toMatchObject({ patch: { deletedAt: null, purgeAfter: null }, bumpRev: true });
});

it('clears only visible completed tasks, waiting for sync only when an event is possible', () => {
  const done = makeTask('Fait', { done: true });
  const planned = makeTask('Prévu', { done: true, slot, calendarRev: 2 });
  const tasks = [task, done, planned, { ...done, deletedAt: 0 }, { ...planned, calendarEvent: { calendarId: 'c', eventId: 'e' } }];
  expect(clearableDone(tasks, null)).toEqual([done, planned]);
  expect(clearableDone(tasks, calendar)).toEqual([done]);
});

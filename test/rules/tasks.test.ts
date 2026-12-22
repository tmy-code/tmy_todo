import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, increment, setDoc, updateDoc } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

let env: RulesTestEnvironment;
const path = 'households/h1/tasks/t1';
const slot = { date: '2028-02-29', time: '23:59', durationMin: 60 };
const member = (uid = 'alice') => doc(env.authenticatedContext(uid).firestore(), path);

function validTask(over: Record<string, unknown> = {}) {
  return {
    title: 'Ranger', note: '', place: '', slot: null, dueDate: null,
    claimedBy: null, claimedAt: null, done: false, doneBy: null, doneAt: null,
    deletedAt: null, calendarRev: 0, calendarSyncedRev: 0, calendarEvent: null,
    createdAt: 1, createdBy: 'alice', updatedAt: 1, updatedBy: 'alice',
    ...over,
  };
}

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-tmy-todo', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});

afterAll(async () => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'households/h1'), { memberUids: ['alice', 'bob'] });
    await setDoc(doc(db, 'households/h2'), { memberUids: ['carol'] });
  });
});

it('allows member CRUD and atomic revision increments', async () => {
  const ref = member();
  await assertSucceeds(setDoc(ref, validTask({ slot, dueDate: '2027-01-31' })));
  await assertSucceeds(updateDoc(ref, { slot: { ...slot, time: null }, calendarRev: increment(1) }));
  expect((await assertSucceeds(getDoc(ref))).data()?.calendarRev).toBe(1);
  await assertSucceeds(getDocs(ref.parent));
  await assertSucceeds(deleteDoc(ref));
});

it('denies outsiders, other households and signed-out users', async () => {
  await setDoc(member(), validTask());
  for (const context of [env.authenticatedContext('carol'), env.authenticatedContext('other'), env.unauthenticatedContext()]) {
    const db = context.firestore();
    await assertFails(getDoc(doc(db, path)));
    await assertFails(getDocs(collection(db, 'households/h1/tasks')));
    await assertFails(setDoc(doc(db, 'households/h1/tasks/new'), validTask({ createdBy: 'carol' })));
    await assertFails(updateDoc(doc(db, path), { title: 'Test' }));
    await assertFails(deleteDoc(doc(db, path)));
  }
});

it('requires valid fields, timestamps and attribution', async () => {
  const ref = member();
  for (const bad of [
    { title: '' }, { title: 'a'.repeat(201) }, { note: 'a'.repeat(2001) }, { place: 'a'.repeat(201) }, { extra: 0 },
    { createdBy: 'bob' }, { updatedAt: 'now' }, { deletedAt: false }, { purgeAfter: 6 }, { deletedAt: 1, purgeAfter: 'soon' },
    { claimedBy: 'carol', claimedAt: 1 }, { claimedBy: 'unknown', claimedAt: 1 }, { claimedAt: 1 }, { claimedBy: 'alice' }, { claimedBy: 'bob' }, { done: true },
    { done: true, doneBy: 'bob', doneAt: 1 }, { doneBy: 'alice', doneAt: 1 }, { doneAt: 1 },
    { calendarEvent: { calendarId: 'c', eventId: 'e', extra: 1 } }, { calendarRev: '1' },
  ]) await assertFails(setDoc(ref, validTask(bad)));
  await setDoc(ref, validTask());
  await assertFails(updateDoc(ref, { createdAt: 2 }));
  await assertFails(updateDoc(ref, { createdBy: 'bob' }));
  await assertFails(updateDoc(ref, { note: deleteField() }));
});

it('rejects invalid planning and due dates', async () => {
  const ref = member();
  for (const date of ['tomorrow', '2027-02-29', '1900-02-29', '2027-04-31', '2027-13-15', '2027-01-00']) {
    await assertFails(setDoc(ref, validTask({ slot: { ...slot, date } })));
    await assertFails(setDoc(ref, validTask({ dueDate: date })));
  }
  for (const bad of [{ time: '24:00' }, { time: '12:60' }, { durationMin: 0 }, { durationMin: 2000 }, { extra: 0 }]) {
    await assertFails(setDoc(ref, validTask({ slot: { ...slot, ...bad } })));
  }
});

it('keeps the Undo timer with the deleting member when a delayed edit arrives', async () => {
  const a = member();
  const b = member('bob');
  await setDoc(a, validTask());
  await assertFails(updateDoc(b, { deletedAt: 3, purgeAfter: 6003, updatedBy: 'alice' }));
  await assertSucceeds(updateDoc(b, { deletedAt: 3, purgeAfter: 6003, updatedBy: 'bob' }));
  await assertFails(updateDoc(a, { place: 'Test', updatedAt: 4, updatedBy: 'alice' }));
  await assertSucceeds(updateDoc(b, { deletedAt: null, purgeAfter: null }));
  await assertSucceeds(updateDoc(a, { place: 'Test', updatedAt: 5, updatedBy: 'alice' }));
});

it('preserves the other member’s claim and completion through edits, deletion and Undo', async () => {
  const a = member();
  const b = member('bob');
  await setDoc(a, validTask());
  await assertSucceeds(updateDoc(a, { claimedBy: 'bob', claimedAt: 1 }));
  await assertSucceeds(updateDoc(a, { claimedBy: 'alice', claimedAt: 2, done: true, doneBy: 'alice', doneAt: 2 }));
  await assertSucceeds(updateDoc(b, { title: 'Test', updatedBy: 'bob' }));
  await assertSucceeds(updateDoc(b, { claimedAt: 3 }));
  await assertFails(updateDoc(b, { doneAt: 3 }));
  await assertSucceeds(updateDoc(b, { deletedAt: 3, purgeAfter: 6003 }));
  await assertSucceeds(updateDoc(b, { deletedAt: null, purgeAfter: null }));
  expect((await getDoc(a)).data()).toMatchObject({ createdBy: 'alice', claimedBy: 'alice', doneBy: 'alice' });
  await assertSucceeds(updateDoc(b, { claimedBy: 'bob', claimedAt: 4 }));
  await assertSucceeds(updateDoc(a, { claimedBy: null, claimedAt: null }));
  await assertSucceeds(updateDoc(b, { done: false, doneAt: null, doneBy: null }));
});

it('lets a member name another member, and keeps the claim of a former member', async () => {
  const a = member();
  await assertSucceeds(setDoc(a, validTask({ claimedBy: 'bob', claimedAt: 1 })));
  await assertFails(updateDoc(a, { claimedBy: 'carol', claimedAt: 2 }));
  await assertFails(updateDoc(a, { done: true, doneBy: 'bob', doneAt: 2 }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'households/h1'), { memberUids: ['alice'] });
  });
  await assertSucceeds(updateDoc(a, { title: 'Test' }));
  await assertFails(updateDoc(a, { claimedAt: 3 }));
  await assertSucceeds(updateDoc(a, { claimedBy: null, claimedAt: null }));
  await assertFails(updateDoc(a, { claimedBy: 'bob', claimedAt: 4 }));
});

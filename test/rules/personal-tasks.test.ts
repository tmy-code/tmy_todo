import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, increment, setDoc, updateDoc } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

let env: RulesTestEnvironment;
const path = 'users/alice/tasks/t1';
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
    await setDoc(doc(db, 'users/alice'), { householdId: 'h1' });
    await setDoc(doc(db, 'users/bob'), { householdId: 'h1' });
    await setDoc(doc(db, 'households/h1'), { memberUids: ['alice', 'bob'] });
    await setDoc(doc(db, 'households/h2'), { memberUids: ['carol'] });
  });
});

it('allows owner CRUD and atomic revision increments', async () => {
  const ref = member();
  await assertSucceeds(setDoc(ref, validTask({ slot, dueDate: '2027-01-31' })));
  await assertSucceeds(updateDoc(ref, { slot: { ...slot, time: null }, calendarRev: increment(1) }));
  expect((await assertSucceeds(getDoc(ref))).data()?.calendarRev).toBe(1);
  await assertSucceeds(getDocs(ref.parent));
  await assertSucceeds(deleteDoc(ref));
});

it('denies access even to another member of the same household', async () => {
  await setDoc(member(), validTask());
  for (const uid of ['bob', 'carol', 'other', null]) {
    const db = (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();
    const ref = doc(db, path);
    await assertFails(getDoc(ref));
    await assertFails(getDocs(ref.parent));
    await assertFails(setDoc(doc(db, 'users/alice/tasks/new'), validTask({ createdBy: uid, updatedBy: uid })));
    await assertFails(updateDoc(ref, { title: 'Test' }));
    await assertFails(deleteDoc(ref));
  }
  const alice = env.authenticatedContext('alice').firestore();
  await assertFails(setDoc(doc(alice, 'users/bob/tasks/new'), validTask()));
});

it('validates personal tasks like shared tasks', async () => {
  const ref = member();
  for (const bad of [
    { title: '' }, { scope: 'personal' }, { createdBy: 'bob' }, { claimedBy: 'bob', claimedAt: 1 }, { purgeAfter: 6 },
  ]) await assertFails(setDoc(ref, validTask(bad)));
});

it('keeps the shared collection readable by the other member', async () => {
  await setDoc(member(), validTask());
  await assertSucceeds(getDocs(collection(env.authenticatedContext('bob').firestore(), 'households/h1/tasks')));
});

it('allows only the owner to set or clear a valid agenda and supports legacy writes', async () => {
  const user = doc(env.authenticatedContext('alice').firestore(), 'users/alice');
  const personalCalendar = { id: 'cal-p', name: 'Perso', setAt: 1 };
  await assertSucceeds(updateDoc(user, { personalCalendar }));
  const other = doc(env.authenticatedContext('bob').firestore(), 'users/alice');
  await assertFails(getDoc(other));
  await assertFails(updateDoc(other, { personalCalendar }));
  await assertSucceeds(updateDoc(user, { personalCalendar: null }));
  for (const bad of [{ extra: 0 }, { id: '' }, { id: 'a'.repeat(301) }, { name: 'a'.repeat(201) }, { setAt: '1' }]) {
    await assertFails(updateDoc(user, { personalCalendar: { ...personalCalendar, ...bad } }));
  }
  await assertSucceeds(setDoc(user, { householdId: 'h1' }));
});

it('accepts notification switches and tokens, private to their owner, and keeps them through older writes', async () => {
  const user = doc(env.authenticatedContext('alice').firestore(), 'users/alice');
  const notify = { tasks: false, shopping: true };
  const pushTokens = Array.from({ length: 10 }, (_, n) => `token-${n}`);
  await assertSucceeds(updateDoc(user, { notify, pushTokens }));
  await assertSucceeds(updateDoc(user, { notify: { tasks: true } }));
  await assertSucceeds(updateDoc(user, { notify: {} }));
  await assertSucceeds(updateDoc(user, { notify }));
  for (const bad of [
    { pushTokens: [...pushTokens, 'token-10'] }, { pushTokens: 'token' }, { notify: { tasks: true, extra: true } },
    { notify: { shopping: 'yes' } }, { notify: true },
  ]) await assertFails(updateDoc(user, bad));
  const other = doc(env.authenticatedContext('bob').firestore(), 'users/alice');
  await assertFails(getDoc(other));
  await assertFails(updateDoc(other, { notify }));
  await assertFails(updateDoc(other, { pushTokens: [] }));
  await assertSucceeds(updateDoc(user, { personalCalendar: { id: 'cal-p', name: 'Perso', setAt: 1 } }));
  expect((await getDoc(user)).data()).toMatchObject({ notify, pushTokens });
  await assertSucceeds(setDoc(user, { householdId: 'h1' }));
});

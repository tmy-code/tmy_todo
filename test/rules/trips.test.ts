import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env: RulesTestEnvironment;
const line = (n: number) => ({ itemId: `i${n}`, name: 'Brioche test', refId: null, barcode: '4000000000000' });
const trip = { date: 1000, shopId: 's1', finishedBy: 'alice', lines: [line(1)] };
const fs = (uid: string | null) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();
const tripDoc = (uid: string | null, id = 't1') => doc(fs(uid), `households/h1/trips/${id}`);

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-tmy-todo', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});

afterAll(async () => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'households/h1'), { memberUids: ['alice'] });
    await setDoc(doc(ctx.firestore(), 'households/h2'), { memberUids: ['carol'] });
  });
});

async function seed(): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), 'households/h1/trips/t1'), trip));
}

describe('trips', () => {
  it('lets a member create a trip, with or without a shop', async () => {
    await assertSucceeds(setDoc(tripDoc('alice'), trip));
    await assertSucceeds(setDoc(tripDoc('alice', 't2'), { ...trip, shopId: null }));
  });

  it('accepts 200 lines and refuses 201', async () => {
    await assertSucceeds(setDoc(tripDoc('alice'), { ...trip, lines: Array.from({ length: 200 }, (_, i) => line(i)) }));
    await assertFails(setDoc(tripDoc('alice', 't2'), { ...trip, lines: Array.from({ length: 201 }, (_, i) => line(i)) }));
  });

  it('refuses an extra key, a text date and a finishedBy other than the user', async () => {
    await assertFails(setDoc(tripDoc('alice'), { ...trip, extra: 1 }));
    await assertFails(setDoc(tripDoc('alice'), { ...trip, date: '1000' }));
    await assertFails(setDoc(tripDoc('alice'), { ...trip, finishedBy: 'bob' }));
  });

  it('lets a member update the lines only', async () => {
    await seed();
    await assertSucceeds(updateDoc(tripDoc('alice'), { lines: [{ ...line(1), refId: 'r1' }] }));
    await assertFails(updateDoc(tripDoc('alice'), { date: 2000 }));
    await assertFails(updateDoc(tripDoc('alice'), { finishedBy: 'bob' }));
  });

  it('lets a member read, list and delete', async () => {
    await seed();
    await assertSucceeds(getDoc(tripDoc('alice')));
    await assertSucceeds(getDocs(collection(fs('alice'), 'households/h1/trips')));
    await assertSucceeds(deleteDoc(tripDoc('alice')));
  });

  it('refuses a non-member and an unauthenticated user everything', async () => {
    await seed();
    for (const uid of ['carol', null]) {
      await assertFails(getDoc(tripDoc(uid)));
      await assertFails(getDocs(collection(fs(uid), 'households/h1/trips')));
      await assertFails(setDoc(tripDoc(uid, 't2'), trip));
      await assertFails(updateDoc(tripDoc(uid), { lines: [] }));
      await assertFails(deleteDoc(tripDoc(uid)));
    }
  });

  it('accepts an item and a trip written in one batch by a member', async () => {
    const db = fs('alice');
    const batch = writeBatch(db);
    batch.set(doc(db, 'households/h1/items/i1'), { name: 'Brioche test', shopIds: [], thumb: null });
    batch.set(doc(db, 'households/h1/trips/t1'), trip);
    await assertSucceeds(batch.commit());
  });
});

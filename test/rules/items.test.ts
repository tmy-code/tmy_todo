import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { arrayUnion, doc, setDoc, updateDoc } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env: RulesTestEnvironment;
const path = 'households/h1/items/i1';
const base = { name: 'Brioche test', shopIds: [], thumb: null };
const ref = (n: number) => ({ id: `r${n}`, name: 'Marque Exemple 500 g', barcode: '4000000000000', opinion: null, purchases: [], createdAt: 1 });
const member = () => doc(env.authenticatedContext('alice').firestore(), path);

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

describe('items: categories and product references', () => {
  it('accepts an old-style item, a category and the new fields within their limits', async () => {
    await assertSucceeds(setDoc(member(), base));
    await assertSucceeds(setDoc(member(), { ...base, kind: 'category' }));
    await assertSucceeds(setDoc(member(), { ...base, kind: 'article', categoryIds: Array.from({ length: 20 }, (_, i) => `c${i}`) }));
    await assertSucceeds(setDoc(member(), { ...base, refs: Array.from({ length: 10 }, (_, i) => ref(i)) }));
    await assertSucceeds(setDoc(member(), { ...base, checkedRefId: null }));
    await assertSucceeds(setDoc(member(), { ...base, checkedRefId: 'r1' }));
    await assertSucceeds(setDoc(member(), { ...base, wantedRefId: null }));
    await assertSucceeds(setDoc(member(), { ...base, wantedRefId: 'r1' }));
  });

  it('accepts arrayUnion on categoryIds of an existing item', async () => {
    await setDoc(member(), base);
    await assertSucceeds(updateDoc(member(), { categoryIds: arrayUnion('c1') }));
    await assertSucceeds(updateDoc(member(), { categoryIds: arrayUnion('c2') }));
  });

  it('refuses a wrong kind, too many ids or references, and a bad checkedRefId or wantedRefId', async () => {
    for (const bad of [
      { kind: 'other' },
      { categoryIds: Array.from({ length: 21 }, (_, i) => `c${i}`) },
      { categoryIds: 'c1' },
      { refs: Array.from({ length: 11 }, (_, i) => ref(i)) },
      { refs: 'x' },
      { checkedRefId: 5 },
      { checkedRefId: 'a'.repeat(129) },
      { wantedRefId: 5 },
      { wantedRefId: 'a'.repeat(129) },
    ]) await assertFails(setDoc(member(), { ...base, ...bad }));
  });

  it('refuses any write by a non-member', async () => {
    const outsider = doc(env.authenticatedContext('carol').firestore(), path);
    await assertFails(setDoc(outsider, { ...base, kind: 'category' }));
    await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), path), base));
    await setDoc(member(), base);
    await assertFails(updateDoc(outsider, { categoryIds: arrayUnion('c1') }));
  });
});

import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { arrayUnion, collection, deleteDoc, deleteField, doc, getDoc, getDocs, limit, query, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

let env: RulesTestEnvironment;

const household = {
  name: 'Notre foyer',
  memberUids: ['alice'],
  memberNames: { alice: 'Alice' },
  invitedEmails: ['bob@example.com'],
  createdAt: 1,
  createdBy: 'alice',
  schemaVersion: 1,
};

const item = { name: 'Lait', shopIds: [], thumb: null };

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-tmy-todo', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'households/h1'), household);
    await setDoc(doc(db, 'households/h1/items/i1'), item);
    await setDoc(doc(db, 'households/h1/aisles/a0'), { name: 'Ancien rayon' });
    await setDoc(doc(db, 'households/h2'), { ...household, memberUids: ['carol'], invitedEmails: [], createdBy: 'carol' });
    await setDoc(doc(db, 'households/h2/items/i2'), item);
  });
});

const alice = () => env.authenticatedContext('alice', { email: 'alice@example.com', email_verified: true }).firestore();
const bob = () => env.authenticatedContext('bob', { email: 'bob@example.com', email_verified: true }).firestore();
const mallory = () => env.authenticatedContext('mallory', { email: 'mallory@example.com', email_verified: true }).firestore();
const anonymous = () => env.unauthenticatedContext().firestore();

describe('a non-member', () => {
  it('cannot read or write a household or its subcollections', async () => {
    const db = mallory();
    await assertFails(getDoc(doc(db, 'households/h1')));
    await assertFails(getDoc(doc(db, 'households/h1/items/i1')));
    await assertFails(getDocs(collection(db, 'households/h1/items')));
    await assertFails(getDocs(collection(db, 'households/h1/aisles')));
    await assertFails(setDoc(doc(db, 'households/h1/items/new'), item));
    await assertFails(updateDoc(doc(db, 'households/h1'), { name: 'Pirate' }));
    await assertFails(updateDoc(doc(db, 'households/h1'), { memberUids: ['alice', 'mallory'] }));
  });

  it('cannot do anything when signed out', async () => {
    await assertFails(getDoc(doc(anonymous(), 'households/h1')));
    await assertFails(setDoc(doc(anonymous(), 'households/h1/items/x'), item));
  });
});

describe('a member', () => {
  it('reads and writes the household data', async () => {
    const db = alice();
    await assertSucceeds(getDoc(doc(db, 'households/h1')));
    await assertSucceeds(getDocs(collection(db, 'households/h1/items')));
    await assertSucceeds(setDoc(doc(db, 'households/h1/items/new'), item));
    await assertSucceeds(updateDoc(doc(db, 'households/h1/items/i1'), { name: 'Lait entier' }));
    await assertSucceeds(setDoc(doc(db, 'households/h1/shops/s1'), { name: 'Leclerc' }));
  });

  it('can still read and delete the legacy household-wide rayons, but not write them', async () => {
    const db = alice();
    await assertSucceeds(getDocs(collection(db, 'households/h1/aisles')));
    await assertFails(setDoc(doc(db, 'households/h1/aisles/a1'), { name: 'Frais' }));
    await assertFails(updateDoc(doc(db, 'households/h1/aisles/a0'), { name: 'Autre' }));
    await assertSucceeds(deleteDoc(doc(db, 'households/h1/aisles/a0')));
  });

  it("accepts a shop's rayons: a list of at most 60, or none", async () => {
    const db = alice();
    await assertSucceeds(setDoc(doc(db, 'households/h1/shops/s1'), { name: 'Leclerc', aisles: [{ id: 'r1', name: 'Frais' }] }));
    await assertSucceeds(setDoc(doc(db, 'households/h1/shops/s2'), { name: 'Picard' }));
    const sixty = Array.from({ length: 60 }, (_, i) => ({ id: `r${i}`, name: `Rayon ${i}` }));
    await assertSucceeds(setDoc(doc(db, 'households/h1/shops/s3'), { name: 'Max', aisles: sixty }));
    await assertFails(setDoc(doc(db, 'households/h1/shops/s4'), { name: 'Trop', aisles: [...sixty, { id: 'r60', name: 'Un de trop' }] }));
    await assertFails(setDoc(doc(db, 'households/h1/shops/s5'), { name: 'Faux', aisles: 'x' }));
  });

  it("accepts an article's rayon per shop: a map of at most 50", async () => {
    const db = alice();
    await assertSucceeds(setDoc(doc(db, 'households/h1/items/r1'), { ...item, aisleByShop: { s1: 'r1' } }));
    await assertSucceeds(setDoc(doc(db, 'households/h1/items/r2'), item));
    const fifty = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`s${i}`, 'r1']));
    await assertSucceeds(setDoc(doc(db, 'households/h1/items/r3'), { ...item, aisleByShop: fifty }));
    await assertFails(setDoc(doc(db, 'households/h1/items/r4'), { ...item, aisleByShop: { ...fifty, s50: 'r1' } }));
    await assertFails(setDoc(doc(db, 'households/h1/items/r5'), { ...item, aisleByShop: 'x' }));
  });

  it('can rename the household and edit invitations', async () => {
    const db = alice();
    await assertSucceeds(updateDoc(doc(db, 'households/h1'), { name: 'Chez nous' }));
    await assertSucceeds(updateDoc(doc(db, 'households/h1'), { invitedEmails: arrayUnion('sandra@example.com') }));
  });

  it('can change the first name of a member', async () => {
    await assertSucceeds(updateDoc(doc(alice(), 'households/h1'), { 'memberNames.alice': 'Ali' }));
  });

  it('can add and remove people without an account, at most ten', async () => {
    const db = alice();
    await assertSucceeds(updateDoc(doc(db, 'households/h1'), { 'otherNames.p1': 'Léo' }));
    await assertSucceeds(updateDoc(doc(db, 'households/h1'), { 'otherNames.p1': deleteField() }));
    const eleven = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`p${i}`, 'Léo']));
    await assertFails(updateDoc(doc(db, 'households/h1'), { otherNames: eleven }));
    await assertFails(updateDoc(doc(db, 'households/h1'), { otherNames: 'Léo' }));
  });

  describe('the product catalogue', () => {
    const entry = { name: 'Marque Exemple 500 g', at: 1 };
    const map = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [String(4000000000000 + i), entry]));

    it('lets a member set, overwrite and remove an entry', async () => {
      const db = alice();
      await assertSucceeds(updateDoc(doc(db, 'households/h1'), { 'products.3000000000001': entry }));
      await assertSucceeds(updateDoc(doc(db, 'households/h1'), { 'products.3000000000001': { name: 'Autre nom', at: 2 } }));
      await assertSucceeds(updateDoc(doc(db, 'households/h1'), { 'products.3000000000001': deleteField() }));
    });

    it('accepts an eviction and an add in one patch', async () => {
      const db = alice();
      await assertSucceeds(updateDoc(doc(db, 'households/h1'), { 'products.3000000000001': entry }));
      await assertSucceeds(updateDoc(doc(db, 'households/h1'), { 'products.3000000000002': entry, 'products.3000000000001': deleteField() }));
    });

    it('refuses a products field that is not a map, or more than 600 entries', async () => {
      const db = alice();
      await assertFails(updateDoc(doc(db, 'households/h1'), { products: 'x' }));
      await assertSucceeds(updateDoc(doc(db, 'households/h1'), { products: map(600) }));
      await assertFails(updateDoc(doc(db, 'households/h1'), { products: map(601) }));
    });

    it('is closed to a non-member and to an invited user joining', async () => {
      await assertFails(updateDoc(doc(mallory(), 'households/h1'), { 'products.3000000000001': entry }));
      await assertFails(
        updateDoc(doc(bob(), 'households/h1'), {
          memberUids: ['alice', 'bob'],
          invitedEmails: [],
          'memberNames.bob': 'Bob',
          'products.3000000000001': entry,
        }),
      );
    });
  });

  it('marks an article for someone, or for everyone', async () => {
    const db = alice();
    await assertSucceeds(updateDoc(doc(db, 'households/h1/items/i1'), { forWhom: 'p1' }));
    await assertSucceeds(updateDoc(doc(db, 'households/h1/items/i1'), { forWhom: null }));
    await assertFails(updateDoc(doc(db, 'households/h1/items/i1'), { forWhom: 3 }));
    await assertFails(updateDoc(doc(db, 'households/h1/items/i1'), { forWhom: 'x'.repeat(129) }));
  });

  it('cannot change the member list, nor invite more than five people', async () => {
    const db = alice();
    await assertFails(updateDoc(doc(db, 'households/h1'), { memberUids: ['alice', 'mallory'] }));
    await assertFails(updateDoc(doc(db, 'households/h1'), { invitedEmails: ['a@x.fr', 'b@x.fr', 'c@x.fr', 'd@x.fr', 'e@x.fr', 'f@x.fr'] }));
    await assertFails(updateDoc(doc(db, 'households/h1'), { createdBy: 'mallory' }));
  });

  it('cannot delete the household', async () => {
    await assertFails(deleteDoc(doc(alice(), 'households/h1')));
  });

  it('can delete an item', async () => {
    await assertSucceeds(deleteDoc(doc(alice(), 'households/h1/items/i1')));
  });

  it('cannot write an unknown subcollection', async () => {
    await assertFails(setDoc(doc(alice(), 'households/h1/secrets/s'), { a: 1 }));
    await assertFails(getDoc(doc(alice(), 'households/h1/secrets/s')));
  });

  it('is refused an item with no name, a long name, too many shops or a big thumbnail', async () => {
    const db = alice();
    await assertFails(setDoc(doc(db, 'households/h1/items/bad'), { ...item, name: '' }));
    await assertFails(setDoc(doc(db, 'households/h1/items/bad'), { ...item, name: 'x'.repeat(81) }));
    await assertFails(setDoc(doc(db, 'households/h1/items/bad'), { ...item, shopIds: Array.from({ length: 21 }, (_, i) => `s${i}`) }));
    await assertFails(setDoc(doc(db, 'households/h1/items/bad'), { ...item, thumb: 'x'.repeat(16001) }));
    await assertSucceeds(setDoc(doc(db, 'households/h1/items/ok'), { ...item, thumb: 'x'.repeat(16000) }));
  });

  it('is refused a photo over 300 000 characters', async () => {
    const db = alice();
    await assertFails(setDoc(doc(db, 'households/h1/photos/i1'), { version: 1, data: 'x'.repeat(300001) }));
    await assertSucceeds(setDoc(doc(db, 'households/h1/photos/i1'), { version: 1, data: 'x'.repeat(300000) }));
  });
});

describe('household calendar', () => {
  const calendar = { id: 'fake-id', name: 'Foyer', setBy: 'alice', setAt: 1 };

  it('lets members choose, change and clear it and still accepts v1 updates', async () => {
    const ref = doc(alice(), 'households/h1');
    await assertSucceeds(updateDoc(ref, { calendar }));
    await assertSucceeds(updateDoc(ref, { calendar: { ...calendar, id: 'other' } }));
    await assertSucceeds(updateDoc(ref, { name: 'Maison', invitedEmails: [], memberNames: { alice: 'A' } }));
    await assertSucceeds(updateDoc(ref, { calendar: null }));
  });

  it('rejects malformed calendars, non-members and changes during an invitation join', async () => {
    const ref = doc(alice(), 'households/h1');
    for (const bad of [{ extra: true }, { id: 'x'.repeat(301) }, { id: '' }, { name: 'x'.repeat(201) }, { setAt: null }]) {
      await assertFails(updateDoc(ref, { calendar: { ...calendar, ...bad } }));
    }
    await assertFails(updateDoc(doc(mallory(), 'households/h1'), { calendar }));
    await assertFails(updateDoc(doc(bob(), 'households/h1'), { memberUids: ['alice', 'bob'], invitedEmails: [], calendar }));
  });
});

describe('creating a household', () => {
  it('works with oneself as the only member, with its first shops in the same batch', async () => {
    const db = mallory();
    const batch = writeBatch(db);
    batch.set(doc(db, 'households/new'), { ...household, memberUids: ['mallory'], invitedEmails: [], createdBy: 'mallory', memberNames: { mallory: 'M' } });
    batch.set(doc(db, 'users/mallory'), { householdId: 'new' });
    for (let i = 0; i < 4; i++) batch.set(doc(db, `households/new/shops/s${i}`), { name: `Magasin ${i}`, aisles: [] });
    await assertSucceeds(batch.commit());
  });

  it('is refused when the batch also writes legacy rayons', async () => {
    const db = mallory();
    const batch = writeBatch(db);
    batch.set(doc(db, 'households/new'), { ...household, memberUids: ['mallory'], invitedEmails: [], createdBy: 'mallory', memberNames: { mallory: 'M' } });
    batch.set(doc(db, 'users/mallory'), { householdId: 'new' });
    for (let i = 0; i < 13; i++) batch.set(doc(db, `households/new/aisles/a${i}`), { name: `Rayon ${i}` });
    await assertFails(batch.commit());
  });

  it('is refused when someone else is a member, or the creator is another person', async () => {
    const db = mallory();
    await assertFails(setDoc(doc(db, 'households/n1'), { ...household, memberUids: ['mallory', 'alice'], createdBy: 'mallory' }));
    await assertFails(setDoc(doc(db, 'households/n2'), { ...household, memberUids: ['mallory'], createdBy: 'alice' }));
    await assertFails(setDoc(doc(db, 'households/n3'), { ...household, memberUids: ['mallory'], createdBy: 'mallory', extra: true }));
  });
});

describe('an invited person', () => {
  it('finds the household with the invitation query', async () => {
    const found = await assertSucceeds(getDocs(query(collection(bob(), 'households'), where('invitedEmails', 'array-contains', 'bob@example.com'), limit(1))));
    expect(found.docs.map((d) => d.id)).toEqual(['h1']);
  });

  it('cannot run the query for someone else address', async () => {
    await assertFails(getDocs(query(collection(mallory(), 'households'), where('invitedEmails', 'array-contains', 'bob@example.com'), limit(1))));
  });

  it('can read the household but not its items before joining', async () => {
    await assertSucceeds(getDoc(doc(bob(), 'households/h1')));
    await assertFails(getDoc(doc(bob(), 'households/h1/items/i1')));
  });

  it('joins by appending itself and removing its own invitation', async () => {
    await assertSucceeds(updateDoc(doc(bob(), 'households/h1'), { memberUids: ['alice', 'bob'], invitedEmails: [], memberNames: { alice: 'Alice', bob: 'Bob' } }));
    await assertSucceeds(getDoc(doc(bob(), 'households/h1/items/i1')));
  });

  it('cannot join without consuming the invitation, nor add others, nor rename', async () => {
    const ref = doc(bob(), 'households/h1');
    await assertFails(updateDoc(ref, { memberUids: ['alice', 'bob'] }));
    await assertFails(updateDoc(ref, { memberUids: ['alice', 'bob', 'eve'], invitedEmails: [] }));
    await assertFails(updateDoc(ref, { memberUids: ['bob'], invitedEmails: [] }));
    await assertFails(updateDoc(ref, { memberUids: ['alice', 'bob'], invitedEmails: [], name: 'À moi' }));
  });

  it('cannot join with an unverified email', async () => {
    const unverified = env.authenticatedContext('bob', { email: 'bob@example.com', email_verified: false }).firestore();
    await assertFails(getDoc(doc(unverified, 'households/h1')));
    await assertFails(updateDoc(doc(unverified, 'households/h1'), { memberUids: ['alice', 'bob'], invitedEmails: [] }));
  });
});

describe('users', () => {
  it('reads and writes only its own record', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice'), { householdId: 'h1' }));
    await assertSucceeds(getDoc(doc(alice(), 'users/alice')));
    await assertFails(getDoc(doc(alice(), 'users/bob')));
    await assertFails(setDoc(doc(alice(), 'users/bob'), { householdId: 'h1' }));
    await assertFails(setDoc(doc(alice(), 'users/alice'), { householdId: 'h1', admin: true }));
  });

  it('denies every other path', async () => {
    await assertFails(setDoc(doc(alice(), 'other/x'), { a: 1 }));
    await assertFails(getDoc(doc(alice(), 'other/x')));
  });
});

import { arrayRemove, arrayUnion, collection, deleteField, doc, getDoc, getDocs, limit, query, runTransaction, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { getDataState, reportWriteError, writeContext } from './data.ts';
import { db } from './firebase.ts';
import { cataloguePatch } from '../shared/product-catalogue.ts';
import { seedDocs } from '../shared/seed.ts';
import { bumpOpenPlannedTasks } from './task-data.ts';
import type { AgendaRef, Household, HouseholdCalendar, NotifyPrefs } from '../shared/types.ts';

export const HOUSEHOLD_KEY = 'tmy_todo.householdId';

export type HouseholdLookup =
  | { kind: 'member'; householdId: string }
  | { kind: 'invited'; householdId: string; name: string; inviter: string }
  | { kind: 'none' };

/** What the cache remembers is "uid:householdId", so another account never inherits it. */
function cachedFor(uid: string): string | null {
  const saved = localStorage.getItem(HOUSEHOLD_KEY);
  return saved && saved.startsWith(`${uid}:`) ? saved.slice(uid.length + 1) : null;
}

function remember(uid: string, hid: string): void {
  localStorage.setItem(HOUSEHOLD_KEY, `${uid}:${hid}`);
}

function firstName(displayName: string, email: string): string {
  const name = displayName.trim().split(/\s+/)[0];
  return name ? name : email.split('@')[0] || 'Moi';
}

/** Finds the user's household: the saved one, then the user's own record, then an invitation sent to their email. */
export async function findHousehold(uid: string, email: string): Promise<HouseholdLookup> {
  const saved = cachedFor(uid);
  if (saved) return { kind: 'member', householdId: saved };
  try {
    const own = await getDoc(doc(db, 'users', uid));
    if (own.exists()) {
      const hid = (own.data() as { householdId: string }).householdId;
      remember(uid, hid);
      return { kind: 'member', householdId: hid };
    }
    const found = await getDocs(query(collection(db, 'households'), where('invitedEmails', 'array-contains', email.toLowerCase()), limit(1)));
    const first = found.docs[0];
    if (!first) return { kind: 'none' };
    const data = first.data() as Household;
    const inviterUid = data.createdBy;
    return { kind: 'invited', householdId: first.id, name: data.name, inviter: data.memberNames[inviterUid] ?? data.name };
  } catch {
    // Nothing saved and the server cannot be reached: the screen asks to retry once online.
    throw new Error('offline');
  }
}

/** Creates the household with its seed shops. Online only (like sign-in): it resolves once the server has the
 *  household, so the live listeners never start before the security rules can see it (they would fail with permission-denied). */
export async function createHousehold(uid: string, displayName: string): Promise<string> {
  const now = Date.now();
  const hid = doc(collection(db, 'households')).id;
  const { shops } = seedDocs(now, () => doc(collection(db, 'households', hid, 'shops')).id);
  const household: Household = {
    name: 'Notre foyer',
    memberUids: [uid],
    memberNames: { [uid]: firstName(displayName, '') },
    invitedEmails: [],
    createdAt: now,
    createdBy: uid,
    schemaVersion: 1,
  };
  const batch = writeBatch(db);
  batch.set(doc(db, 'households', hid), household);
  batch.set(doc(db, 'users', uid), { householdId: hid });
  for (const { id, ...shop } of shops) batch.set(doc(db, 'households', hid, 'shops', id), shop);
  await batch.commit();
  remember(uid, hid);
  return hid;
}

/** Joins an invited household. Needs the connection: the invitation is checked and consumed in a transaction. */
export async function joinHousehold(hid: string, uid: string, email: string, displayName: string): Promise<void> {
  const ref = doc(db, 'households', hid);
  const mail = email.toLowerCase();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.data() as Household;
    tx.update(ref, {
      memberUids: [...data.memberUids, uid],
      invitedEmails: data.invitedEmails.filter((e) => e !== mail),
      memberNames: { ...data.memberNames, [uid]: firstName(displayName, mail) },
    });
  });
  await setDoc(doc(db, 'users', uid), { householdId: hid });
  remember(uid, hid);
}

/** Invites a partner by email: they find the household when they sign in with that address. */
export function inviteEmail(hid: string, email: string): void {
  updateDoc(doc(db, 'households', hid), { invitedEmails: arrayUnion(email.trim().toLowerCase()) }).catch(reportWriteError);
}

export function cancelInvite(hid: string, email: string): void {
  updateDoc(doc(db, 'households', hid), { invitedEmails: arrayRemove(email.toLowerCase()) }).catch(reportWriteError);
}

/** Adds a person without an account (a child…), who can then be chosen in "Pour qui". */
export function addOtherPerson(hid: string, name: string): void {
  const id = doc(collection(db, 'households', hid, 'items')).id;
  updateDoc(doc(db, 'households', hid), { [`otherNames.${id}`]: name.trim() }).catch(reportWriteError);
}

/** Removes that person; their articles then show as for everyone. */
export function removeOtherPerson(hid: string, id: string): void {
  updateDoc(doc(db, 'households', hid), { [`otherNames.${id}`]: deleteField() }).catch(reportWriteError);
}

/** Changes how a member's first name is shown on both phones (it starts from their Google account). */
export function renameMember(hid: string, uid: string, name: string): void {
  updateDoc(doc(db, 'households', hid), { [`memberNames.${uid}`]: name.trim() }).catch(reportWriteError);
}

/** Chooses (or, with null, forgets) the household's Google agenda, then moves the open planned tasks to it (ADR 0006). */
export function setHouseholdCalendar(hid: string, cal: Omit<HouseholdCalendar, 'setBy' | 'setAt'> | null): void {
  const calendar: HouseholdCalendar | null = cal ? { id: cal.id, name: cal.name, setBy: writeContext().uid, setAt: Date.now() } : null;
  updateDoc(doc(db, 'households', hid), { calendar }).catch(reportWriteError);
  if (calendar) bumpOpenPlannedTasks('household');
}

export function setPersonalCalendar(cal: AgendaRef | null): void {
  const { uid } = writeContext();
  const personalCalendar = cal ? { id: cal.id, name: cal.name, setAt: Date.now() } : null;
  updateDoc(doc(db, 'users', uid), { personalCalendar }).catch(reportWriteError);
  if (cal) bumpOpenPlannedTasks('personal');
}

export function setNotifyPrefs(prefs: NotifyPrefs): void {
  updateDoc(doc(db, 'users', writeContext().uid), { notify: prefs }).catch(reportWriteError);
}

/** Keeps a barcode's name in the household catalogue (ADR 0010). 'lookup' never replaces an entry; 'user' (saved reference) does. Does nothing when nothing changes. */
export function rememberProduct(barcode: string, name: string, source: 'lookup' | 'user'): void {
  const patch = cataloguePatch(getDataState().household?.products, barcode, name, Date.now(), source === 'user');
  if (!patch) return;
  const fields: Record<string, unknown> = { [`products.${patch.barcode}`]: patch.entry };
  for (const k of patch.evict) fields[`products.${k}`] = deleteField();
  updateDoc(doc(db, 'households', writeContext().hid), fields).catch(reportWriteError);
}

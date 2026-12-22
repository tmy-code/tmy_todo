import { describe, expect, it } from 'vitest';
import {
  listChanges, listPushes, listSentence, readMember, sameItem, taskPushes, trackItem, trackTask,
  type Base, type ListEntry, type Member, type TaskEntry,
} from './notify-plan.ts';

const item = (over: Record<string, unknown> = {}) => ({
  name: 'Lait', onList: false, checked: false, listAddedAt: null, listAddedBy: null, lastBoughtAt: null, updatedBy: 'alice', ...over,
});
const onList = item({ onList: true, listAddedAt: 1, listAddedBy: 'alice' });

/** The changes between the first document and the last one, going through every write in between. */
function changes(first: Record<string, unknown> | null, ...writes: Record<string, unknown>[]) {
  const before = first ? trackItem(undefined, first) : undefined;
  let entry = before;
  for (const write of writes) entry = trackItem(entry, write);
  const base: Base<ListEntry> = before ? { i: before } : {};
  return Object.fromEntries(listChanges(base, entry ? { i: entry } : {}));
}

const added = (by: string) => ({ [by]: { added: ['Lait'], removed: [], edited: [] } });
const removed = (by: string) => ({ [by]: { added: [], removed: ['Lait'], edited: [] } });
const edited = (by: string) => ({ [by]: { added: [], removed: [], edited: ['Lait'] } });

describe('the shopping list', () => {
  it('says what was added, removed or edited, and by whom', () => {
    expect(changes(null, onList)).toEqual(added('alice'));
    expect(changes(item(), { ...onList, listAddedBy: 'bob' })).toEqual(added('bob'));
    expect(changes(onList, { ...onList, onList: false, updatedBy: 'bob' })).toEqual(removed('bob'));
    expect(changes(onList, { ...onList, quantity: '2', updatedBy: 'bob' })).toEqual(edited('bob'));
    expect(changes(onList, { ...onList, urgent: true }, { ...onList, urgent: true, checked: true, updatedBy: 'bob' })).toEqual({});
  });

  it('says nothing for what was undone', () => {
    expect(changes(item(), onList, { ...onList, onList: false })).toEqual({});
    // Removed and told, then "Annuler": the old author and time come back.
    const off = { ...onList, onList: false, updatedBy: 'bob' };
    expect(changes(off, onList)).toEqual({});
  });

  it('says nothing for ticking, finishing, or what is not on the list', () => {
    expect(changes(onList, { ...onList, checked: true, updatedBy: 'bob' })).toEqual({});
    expect(changes(item(), { ...onList, checked: true, listAddedBy: 'bob' })).toEqual({});
    expect(changes(onList, { ...onList, onList: false, lastBoughtAt: 5, updatedBy: 'bob' })).toEqual({});
    expect(changes(item(), item({ name: 'Autre', updatedBy: 'bob' }))).toEqual({});
  });

  it('after a finish that was told, adding again is new', () => {
    const bought = { ...onList, onList: false, lastBoughtAt: 5 };
    expect(changes(bought, { ...bought, onList: true, listAddedAt: 9, listAddedBy: 'bob' })).toEqual(added('bob'));
    expect(changes(onList, bought, { ...bought, onList: true, listAddedAt: 9 })).toEqual({});
  });

  it('ignores photos, references, rayons, categories and the use count', () => {
    const after = { ...onList, photoVersion: 3, refs: [{ id: 'r' }], aisleByShop: { s: 'a' }, categoryIds: ['c'], useCount: 4, updatedBy: 'bob' };
    expect(changes(onList, after)).toEqual({});
    expect(sameItem(trackItem(undefined, onList), trackItem(trackItem(undefined, onList), after))).toBe(true);
    expect(sameItem(trackItem(undefined, onList), trackItem(undefined, { ...onList, checked: true }))).toBe(true);
    expect(sameItem(undefined, trackItem(undefined, onList))).toBe(false);
  });

  it('reads a document with missing fields like its defaults, and shops in any order', () => {
    expect(trackItem(undefined, { name: 'Lait' })).toEqual(trackItem(undefined, {
      name: 'Lait', brand: '', quantity: '', note: '', urgent: false, dueDate: null, forWhom: null, shopIds: [], onList: false,
    }));
    expect(changes({ ...onList, shopIds: ['a', 'b'] }, { ...onList, shopIds: ['b', 'a'] })).toEqual({});
  });

  it('tells a category added, not one taken off', () => {
    const category = { ...onList, kind: 'category' };
    expect(changes(item({ kind: 'category' }), category)).toEqual(added('alice'));
    expect(changes(category, { ...category, onList: false })).toEqual({});
  });

  it('keeps two authors apart, and ignores a deleted document and an unknown author', () => {
    const base = { a: trackItem(undefined, item()), b: trackItem(undefined, onList), gone: trackItem(undefined, onList), c: trackItem(undefined, item()) };
    const seen = {
      a: trackItem(base.a, { ...onList, name: 'Pain' }),
      b: trackItem(base.b, { ...onList, onList: false, updatedBy: 'bob' }),
      c: trackItem(base.c, { ...onList, listAddedBy: null }),
    };
    expect(Object.fromEntries(listChanges(base, seen))).toEqual({
      alice: { added: ['Pain'], removed: [], edited: [] },
      bob: { added: [], removed: ['Lait'], edited: [] },
    });
  });

  it('writes one short sentence', () => {
    expect(listSentence('Alice', { added: ['lait', 'œufs'], removed: ['pain'], edited: ['beurre'] }))
      .toBe('Alice a ajouté lait et œufs, retiré pain, modifié beurre');
    expect(listSentence('Alice', { added: ['lait', 'œufs', 'pain'], removed: [], edited: [] })).toBe('Alice a ajouté lait, œufs et pain');
    expect(listSentence('Alice', { added: ['lait', 'œufs', 'pain', 'riz', 'sel'], removed: [], edited: [] }))
      .toBe('Alice a ajouté lait, œufs et 3 autres');
  });
});

const member = (name: string, over: Partial<Member> = {}): Member => ({ name, tokens: [`token-${name}`], tasks: true, shopping: true, ...over });
const household = (bob: Partial<Member> = {}) => new Map([['alice', member('Alice')], ['bob', member('Bob', bob)]]);

describe('who is told', () => {
  const change = new Map([['alice', { added: ['lait'], removed: [], edited: [] }]]);

  it('is the other members who want it and have a phone', () => {
    expect(listPushes(change, household())).toEqual([{ to: 'bob', title: 'Liste des courses', body: 'Alice a ajouté lait', route: '/' }]);
    expect(listPushes(change, household({ shopping: false }))).toEqual([]);
    expect(listPushes(change, household({ tokens: [] }))).toEqual([]);
  });

  it('reads a member from their documents', () => {
    expect(readMember(undefined, undefined)).toEqual({ name: 'Un membre du foyer', tokens: [], tasks: true, shopping: true });
    expect(readMember('Bob', { notify: { tasks: false }, pushTokens: ['', 3, 'a'] })).toEqual({ name: 'Bob', tokens: ['a'], tasks: false, shopping: true });
    expect(readMember('Bob', { pushTokens: Array.from({ length: 12 }, (_, n) => `t${n}`) }).tokens).toHaveLength(10);
  });
});

const task = (over: Record<string, unknown> = {}) => ({
  title: 'Sortir les poubelles', claimedBy: null, claimedAt: null, done: false, deletedAt: null, updatedBy: 'alice', ...over,
});
const given = task({ claimedBy: 'bob', claimedAt: 100 });

function pushes(first: Record<string, unknown> | null, after: Record<string, unknown>, bob: Partial<Member> = {}, since = 0) {
  const before = first ? trackTask(undefined, first) : undefined;
  const base: Base<TaskEntry> = before ? { AbCdEfGhIj0123456789: before } : {};
  return taskPushes(base, { AbCdEfGhIj0123456789: trackTask(before, after) }, household(bob), since);
}

describe('tasks', () => {
  it('tells the member a task was given to, on creation or later', () => {
    const push = { to: 'bob', title: 'Nouvelle tâche pour toi', body: 'Alice t’a confié : Sortir les poubelles', route: '/tache/AbCdEfGhIj0123456789' };
    expect(pushes(null, given)).toEqual([push]);
    expect(pushes(task(), given)).toEqual([push]);
  });

  it('keeps who gave it through a later edit', () => {
    const entry = trackTask(trackTask(trackTask(undefined, task()), given), { ...given, title: 'Autre', updatedBy: 'bob' });
    expect(entry.assignedBy).toBe('alice');
  });

  it('says nothing for one’s own claim, a release, or a task that is not open', () => {
    expect(pushes(task(), { ...given, updatedBy: 'bob' })).toEqual([]);
    expect(pushes(given, task())).toEqual([]);
    expect(pushes(task(), { ...given, done: true })).toEqual([]);
    expect(pushes(task(), { ...given, deletedAt: 5 })).toEqual([]);
  });

  it('says nothing for a write that changes nothing about who, such as the calendar sync', () => {
    expect(pushes(given, { ...given, calendarSyncedRev: 2 })).toEqual([]);
  });

  it('says nothing for an old assignment, an unknown author or a switch off', () => {
    expect(pushes(task(), given, {}, 101)).toEqual([]);
    expect(pushes(task(), { ...given, updatedBy: undefined })).toEqual([]);
    expect(pushes(task(), given, { tasks: false })).toEqual([]);
  });
});

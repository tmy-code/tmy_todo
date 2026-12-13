import { describe, expect, it } from 'vitest';
import { addToListPatch, checkPatch, finishPatch, finishTargets, newItem, removeFromListPatch, restorePatch } from './list-actions.ts';
import { makeItem } from './test-helpers.ts';

describe('patches', () => {
  it('adds to the list freshly unticked', () => {
    expect(addToListPatch(10, 'u')).toMatchObject({ onList: true, checked: false, checkedShopId: null, listAddedAt: 10, listAddedBy: 'u' });
  });
  it('removes from the list and clears the tick', () => {
    expect(removeFromListPatch(10, 'u')).toMatchObject({ onList: false, checked: false, checkedAt: null });
  });
  it('ticks with the shop and unticks cleanly', () => {
    expect(checkPatch(true, 's1', 10, 'u')).toMatchObject({ checked: true, checkedAt: 10, checkedBy: 'u', checkedShopId: 's1' });
    expect(checkPatch(false, 's1', 10, 'u')).toMatchObject({ checked: false, checkedAt: null, checkedBy: null, checkedShopId: null });
  });
});

describe('finishTargets', () => {
  const items = [
    makeItem('a', { onList: true, checked: true, checkedShopId: 's1' }),
    makeItem('b', { onList: true, checked: true, checkedShopId: 's2' }),
    makeItem('c', { onList: true, checked: false }),
    makeItem('d', { onList: false, checked: true, checkedShopId: 's1' }),
  ];
  it('keeps only what was ticked in the shop', () => {
    expect(finishTargets(items, 's1').map((i) => i.name)).toEqual(['a']);
  });
  it('keeps every ticked item when no shop is given', () => {
    expect(finishTargets(items, null).map((i) => i.name)).toEqual(['a', 'b']);
  });
});

describe('urgent and due date', () => {
  const marked = makeItem('a', { onList: true, urgent: true, dueDate: '2030-03-10', checked: true, checkedAt: 7 });
  it('are cleared once bought or taken off the list, and brought back by Annuler', () => {
    expect(finishPatch(marked, 20, 'u')).toMatchObject({ urgent: false, dueDate: null });
    expect(removeFromListPatch(20, 'u')).toMatchObject({ urgent: false, dueDate: null });
    const back = { ...marked, ...finishPatch(marked, 20, 'u'), ...restorePatch(marked) };
    expect(back).toMatchObject({ urgent: true, dueDate: '2030-03-10' });
  });
  it('start empty on a new item', () => {
    expect(newItem('x', 1, 'u', true)).toMatchObject({ urgent: false, dueDate: null });
  });
});

describe('finishPatch and restorePatch', () => {
  const ticked = makeItem('a', { onList: true, listAddedAt: 3, listAddedBy: 'u1', checked: true, checkedAt: 7, checkedBy: 'u2', checkedShopId: 's1', lastBoughtAt: 1, updatedAt: 8, updatedBy: 'u2' });
  it('remembers when it was bought, falling back to now', () => {
    expect(finishPatch(ticked, 20, 'u')).toMatchObject({ onList: false, checked: false, lastBoughtAt: 7 });
    expect(finishPatch(makeItem('b', { checked: true }), 20, 'u').lastBoughtAt).toBe(20);
  });
  it('restores the list fields exactly after a finish', () => {
    const after = { ...ticked, ...finishPatch(ticked, 20, 'u') };
    const back = { ...after, ...restorePatch(ticked) };
    expect(back).toEqual(ticked);
  });
});

describe('newItem', () => {
  it('builds a complete item from a name', () => {
    const item = newItem('  Crème fraîche ', 5, 'u', true);
    expect(item).toMatchObject({ name: 'Crème fraîche', nameKey: 'creme fraiche', onList: true, listAddedAt: 5, useCount: 1, photoVersion: 0, thumb: null });
    expect(newItem('x', 5, 'u', false)).toMatchObject({ onList: false, listAddedAt: null, useCount: 0 });
  });
});

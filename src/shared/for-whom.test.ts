import { describe, expect, it } from 'vitest';
import { forWhomLabel, forWhomOptions } from './for-whom.ts';

const household = {
  memberUids: ['alice', 'bob'],
  memberNames: { alice: 'Alice', bob: 'Bob' },
  otherNames: { p2: 'Zoé', p1: 'Léo' },
};

describe('forWhomOptions', () => {
  it('shows "Moi" for this phone, the other member by name, then the others by name', () => {
    expect(forWhomOptions(household, 'bob').map((o) => o.label)).toEqual(['Tout le monde', 'Moi', 'Alice', 'Léo', 'Zoé']);
    expect(forWhomOptions(household, 'alice').map((o) => o.value)).toEqual(['all', 'alice', 'bob', 'p1', 'p2']);
  });

  it('works with an older household that has no other people', () => {
    expect(forWhomOptions({ memberUids: ['alice'], memberNames: { alice: 'Alice' } }, 'alice').map((o) => o.label)).toEqual(['Tout le monde', 'Moi']);
    expect(forWhomOptions(null, 'alice')).toHaveLength(1);
  });
});

describe('forWhomLabel', () => {
  it('names the person, or nothing for everyone and for a person since removed', () => {
    expect(forWhomLabel('alice', household, 'alice')).toBe('Moi');
    expect(forWhomLabel('alice', household, 'bob')).toBe('Alice');
    expect(forWhomLabel('p1', household, 'bob')).toBe('Léo');
    expect(forWhomLabel(null, household, 'bob')).toBeNull();
    expect(forWhomLabel('gone', household, 'bob')).toBeNull();
  });
});

import type { Household } from './types.ts';
import { collator } from './text.ts';

/** The "Tout le monde" choice in the form; stored as `forWhom: null`. */
export const EVERYONE = 'all';

export interface ForWhomOption {
  value: string;
  label: string;
}

/** The "Pour qui" choices: Tout le monde, Moi, the other members, then the people without an account, by name. */
export function forWhomOptions(household: Pick<Household, 'memberUids' | 'memberNames' | 'otherNames'> | null, uid: string): ForWhomOption[] {
  const options: ForWhomOption[] = [{ value: EVERYONE, label: 'Tout le monde' }];
  if (!household) return options;
  if (household.memberUids.includes(uid)) options.push({ value: uid, label: 'Moi' });
  for (const member of household.memberUids) {
    if (member !== uid) options.push({ value: member, label: household.memberNames[member] ?? 'Membre' });
  }
  const others = Object.entries(household.otherNames ?? {})
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => collator.compare(a.label, b.label));
  return [...options, ...others];
}

/** The chip shown on an article: "Moi", a first name, or nothing for everyone (or a person since removed). */
export function forWhomLabel(forWhom: string | null, household: Pick<Household, 'memberUids' | 'memberNames' | 'otherNames'> | null, uid: string): string | null {
  if (forWhom === null || forWhom === EVERYONE) return null;
  return forWhomOptions(household, uid).find((o) => o.value === forWhom)?.label ?? null;
}

/** The "Qui" choices of a task: nobody, Moi, then the other members. People without an account cannot be in charge. */
export function assigneeOptions(household: Pick<Household, 'memberUids' | 'memberNames'> | null, uid: string): ForWhomOption[] {
  const others = (household?.memberUids ?? [])
    .filter((member) => member !== uid)
    .map((member) => ({ value: member, label: household?.memberNames[member] ?? 'Membre' }));
  return [{ value: '', label: 'Personne' }, { value: uid, label: 'Moi' }, ...others];
}

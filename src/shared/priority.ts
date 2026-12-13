import type { Item } from './types.ts';

/** An item due within this many days (or overdue) is shown first, like an urgent one. */
export const DUE_SOON_DAYS = 2;

const DAY_MS = 86_400_000;
const shortDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

type Priority = Pick<Item, 'urgent' | 'dueDate'>;

/** Today's local date as `YYYY-MM-DD`, the format of `dueDate`. */
export function todayKey(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function asDate(key: string): Date {
  return new Date(`${key}T00:00:00Z`);
}

/** Days from `today` to the item's due date (negative when overdue), or null when it has none. */
export function daysLeft(item: Pick<Item, 'dueDate'>, today: string): number | null {
  if (!item.dueDate) return null;
  const days = Math.round((asDate(item.dueDate).getTime() - asDate(today).getTime()) / DAY_MS);
  return Number.isNaN(days) ? null : days;
}

/** Urgent, or due within `DUE_SOON_DAYS` days (overdue included): shown first in its aisle. */
export function isPriority(item: Priority, today: string): boolean {
  if (item.urgent) return true;
  const days = daysLeft(item, today);
  return days !== null && days <= DUE_SOON_DAYS;
}

/** Orders two items: priority first, urgent before due, then the nearest due date. 0 when they are alike. */
export function comparePriority(a: Priority, b: Priority, today: string): number {
  const pa = isPriority(a, today);
  const pb = isPriority(b, today);
  if (pa !== pb) return pa ? -1 : 1;
  if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
  const da = daysLeft(a, today);
  const db = daysLeft(b, today);
  if (da === null || db === null) return da === db ? 0 : da === null ? 1 : -1;
  return da - db;
}

export type DueTone = 'late' | 'soon' | 'later';

/** The chip for a due date ("En retard", "Aujourd’hui", "Demain", "Avant le 18 déc.") and how pressing it is. */
export function dueLabel(item: Pick<Item, 'dueDate'>, today: string): { text: string; tone: DueTone } | null {
  const days = daysLeft(item, today);
  if (days === null || !item.dueDate) return null;
  if (days < 0) return { text: 'En retard', tone: 'late' };
  if (days === 0) return { text: 'Aujourd’hui', tone: 'soon' };
  if (days === 1) return { text: 'Demain', tone: 'soon' };
  return { text: `Avant le ${shortDay.format(asDate(item.dueDate))}`, tone: days <= DUE_SOON_DAYS ? 'soon' : 'later' };
}

/** The full due date for the article page ("jeudi 18 décembre"). */
export function formatDueDate(dueDate: string): string {
  return longDay.format(asDate(dueDate));
}

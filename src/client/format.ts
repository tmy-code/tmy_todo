import { DAY, dayStart } from '../shared/categories.ts';
import { addDaysIso, addMinutesLocal } from '../shared/local-date.ts';
import type { TaskSlot } from '../shared/types.ts';

/** "1 article", "3 articles". */
export function pluriel(n: number, one: string, many: string): string {
  return n === 1 || n === 0 ? one : many;
}

/** "3 articles" with the number formatted for French. */
export function formatCount(n: number, one: string, many: string): string {
  return `${new Intl.NumberFormat('fr-FR').format(n)} ${pluriel(n, one, many)}`;
}

/** "13/12/2026 14:05". */
export function formatDateTime(ms: number): string {
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(ms));
}

/** "aujourd’hui", "hier", "avant-hier", "il y a 3 jours". */
export function formatDaysAgo(ms: number, now: number): string {
  return new Intl.RelativeTimeFormat('fr-FR', { numeric: 'auto' }).format(-Math.round((dayStart(now) - dayStart(ms)) / DAY), 'day');
}

const clock = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' });

function dayLabel(date: string, today: string, weekday: boolean): string {
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'UTC', weekday: weekday ? 'short' : undefined, day: 'numeric', month: 'short',
    year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
  }).format(new Date(`${date}T00:00:00Z`));
}

export function formatSlot(slot: TaskSlot, today: string): string {
  const day = slot.date === today ? 'Aujourd’hui' : slot.date === addDaysIso(today, 1) ? 'Demain' : dayLabel(slot.date, today, true);
  if (!slot.time) return day;
  const end = addMinutesLocal(slot.date, slot.time, slot.durationMin);
  const hour = (time: string) => clock.format(new Date(`2000-01-01T${time}:00Z`));
  return `${day} · ${hour(slot.time)}–${hour(end.time)}`;
}

export function formatDue(date: string, today: string): string {
  return `Avant le ${dayLabel(date, today, false)}`;
}

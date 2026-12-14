import { addDaysIso, addMinutesLocal } from './local-date.ts';
import type { CalendarEventRef, HouseholdCalendar, Task } from './types.ts';

// What a planned task looks like in Google Agenda, and what the sync must do for a task (ADR 0006). Pure: no network.

/** `calendar.events` writes the events; `calendar.calendarlist.readonly` lists the agendas to choose from. */
export const CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
] as const;

type EventTime = { date: string } | { dateTime: string; timeZone: string };

export interface EventBody {
  summary: string;
  location?: string;
  description: string;
  start: EventTime;
  end: EventTime;
  colorId: string | null;
  transparency: 'opaque' | 'transparent';
  status: 'confirmed';
  extendedProperties: { private: { tmyTodoTaskId: string } };
}

const BASE32HEX = '0123456789abcdefghijklmnopqrstuv';
const FOOTER = '— tâche _todo';
/** "Graphite" in Google Agenda: a done task stays visible but quiet. */
const DONE_COLOR_ID = '8';

/** Event ids allow only a-v and 0-9 (base32hex, lowercase). The same task always gets the same id, so two phones never insert twice. */
export function eventIdFor(taskId: string): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of new TextEncoder().encode(taskId)) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32HEX[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += BASE32HEX[(value << (5 - bits)) & 31];
  return `todo${out}`;
}

/** The event of a planned task. Needs `task.slot`. */
export function eventBody(task: Task, timeZone: string): EventBody {
  const { slot } = task;
  if (!slot) throw new Error('A task without a slot has no event');
  let start: EventTime;
  let end: EventTime;
  if (slot.time === null) {
    start = { date: slot.date };
    end = { date: addDaysIso(slot.date, 1) };
  } else {
    const finish = addMinutesLocal(slot.date, slot.time, slot.durationMin);
    start = { dateTime: `${slot.date}T${slot.time}:00`, timeZone };
    end = { dateTime: `${finish.date}T${finish.time}:00`, timeZone };
  }
  const body: EventBody = {
    summary: (task.done ? '✓ ' : '') + task.title,
    description: task.note ? `${task.note}\n\n${FOOTER}` : FOOTER,
    start,
    end,
    colorId: task.done ? DONE_COLOR_ID : null,
    transparency: task.done ? 'transparent' : 'opaque',
    status: 'confirmed',
    extendedProperties: { private: { tmyTodoTaskId: task.id } },
  };
  if (task.place) body.location = task.place;
  return body;
}

/** Sent on insert only, so a reminder the owner adds by hand in Google Agenda survives later edits. */
export const INSERT_ONLY = { reminders: { useDefault: false, overrides: [] } } as const;

export type SyncAction =
  | { kind: 'upsert'; target: CalendarEventRef; body: EventBody; removeOld: CalendarEventRef | null }
  | { kind: 'remove'; target: CalendarEventRef; thenPurge: boolean }
  | { kind: 'purge' }
  | { kind: 'markSynced' };

/** A task waits for the agenda when its revision is ahead, or it is a tombstone. Tasks with an Undo timer are never touched (the
 *  phone that deleted them removes them). A task with a write not yet sent waits for the next change. */
export function needsSync(t: Task, pending: boolean): boolean {
  return !pending && (t.purgeAfter ?? null) === null && (t.calendarRev > t.calendarSyncedRev || t.deletedAt !== null);
}

/** What to do for this task, or null when nothing can be done yet (no agenda chosen). */
export function planSync(t: Task, calendar: HouseholdCalendar | null, timeZone: string): SyncAction | null {
  if (t.deletedAt !== null) {
    if (!calendar && !t.calendarEvent) return { kind: 'purge' };
    const target = t.calendarEvent ?? { calendarId: calendar!.id, eventId: eventIdFor(t.id) };
    return { kind: 'remove', target, thenPurge: true };
  }
  if (!calendar) return null;
  if (t.slot) {
    const here = t.calendarEvent?.calendarId === calendar.id;
    return {
      kind: 'upsert',
      target: { calendarId: calendar.id, eventId: here ? t.calendarEvent!.eventId : eventIdFor(t.id) },
      body: eventBody(t, timeZone),
      removeOld: t.calendarEvent && !here ? t.calendarEvent : null,
    };
  }
  if (t.calendarEvent) return { kind: 'remove', target: t.calendarEvent, thenPurge: false };
  return { kind: 'markSynced' };
}

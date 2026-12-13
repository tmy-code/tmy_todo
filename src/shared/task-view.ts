import { compareIso } from './local-date.ts';
import type { HouseholdCalendar, Task } from './types.ts';

export interface TaskSection {
  key: 'today' | 'upcoming' | 'someday' | 'done';
  title: string;
  rows: Task[];
}

export function visibleTasks(tasks: Task[]): Task[] {
  return tasks.filter((task) => task.deletedAt === null);
}

export function effectiveDate(t: Task): string | null {
  return t.slot?.date ?? t.dueDate;
}

export function taskSections(tasks: Task[], today: string): TaskSection[] {
  const groups: Record<TaskSection['key'], Task[]> = { today: [], upcoming: [], someday: [], done: [] };
  for (const task of visibleTasks(tasks)) {
    const date = effectiveDate(task);
    const key = task.done ? 'done' : !date ? 'someday' : date <= today ? 'today' : 'upcoming';
    groups[key].push(task);
  }
  function chronological(a: Task, b: Task): number {
    return compareIso(effectiveDate(a)!, effectiveDate(b)!)
      || compareIso(a.slot?.time ?? '', b.slot?.time ?? '')
      || a.createdAt - b.createdAt;
  }
  const sections: TaskSection[] = [
    { key: 'today', title: 'Aujourd’hui', rows: groups.today.sort(chronological) },
    { key: 'upcoming', title: 'Prochainement', rows: groups.upcoming.sort(chronological) },
    { key: 'someday', title: 'Sans date', rows: groups.someday.sort((a, b) => b.createdAt - a.createdAt) },
    { key: 'done', title: 'Fait', rows: groups.done.sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)) },
  ];
  return sections.filter((section) => section.rows.length);
}

export type CalendarStatus = 'none' | 'noCalendar' | 'waiting' | 'synced';

export function calendarStatus(t: Task, calendar: HouseholdCalendar | null, pending: boolean): CalendarStatus {
  if (!t.slot && !t.calendarEvent) return 'none';
  if (t.slot && !calendar) return 'noCalendar';
  return pending || t.calendarRev > t.calendarSyncedRev ? 'waiting' : 'synced';
}

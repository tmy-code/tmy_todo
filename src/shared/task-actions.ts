import type { AgendaRef, Task, TaskFields, TaskSlot } from './types.ts';

export type TaskPatch = Partial<Omit<Task, 'id' | 'calendarRev'>>;
export interface TaskWrite {
  patch: TaskPatch;
  /** The client adds increment(1), so edits on two offline phones both count. */
  bumpRev: boolean;
}

export function newTask(fields: Partial<TaskFields> & { title: string }, now: number, uid: string): Omit<Task, 'id'> {
  return {
    title: fields.title.trim(),
    note: fields.note ?? '',
    place: fields.place?.trim() ?? '',
    slot: fields.slot ?? null,
    dueDate: fields.dueDate ?? null,
    claimedBy: fields.claimedBy ?? null,
    claimedAt: fields.claimedBy ? now : null,
    done: false,
    doneAt: null,
    doneBy: null,
    deletedAt: null,
    calendarRev: fields.slot ? 1 : 0,
    calendarSyncedRev: 0,
    calendarEvent: null,
    createdAt: now,
    createdBy: uid,
    updatedAt: now,
    updatedBy: uid,
  };
}

export function slotEquals(a: TaskSlot | null, b: TaskSlot | null): boolean {
  return a?.date === b?.date && a?.time === b?.time && a?.durationMin === b?.durationMin;
}

export function editWrite(before: Task, fields: TaskFields, now: number, uid: string): TaskWrite {
  const patch: TaskPatch = {};
  const title = fields.title.trim();
  // A task keeps its old title while the field is empty.
  if (title && title !== before.title) patch.title = title;
  if (fields.place.trim() !== before.place) patch.place = fields.place.trim();
  if (fields.note !== before.note) patch.note = fields.note;
  if (!slotEquals(before.slot, fields.slot)) patch.slot = fields.slot;
  const bumpRev = Object.keys(patch).length > 0;
  if (fields.dueDate !== before.dueDate) patch.dueDate = fields.dueDate;
  // Who is in charge is not in the agenda event: no new revision.
  if (fields.claimedBy !== before.claimedBy) {
    patch.claimedBy = fields.claimedBy;
    patch.claimedAt = fields.claimedBy ? now : null;
  }
  if (Object.keys(patch).length === 0) return { patch, bumpRev };
  return { patch: { ...patch, updatedAt: now, updatedBy: uid }, bumpRev };
}

export function doneWrite(done: boolean, now: number, uid: string): TaskWrite {
  return { patch: { done, doneAt: done ? now : null, doneBy: done ? uid : null, updatedAt: now, updatedBy: uid }, bumpRev: true };
}

export function deleteKind(task: Task, calendar: AgendaRef | null): 'hard' | 'tombstone' {
  return task.calendarEvent || (task.slot && calendar) ? 'tombstone' : 'hard';
}

export function tombstoneWrite(now: number, uid: string): TaskWrite {
  return { patch: { deletedAt: now, updatedAt: now, updatedBy: uid }, bumpRev: true };
}

export function undeleteWrite(now: number, uid: string): TaskWrite {
  return { patch: { deletedAt: null, purgeAfter: null, updatedAt: now, updatedBy: uid }, bumpRev: true };
}

export function clearableDone(tasks: Task[], calendar: AgendaRef | null): Task[] {
  return tasks.filter((t) => t.done && t.deletedAt === null && ((!calendar && !t.calendarEvent) || t.calendarRev === t.calendarSyncedRev));
}

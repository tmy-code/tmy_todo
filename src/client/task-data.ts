import { collection, deleteDoc, doc, increment, setDoc, updateDoc, writeBatch, type WriteBatch } from 'firebase/firestore';
import { claimWrite, clearableDone, deleteKind, doneWrite, editWrite, newTask, tombstoneWrite, undeleteWrite, type TaskWrite } from '../shared/task-actions.ts';
import type { CalendarEventRef, Task, TaskFields } from '../shared/types.ts';
import { fireWrite, getDataState, subscribeData, writeContext } from './data.ts';
import { TOAST_MS } from './feedback.ts';
import { db } from './firebase.ts';

function taskRef(id: string) {
  return doc(db, 'households', writeContext().hid, 'tasks', id);
}

function write(id: string, { patch, bumpRev }: TaskWrite): void {
  if (Object.keys(patch).length === 0) return;
  fireWrite(updateDoc(taskRef(id), bumpRev ? { ...patch, calendarRev: increment(1) } : patch));
}

export function createTask(fields: Partial<TaskFields> & { title: string }, claim = false): string {
  const { hid, uid } = writeContext();
  const ref = doc(collection(db, 'households', hid, 'tasks'));
  fireWrite(setDoc(ref, newTask(fields, Date.now(), uid, claim)));
  return ref.id;
}

export function undoQuickTask(id: string): void {
  fireWrite(deleteDoc(taskRef(id)));
}

export function saveTask(before: Task, fields: TaskFields): void {
  if (!getDataState().tasks.some((t) => t.id === before.id && t.deletedAt === null)) return;
  write(before.id, editWrite(before, fields, Date.now(), writeContext().uid));
}

export function setTaskDone(id: string, done: boolean): void {
  write(id, doneWrite(done, Date.now(), writeContext().uid));
}

export function claimTask(id: string, claim: boolean): void {
  write(id, claimWrite(claim, Date.now(), writeContext().uid));
}

export function deleteTask(task: Task): { undo: () => void } {
  const { uid } = writeContext();
  const now = Date.now();
  const change = tombstoneWrite(now, uid);
  if (deleteKind(task, getDataState().household?.calendar ?? null) === 'hard') change.patch.purgeAfter = now + TOAST_MS;
  write(task.id, change);
  return { undo: () => write(task.id, undeleteWrite(Date.now(), uid)) };
}

function batches(tasks: Task[], apply: (batch: WriteBatch, task: Task) => void): void {
  for (let i = 0; i < tasks.length; i += 400) {
    const batch = writeBatch(db);
    for (const task of tasks.slice(i, i + 400)) apply(batch, task);
    fireWrite(batch.commit());
  }
}

/** Clearing the list keeps any existing events. Neither clear nor Undo changes the calendar revision. */
export function clearDoneTasks(): { count: number; undo: () => void } {
  const { tasks, household } = getDataState();
  const targets = clearableDone(tasks, household?.calendar ?? null);
  const { uid } = writeContext();
  function hide(hidden: boolean) {
    const now = Date.now();
    const patch = { deletedAt: hidden ? now : null, purgeAfter: hidden ? now + TOAST_MS : null, updatedAt: now, updatedBy: uid };
    batches(targets, (batch, task) => batch.update(taskRef(task.id), patch));
  }
  hide(true);
  return { count: targets.length, undo: () => hide(false) };
}

/** Keep original attribution through Undo. A restart picks up expired markers from the live snapshot. */
export function startTaskCleanup(): () => void {
  const { uid } = writeContext();
  let timer: ReturnType<typeof setTimeout> | undefined;
  function marked(): Task[] {
    const state = getDataState();
    // A rejected delete restores the expired marker. Pause until the error is dismissed.
    if (state.status !== 'ready' || state.tasksError || state.writeError) return [];
    return state.tasks.filter((t) => t.deletedAt !== null && t.purgeAfter != null && t.updatedBy === uid);
  }
  function schedule() {
    clearTimeout(timer);
    const next = marked().reduce((min, t) => Math.min(min, t.purgeAfter!), Infinity);
    if (!Number.isFinite(next)) return;
    timer = setTimeout(() => {
      const now = Date.now();
      const expired = marked().filter((t) => t.purgeAfter! <= now);
      // The local snapshot after deletion schedules the next batch.
      if (expired.length) batches(expired, (batch, t) => batch.delete(taskRef(t.id)));
      else schedule();
    }, Math.min(2_147_483_647, Math.max(0, next - Date.now())));
  }
  const unsubscribe = subscribeData(schedule);
  schedule();
  return () => {
    unsubscribe();
    clearTimeout(timer);
  };
}

// Used by the calendar sync only (src/client/calendar/sync.ts, ADR 0006).

/**
 * Records that the agenda now matches revision `rev` of the task. Not awaited by the engine, whose `.catch` sees `not-found`
 * when the task was deleted meanwhile. Only these two fields change: a task edited since keeps a higher revision and syncs again.
 */
export function markCalendarSynced(id: string, rev: number, ref: CalendarEventRef | null): Promise<void> {
  return updateDoc(taskRef(id), { calendarSyncedRev: rev, calendarEvent: ref });
}

/** Removes a tombstone whose event is gone. */
export function purgeTask(id: string): void {
  fireWrite(deleteDoc(taskRef(id)));
}

/** After the household agenda changes: every open planned task counts one more change, so it moves to the new agenda. */
export function bumpOpenPlannedTasks(): void {
  const targets = getDataState().tasks.filter((t) => t.deletedAt === null && (t.purgeAfter ?? null) === null && !t.done && t.slot !== null);
  batches(targets, (batch, task) => batch.update(taskRef(task.id), { calendarRev: increment(1) }));
}

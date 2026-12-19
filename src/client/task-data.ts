import { collection, deleteDoc, doc, increment, setDoc, updateDoc, writeBatch, type DocumentReference, type WriteBatch } from 'firebase/firestore';
import { claimWrite, clearableDone, deleteKind, doneWrite, editWrite, newTask, tombstoneWrite, undeleteWrite, type TaskWrite } from '../shared/task-actions.ts';
import type { AgendaRef, CalendarEventRef, ScopedTask, Task, TaskFields, TaskScope } from '../shared/types.ts';
import { fireWrite, getDataState, subscribeData, writeContext, type DataState } from './data.ts';
import { TOAST_MS } from './feedback.ts';
import { db } from './firebase.ts';

function taskPath(scope: TaskScope): [string, string, string] {
  const { hid, uid } = writeContext();
  return scope === 'personal' ? ['users', uid, 'tasks'] : ['households', hid, 'tasks'];
}

export function taskRef(scope: TaskScope, id: string): DocumentReference {
  return doc(db, ...taskPath(scope), id);
}

function tagged(tasks: Task[], scope: TaskScope): ScopedTask[] {
  return tasks.map((task) => ({ ...task, scope }));
}

export function scopedTasks(s: DataState): ScopedTask[] {
  return [...tagged(s.tasks, 'household'), ...tagged(s.personalTasks, 'personal')];
}

export function agendaFor(scope: TaskScope, s: DataState): AgendaRef | null {
  if (scope === 'household') return s.household?.calendar ?? null;
  // Another member might have chosen this agenda for the household since we selected it.
  return s.personalCalendar?.id === s.household?.calendar?.id ? null : s.personalCalendar;
}

export function isTaskPending(t: ScopedTask, s: DataState): boolean {
  return (t.scope === 'personal' ? s.personalPending : s.taskPending).has(t.id);
}

function write(scope: TaskScope, id: string, { patch, bumpRev }: TaskWrite): void {
  if (Object.keys(patch).length === 0) return;
  fireWrite(updateDoc(taskRef(scope, id), bumpRev ? { ...patch, calendarRev: increment(1) } : patch));
}

export function createTask(fields: Partial<TaskFields> & { title: string }, claim = false, scope: TaskScope = 'household'): string {
  const { uid } = writeContext();
  const ref = doc(collection(db, ...taskPath(scope)));
  fireWrite(setDoc(ref, newTask(fields, Date.now(), uid, scope === 'household' && claim)));
  return ref.id;
}

export function undoQuickTask(id: string, scope: TaskScope = 'household'): void {
  fireWrite(deleteDoc(taskRef(scope, id)));
}

export function saveTask(before: ScopedTask, fields: TaskFields): void {
  const state = getDataState();
  const tasks = before.scope === 'personal' ? state.personalTasks : state.tasks;
  if (!tasks.some((t) => t.id === before.id && t.deletedAt === null)) return;
  write(before.scope, before.id, editWrite(before, fields, Date.now(), writeContext().uid));
}

export function setTaskDone(scope: TaskScope, id: string, done: boolean): void {
  write(scope, id, doneWrite(done, Date.now(), writeContext().uid));
}

export function claimTask(id: string, claim: boolean): void {
  write('household', id, claimWrite(claim, Date.now(), writeContext().uid));
}

export function deleteTask(task: ScopedTask): { undo: () => void } {
  const { uid } = writeContext();
  const now = Date.now();
  const change = tombstoneWrite(now, uid);
  if (deleteKind(task, agendaFor(task.scope, getDataState())) === 'hard') change.patch.purgeAfter = now + TOAST_MS;
  write(task.scope, task.id, change);
  return { undo: () => write(task.scope, task.id, undeleteWrite(Date.now(), uid)) };
}

function batches(tasks: ScopedTask[], apply: (batch: WriteBatch, task: ScopedTask) => void): void {
  for (let i = 0; i < tasks.length; i += 400) {
    const batch = writeBatch(db);
    for (const task of tasks.slice(i, i + 400)) apply(batch, task);
    fireWrite(batch.commit());
  }
}

function clearTargets(s: DataState): ScopedTask[] {
  return [
    ...tagged(clearableDone(s.tasks, agendaFor('household', s)), 'household'),
    ...tagged(clearableDone(s.personalTasks, agendaFor('personal', s)), 'personal'),
  ];
}

export function canClearDone(s: DataState): boolean {
  return clearTargets(s).length > 0;
}

/** Clearing the list keeps any existing events. Neither clear nor Undo changes the calendar revision. */
export function clearDoneTasks(): { count: number; undo: () => void } {
  const targets = clearTargets(getDataState());
  const { uid } = writeContext();
  function hide(hidden: boolean) {
    const now = Date.now();
    const patch = { deletedAt: hidden ? now : null, purgeAfter: hidden ? now + TOAST_MS : null, updatedAt: now, updatedBy: uid };
    batches(targets, (batch, task) => batch.update(taskRef(task.scope, task.id), patch));
  }
  hide(true);
  return { count: targets.length, undo: () => hide(false) };
}

/** Keep original attribution through Undo. A restart picks up expired markers from the live snapshot. */
export function startTaskCleanup(): () => void {
  const { uid } = writeContext();
  let timer: ReturnType<typeof setTimeout> | undefined;
  function marked(): ScopedTask[] {
    const state = getDataState();
    // A rejected delete restores the expired marker. Pause until the error is dismissed.
    if (state.status !== 'ready' || state.tasksError || state.personalTasksError || state.writeError) return [];
    return scopedTasks(state).filter((t) => t.deletedAt !== null && t.purgeAfter != null && t.updatedBy === uid);
  }
  function schedule() {
    clearTimeout(timer);
    const next = marked().reduce((min, t) => Math.min(min, t.purgeAfter!), Infinity);
    if (!Number.isFinite(next)) return;
    timer = setTimeout(() => {
      const now = Date.now();
      const expired = marked().filter((t) => t.purgeAfter! <= now);
      // The local snapshot after deletion schedules the next batch.
      if (expired.length) batches(expired, (batch, t) => batch.delete(taskRef(t.scope, t.id)));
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
export function markCalendarSynced(scope: TaskScope, id: string, rev: number, ref: CalendarEventRef | null): Promise<void> {
  return updateDoc(taskRef(scope, id), { calendarSyncedRev: rev, calendarEvent: ref });
}

/** Removes a tombstone whose event is gone. */
export function purgeTask(scope: TaskScope, id: string): void {
  fireWrite(deleteDoc(taskRef(scope, id)));
}

/** After an agenda changes: every open planned task counts one more change, so it moves to the new agenda. */
export function bumpOpenPlannedTasks(scope: TaskScope): void {
  const targets = scopedTasks(getDataState()).filter((t) => t.scope === scope && t.deletedAt === null && (t.purgeAfter ?? null) === null && !t.done && t.slot !== null);
  batches(targets, (batch, task) => batch.update(taskRef(task.scope, task.id), { calendarRev: increment(1) }));
}

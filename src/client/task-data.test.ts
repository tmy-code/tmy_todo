import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeTask } from '../shared/test-helpers.ts';
import type { Task } from '../shared/types.ts';
import { TOAST_MS } from './feedback.ts';
import { clearDoneTasks, deleteTask, saveTask, startTaskCleanup } from './task-data.ts';

const store = vi.hoisted(() => ({
  tasks: [] as Task[],
  writeError: null as string | null,
  notify: () => {},
  remove: vi.fn(),
  commit: vi.fn(() => Promise.resolve()),
  update: vi.fn((id: string, patch: Partial<Task>) => {
    const task = store.tasks.find((t) => t.id === id)!;
    Object.assign(task, patch);
    store.notify();
    return Promise.resolve();
  }),
}));

vi.mock('./firebase.ts', () => ({ db: {} }));
vi.mock('./data.ts', () => ({
  getDataState: () => ({ tasks: store.tasks, status: 'ready', writeError: store.writeError }),
  subscribeData: (fn: () => void) => {
    store.notify = fn;
    return () => { store.notify = () => {}; };
  },
  writeContext: () => ({ hid: 'h1', uid: 'u2' }),
  fireWrite: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  doc: (...path: string[]) => path.at(-1),
  updateDoc: store.update,
  increment: () => 'increment',
  writeBatch: () => ({ commit: store.commit, delete: store.remove, update: store.update }),
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  store.writeError = null;
  store.tasks = [makeTask('Test', { done: true, claimedBy: 'u1', doneBy: 'u1' })];
});

afterEach(() => {
  vi.useRealTimers();
});

it('cancels the purge without recreating a task claimed and completed by another member', () => {
  const stop = startTaskCleanup();
  const task = store.tasks[0]!;
  const { undo } = deleteTask(task);
  vi.advanceTimersByTime(TOAST_MS - 1);
  expect(store.remove).not.toHaveBeenCalled();
  undo();
  vi.advanceTimersByTime(TOAST_MS);
  expect(store.remove).not.toHaveBeenCalled();
  expect(task).toMatchObject({ deletedAt: null, purgeAfter: null, createdBy: 'u1', claimedBy: 'u1', doneBy: 'u1' });
  stop();
});

it('resumes expired deletions on restart, ignoring another member’s timer and event tombstones', () => {
  const stop = startTaskCleanup();
  const task = store.tasks[0]!;
  deleteTask(task);
  stop();
  vi.advanceTimersByTime(TOAST_MS);
  expect(store.remove).not.toHaveBeenCalled();
  store.tasks.push({ ...task, id: 'other', updatedBy: 'u1' }, { ...task, id: 'event', purgeAfter: null });
  const stopAgain = startTaskCleanup();
  vi.advanceTimersByTime(1);
  expect(store.remove).toHaveBeenCalledExactlyOnceWith(task.id);
  stopAgain();
});

it('pauses cleanup on rollback and retries after the write error is dismissed', () => {
  const stop = startTaskCleanup();
  deleteTask(store.tasks[0]!);
  vi.advanceTimersByTime(TOAST_MS);
  expect(store.remove).toHaveBeenCalledTimes(1);
  store.writeError = 'Test';
  store.notify();
  vi.advanceTimersByTime(TOAST_MS);
  expect(store.remove).toHaveBeenCalledTimes(1);
  store.writeError = null;
  store.notify();
  vi.advanceTimersByTime(1);
  expect(store.remove).toHaveBeenCalledTimes(2);
  stop();
});

it('clears and restores 401 tasks in two batches without changing their revisions', () => {
  store.tasks = Array.from({ length: 401 }, (_, n) => makeTask(String(n), { done: true, calendarRev: 3 }));
  const { count, undo } = clearDoneTasks();
  expect(count).toBe(401);
  expect(store.commit).toHaveBeenCalledTimes(2);
  expect(store.tasks.every((t) => t.deletedAt !== null && t.calendarRev === 3)).toBe(true);
  undo();
  expect(store.commit).toHaveBeenCalledTimes(4);
  expect(store.tasks.every((t) => t.deletedAt === null && t.calendarRev === 3)).toBe(true);
});

it('keeps independent remote edits and skips unchanged and missing tasks', () => {
  const before = { ...store.tasks[0]! };
  store.tasks[0]!.note = 'Autre téléphone';
  saveTask(before, before);
  expect(store.update).not.toHaveBeenCalled();
  saveTask(before, { ...before, title: 'Titre' });
  expect(store.tasks[0]).toMatchObject({ note: 'Autre téléphone', title: 'Titre', calendarRev: 'increment' });
  store.tasks = [];
  saveTask(before, { ...before, title: 'Autre' });
  expect(store.update).toHaveBeenCalledTimes(1);
});

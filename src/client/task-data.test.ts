import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeTask } from '../shared/test-helpers.ts';
import type { PersonalCalendar, Task } from '../shared/types.ts';
import { TOAST_MS } from './feedback.ts';
import { clearDoneTasks, deleteTask, saveTask, startTaskCleanup } from './task-data.ts';

const store = vi.hoisted(() => ({
  tasks: [] as Task[],
  personalTasks: [] as Task[],
  personalCalendar: null as PersonalCalendar | null,
  writeError: null as string | null,
  notify: () => {},
  remove: vi.fn(),
  commit: vi.fn(() => Promise.resolve()),
  update: vi.fn((path: string, patch: Partial<Task>) => {
    const tasks = path.startsWith('users/') ? store.personalTasks : store.tasks;
    const task = tasks.find((t) => t.id === path.split('/').at(-1))!;
    Object.assign(task, patch);
    store.notify();
    return Promise.resolve();
  }),
}));

vi.mock('./firebase.ts', () => ({ db: {} }));
vi.mock('./data.ts', () => ({
  getDataState: () => ({ tasks: store.tasks, personalTasks: store.personalTasks, personalCalendar: store.personalCalendar, status: 'ready', writeError: store.writeError }),
  subscribeData: (fn: () => void) => {
    store.notify = fn;
    return () => { store.notify = () => {}; };
  },
  writeContext: () => ({ hid: 'h1', uid: 'u2' }),
  fireWrite: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  doc: (...path: string[]) => path.slice(1).join('/'),
  updateDoc: store.update,
  increment: () => 'increment',
  writeBatch: () => ({ commit: store.commit, delete: store.remove, update: store.update }),
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  store.personalTasks = [];
  store.personalCalendar = null;
  store.writeError = null;
  store.tasks = [makeTask('Test', { done: true, claimedBy: 'u1', doneBy: 'u1' })];
});

afterEach(() => {
  vi.useRealTimers();
});

it('cancels the purge without recreating a task claimed and completed by another member', () => {
  const stop = startTaskCleanup();
  const task = store.tasks[0]!;
  const { undo } = deleteTask({ ...task, scope: 'household' });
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
  deleteTask({ ...task, scope: 'household' });
  stop();
  vi.advanceTimersByTime(TOAST_MS);
  expect(store.remove).not.toHaveBeenCalled();
  store.tasks.push({ ...task, id: 'other', updatedBy: 'u1' }, { ...task, id: 'event', purgeAfter: null });
  const stopAgain = startTaskCleanup();
  vi.advanceTimersByTime(1);
  expect(store.remove).toHaveBeenCalledExactlyOnceWith('households/h1/tasks/' + task.id);
  stopAgain();
});

it('pauses cleanup on rollback and retries after the write error is dismissed', () => {
  const stop = startTaskCleanup();
  deleteTask({ ...store.tasks[0]!, scope: 'household' });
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
  const before = { ...store.tasks[0]!, scope: 'household' as const };
  store.tasks[0]!.note = 'Autre téléphone';
  saveTask(before, before);
  expect(store.update).not.toHaveBeenCalled();
  saveTask(before, { ...before, title: 'Titre' });
  expect(store.tasks[0]).toMatchObject({ note: 'Autre téléphone', title: 'Titre', calendarRev: 'increment' });
  store.tasks = [];
  saveTask(before, { ...before, title: 'Autre' });
  expect(store.update).toHaveBeenCalledTimes(1);
});

it('deletes and restores only the personal task even if the ids match', () => {
  const task = { ...store.tasks[0]!, scope: 'personal' as const };
  store.personalTasks = [task];
  const { undo } = deleteTask(task);
  expect(store.update).toHaveBeenCalledWith('users/u2/tasks/' + task.id, expect.objectContaining({ purgeAfter: expect.any(Number) }));
  expect(store.tasks[0]!.deletedAt).toBeNull();
  undo();
  expect(task).toMatchObject({ deletedAt: null, purgeAfter: null });
});

it('clears and restores both scopes in the same batch', () => {
  store.personalTasks = [makeTask('Perso', { done: true })];
  const { count, undo } = clearDoneTasks();
  expect(count).toBe(2);
  expect(store.commit).toHaveBeenCalledTimes(1);
  expect(store.personalTasks[0]!.deletedAt).not.toBeNull();
  expect(store.tasks[0]!.deletedAt).not.toBeNull();
  undo();
  expect(store.personalTasks[0]!.deletedAt).toBeNull();
  expect(store.tasks[0]!.deletedAt).toBeNull();
});

it('removes expired personal markers', () => {
  store.personalTasks = [makeTask('Perso', { id: 'p', updatedBy: 'u2', deletedAt: 1, purgeAfter: 2 })];
  const stop = startTaskCleanup();
  vi.advanceTimersByTime(1);
  expect(store.remove).toHaveBeenCalledExactlyOnceWith('users/u2/tasks/p');
  stop();
});

it('keeps a personal tombstone until sync removes its event', () => {
  store.personalCalendar = { id: 'cal-p', name: 'Perso', setAt: 1 };
  const task = makeTask('Perso', { slot: { date: '2027-01-01', time: null, durationMin: 60 } });
  store.personalTasks = [task];
  deleteTask({ ...task, scope: 'personal' });
  expect(task.deletedAt).not.toBeNull();
  expect(task.purgeAfter).toBeUndefined();
});

import { useSyncExternalStore } from 'react';
import { needsSync, planSync } from '../../shared/calendar-event.ts';
import type { CalendarEventRef, HouseholdCalendar, Task } from '../../shared/types.ts';
import { getDataState, subscribeData, writeContext, type DataState } from '../data.ts';
import { TOAST_MS } from '../feedback.ts';
import { isAndroidApp, onAppResume } from '../native.ts';
import { markCalendarSynced, purgeTask } from '../task-data.ts';
import { CalendarApiError, createCalendarApi, type CalendarApi } from './api.ts';
import {
  calendarAuthStatus,
  CalendarAuthError,
  getCalendarToken,
  invalidateCalendarToken,
  setCalendarUser,
  subscribeCalendarAuth,
} from './auth.ts';

// The one-way sync, phone to Google Agenda (ADR 0006). It runs on any connected phone, one pass at a time, and only does what the
// task documents say: a task waits while `calendarRev` is ahead of `calendarSyncedRev`, or while it is a tombstone.

const PASS_LIMIT = 25;
const BACKOFF_BASE_MS = 30_000;
const BACKOFF_MAX_MS = 30 * 60_000;
const DEBOUNCE_MS = 1500;
const MORE_MS = 2000;
/** A deleted task keeps its tombstone until the Undo toast is gone: the phone that deleted it can still bring it back. */
const UNDO_GRACE_MS = TOAST_MS + 1000;

export interface SyncDeps {
  tasks: Task[];
  pending: ReadonlySet<string>;
  calendar: HouseholdCalendar | null;
  timeZone: string;
  now: number;
  api: CalendarApi;
  token: () => Promise<string>;
  invalidate: () => Promise<void>;
  markSynced: (id: string, rev: number, ref: CalendarEventRef | null) => Promise<void>;
  purge: (id: string) => void;
  backoff: Map<string, { until: number; attempts: number }>;
}

export interface PassResult {
  acted: number;
  blocked: null | 'consent' | 'noAccess' | 'offline';
  more: boolean;
}

/** Thrown inside a pass to end it with a reason. */
class Stop extends Error {
  blocked: NonNullable<PassResult['blocked']>;
  constructor(blocked: NonNullable<PassResult['blocked']>) {
    super(blocked);
    this.blocked = blocked;
  }
}

function errorCode(e: unknown): string | undefined {
  return typeof e === 'object' && e !== null && typeof (e as { code?: unknown }).code === 'string' ? (e as { code: string }).code : undefined;
}

export async function runSyncPass(d: SyncDeps): Promise<PassResult> {
  if (!d.calendar) return { acted: 0, blocked: null, more: false };
  let waitingForUndo = false;
  const due = d.tasks
    .filter((t) => needsSync(t, d.pending.has(t.id)) && (d.backoff.get(t.id)?.until ?? 0) <= d.now)
    .filter((t) => {
      const young = t.deletedAt !== null && d.now - t.deletedAt < UNDO_GRACE_MS;
      if (young) waitingForUndo = true;
      return !young;
    })
    .sort((a, b) => a.updatedAt - b.updatedAt);
  const batch = due.slice(0, PASS_LIMIT);
  const result: PassResult = { acted: 0, blocked: null, more: due.length > PASS_LIMIT || waitingForUndo };

  let token: string | null = null;
  async function currentToken(): Promise<string> {
    try {
      token ??= await d.token();
      return token;
    } catch (e) {
      if (e instanceof CalendarAuthError && (e.code === 'consent-required' || e.code === 'scope-denied')) throw new Stop('consent');
      throw new Stop('offline');
    }
  }
  /** A refused token is thrown away once and the call repeated with a new one. */
  async function withToken<T>(call: (token: string) => Promise<T>): Promise<T> {
    try {
      return await call(await currentToken());
    } catch (e) {
      if (!(e instanceof CalendarApiError && e.kind === 'auth')) throw e;
      token = null;
      await d.invalidate();
      return call(await currentToken());
    }
  }

  for (const task of batch) {
    const action = planSync(task, d.calendar, d.timeZone);
    if (!action) continue;
    try {
      switch (action.kind) {
        case 'upsert': {
          const { target, body, removeOld } = action;
          const known = task.calendarEvent?.calendarId === target.calendarId && task.calendarEvent.eventId === target.eventId;
          if (removeOld) await withToken((t) => d.api.deleteEvent(t, removeOld));
          await withToken((t) => d.api.upsertEvent(t, target, body, known));
          // Not awaited: offline it only resolves once sent. A task deleted meanwhile leaves an event to take away again.
          d.markSynced(task.id, task.calendarRev, target).catch((e: unknown) => {
            if (errorCode(e) === 'not-found') void withToken((t) => d.api.deleteEvent(t, target)).catch(() => undefined);
          });
          break;
        }
        case 'remove': {
          await withToken((t) => d.api.deleteEvent(t, action.target));
          if (action.thenPurge) d.purge(task.id);
          else d.markSynced(task.id, task.calendarRev, null).catch(() => undefined);
          break;
        }
        case 'purge':
          d.purge(task.id);
          break;
        case 'markSynced':
          d.markSynced(task.id, task.calendarRev, null).catch(() => undefined);
          break;
      }
      d.backoff.delete(task.id);
      result.acted += 1;
    } catch (e) {
      if (e instanceof Stop) {
        result.blocked = e.blocked;
        result.more = false;
        return result;
      }
      if (e instanceof CalendarApiError && e.kind === 'noAccess') {
        result.blocked = 'noAccess';
        result.more = false;
        return result;
      }
      if (e instanceof CalendarApiError && e.kind === 'network') {
        result.blocked = 'offline';
        result.more = false;
        return result;
      }
      // Rate limit, server trouble, a request Google refused: this task waits longer each time, the others go on.
      const attempts = (d.backoff.get(task.id)?.attempts ?? 0) + 1;
      d.backoff.set(task.id, { until: d.now + Math.min(BACKOFF_BASE_MS * 2 ** (attempts - 1), BACKOFF_MAX_MS), attempts });
    }
  }
  return result;
}

/** Milliseconds until the earliest backoff ends, or null when no task is waiting. */
export function nextRetryDelay(waiting: Map<string, { until: number }>, now: number): number | null {
  let next: number | null = null;
  for (const { until } of waiting.values()) if (until > now && (next === null || until - now < next)) next = until - now;
  return next;
}

// Running it.

export interface CalendarSyncState {
  /** Planned tasks (and deleted ones) that the agenda has not caught up with yet. */
  pending: number;
  blocked: PassResult['blocked'];
  lastSyncAt: number | null;
}

const IDLE: CalendarSyncState = { pending: 0, blocked: null, lastSyncAt: null };
let syncState: CalendarSyncState = IDLE;
const stateListeners = new Set<() => void>();
const backoff = new Map<string, { until: number; attempts: number }>();
const api = createCalendarApi();
let email = '';
let running = false;
let rerun = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let stops: (() => void)[] = [];
let blockedCalendarId: string | null = null;

function setState(patch: Partial<CalendarSyncState>): void {
  const next = { ...syncState, ...patch };
  if (next.pending === syncState.pending && next.blocked === syncState.blocked && next.lastSyncAt === syncState.lastSyncAt) return;
  syncState = next;
  stateListeners.forEach((l) => l());
}

export function useCalendarSync(): CalendarSyncState {
  return useSyncExternalStore(
    (listener) => {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },
    () => syncState,
  );
}

function pendingCount(data: DataState): number {
  if (!data.household?.calendar) return 0;
  return data.tasks.filter((t) => (t.purgeAfter ?? null) === null && (t.calendarRev > t.calendarSyncedRev || t.deletedAt !== null)).length;
}

function canRun(data: DataState): boolean {
  return isAndroidApp && calendarAuthStatus() === 'connected' && navigator.onLine && data.status === 'ready' && !!data.household?.calendar;
}

function schedule(delay = DEBOUNCE_MS): void {
  clearTimeout(timer);
  timer = setTimeout(() => void pass(), delay);
}

async function pass(): Promise<void> {
  if (running) {
    rerun = true;
    return;
  }
  const data = getDataState();
  if (!canRun(data)) return;
  running = true;
  try {
    const now = Date.now();
    const result = await runSyncPass({
      tasks: data.tasks,
      pending: data.taskPending,
      calendar: data.household?.calendar ?? null,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      now,
      api,
      token: () => getCalendarToken(email),
      invalidate: invalidateCalendarToken,
      markSynced: markCalendarSynced,
      purge: purgeTask,
      backoff,
    });
    blockedCalendarId = result.blocked ? (data.household?.calendar?.id ?? null) : null;
    setState({ blocked: result.blocked, lastSyncAt: result.acted > 0 ? now : syncState.lastSyncAt, pending: pendingCount(getDataState()) });
    if (result.more) schedule(MORE_MS);
    else if (!result.blocked) {
      // A task waiting out its backoff needs a new pass when the wait ends: nothing else would start one.
      const wait = nextRetryDelay(backoff, Date.now());
      if (wait !== null) schedule(Math.max(DEBOUNCE_MS, wait));
    }
  } finally {
    running = false;
    if (rerun) {
      rerun = false;
      schedule();
    }
  }
}

/** Something that may unblock a stopped sync: reconnecting, the network, the app coming back. */
function retry(): void {
  setState({ blocked: null });
  blockedCalendarId = null;
  schedule();
}

function onData(): void {
  const data = getDataState();
  setState({ pending: pendingCount(data) });
  // While stopped for a reason (consent, no access, offline) only a real change of agenda is worth another try.
  if (syncState.blocked && blockedCalendarId === (data.household?.calendar?.id ?? null)) return;
  if (canRun(data)) schedule();
}

/** Starts the sync of this phone. Call it once the household data runs; `stopCalendarSync` undoes it. */
export function startCalendarSync(userEmail: string): void {
  stopCalendarSync();
  email = userEmail;
  setCalendarUser(writeContext().uid);
  stops = [
    subscribeData(onData),
    subscribeCalendarAuth(retry),
    onAppResume(retry),
  ];
  window.addEventListener('online', retry);
  stops.push(() => window.removeEventListener('online', retry));
  onData();
}

export function stopCalendarSync(): void {
  stops.forEach((stop) => stop());
  stops = [];
  clearTimeout(timer);
  rerun = false;
  backoff.clear();
  blockedCalendarId = null;
  setCalendarUser(null);
  setState({ ...IDLE });
}

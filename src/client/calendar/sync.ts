import { useSyncExternalStore } from 'react';
import { needsSync, planSync } from '../../shared/calendar-event.ts';
import type { AgendaRef, CalendarEventRef, Task, TaskScope } from '../../shared/types.ts';
import { getDataState, subscribeData, writeContext, type DataState } from '../data.ts';
import { TOAST_MS } from '../feedback.ts';
import { isAndroidApp, onAppResume } from '../native.ts';
import { agendaFor, markCalendarSynced, purgeTask } from '../task-data.ts';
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
  calendar: AgendaRef | null;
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

const scopes = ['household', 'personal'] as const;

export interface ScopeRun extends Pick<SyncDeps, 'tasks' | 'pending' | 'calendar' | 'backoff'> {
  scope: TaskScope;
}

export type ScopeDeps = Omit<SyncDeps, keyof ScopeRun | 'markSynced' | 'purge'> & {
  markSynced: (scope: TaskScope, id: string, rev: number, ref: CalendarEventRef | null) => Promise<void>;
  purge: (scope: TaskScope, id: string) => void;
};

/** Consent and connectivity affect both agendas. Write access belongs to one agenda only. */
export async function runScopes(runs: ScopeRun[], deps: ScopeDeps): Promise<Partial<Record<TaskScope, PassResult>>> {
  const results: Partial<Record<TaskScope, PassResult>> = {};
  const sharedId = runs.find((r) => r.scope === 'household')?.calendar?.id;
  for (const scope of scopes) {
    const run = runs.find((r) => r.scope === scope);
    if (!run?.calendar || (scope === 'personal' && run.calendar.id === sharedId)) continue;
    const blocked = results.household?.blocked;
    if (blocked === 'offline' || blocked === 'consent') {
      results[scope] = { acted: 0, blocked, more: false };
      continue;
    }
    results[scope] = await runSyncPass({
      ...deps,
      ...run,
      markSynced: (id, rev, ref) => deps.markSynced(scope, id, rev, ref),
      purge: (id) => deps.purge(scope, id),
    });
  }
  return results;
}

// Running it.

export interface ScopeSyncState {
  pending: number;
  blocked: PassResult['blocked'];
}

export interface CalendarSyncState {
  household: ScopeSyncState;
  personal: ScopeSyncState;
  lastSyncAt: number | null;
}

const IDLE: CalendarSyncState = {
  household: { pending: 0, blocked: null },
  personal: { pending: 0, blocked: null },
  lastSyncAt: null,
};
let syncState: CalendarSyncState = IDLE;
const stateListeners = new Set<() => void>();
const backoff: Record<TaskScope, ScopeRun['backoff']> = { household: new Map(), personal: new Map() };
const api = createCalendarApi();
let email = '';
let running = false;
let rerun = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let stops: (() => void)[] = [];
const blockedAgenda: Record<TaskScope, string | null> = { household: null, personal: null };
let session = 0;

function setState(patch: Partial<CalendarSyncState>): void {
  const next = { ...syncState, ...patch };
  if (next.lastSyncAt === syncState.lastSyncAt && scopes.every((scope) =>
    next[scope].pending === syncState[scope].pending && next[scope].blocked === syncState[scope].blocked)) return;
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

function scopeState(scope: TaskScope, data: DataState): ScopeSyncState {
  const calendar = agendaFor(scope, data);
  const tasks = scope === 'personal' ? data.personalTasks : data.tasks;
  if (calendar?.id !== blockedAgenda[scope]) blockedAgenda[scope] = null;
  return {
    pending: calendar ? tasks.filter((t) => needsSync(t, false)).length : 0,
    blocked: blockedAgenda[scope] ? syncState[scope].blocked : null,
  };
}

function canRun(data: DataState): boolean {
  return isAndroidApp && calendarAuthStatus() === 'connected' && navigator.onLine && data.status === 'ready'
    && !!(data.household?.calendar || data.personalCalendar);
}

function available(scope: TaskScope, data: DataState): boolean {
  const calendar = agendaFor(scope, data);
  return !!calendar && calendar.id !== blockedAgenda[scope];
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
  const runs: ScopeRun[] = scopes.filter((scope) => available(scope, data)).map((scope) => ({
    scope,
    tasks: scope === 'personal' ? data.personalTasks : data.tasks,
    pending: scope === 'personal' ? data.personalPending : data.taskPending,
    calendar: agendaFor(scope, data),
    backoff: backoff[scope],
  }));
  if (!runs.length) return;
  running = true;
  const started = session;
  function checkSession() {
    if (started !== session) throw new Stop('offline');
  }
  const personalId = agendaFor('personal', data)?.id;
  try {
    const now = Date.now();
    const results = await runScopes(runs, {
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      now,
      api: {
        ...api,
        upsertEvent(token, ref, body, known) {
          // A household change may have arrived while waiting for Google or the first scope.
          checkSession();
          if (ref.calendarId === personalId && agendaFor('personal', getDataState())?.id !== personalId) {
            throw new Stop('noAccess');
          }
          return api.upsertEvent(token, ref, body, known);
        },
        deleteEvent(token, ref) {
          checkSession();
          return api.deleteEvent(token, ref);
        },
      },
      token: () => {
        checkSession();
        return getCalendarToken(email);
      },
      invalidate: () => {
        checkSession();
        return invalidateCalendarToken();
      },
      markSynced: (scope, id, rev, ref) => started === session ? markCalendarSynced(scope, id, rev, ref) : Promise.resolve(),
      purge: (scope, id) => { if (started === session) purgeTask(scope, id); },
    });
    if (session !== started) return;
    const latest = getDataState();
    const next = { ...syncState };
    for (const run of runs) {
      const result = results[run.scope];
      if (!result || agendaFor(run.scope, latest)?.id !== run.calendar?.id) continue;
      blockedAgenda[run.scope] = result.blocked ? run.calendar!.id : null;
      next[run.scope] = { ...scopeState(run.scope, latest), blocked: result.blocked };
      if (result.acted > 0) next.lastSyncAt = now;
    }
    setState(next);
    if (Object.values(results).some((r) => r.more)) schedule(MORE_MS);
    else if (!rerun) {
      // Keep the earliest retry across both agendas without delaying an incoming change.
      const wait = Math.min(...scopes.filter((scope) => available(scope, latest))
        .map((scope) => nextRetryDelay(backoff[scope], Date.now()) ?? Infinity));
      if (Number.isFinite(wait)) schedule(Math.max(DEBOUNCE_MS, wait));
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
  for (const scope of scopes) blockedAgenda[scope] = null;
  setState({ household: { ...syncState.household, blocked: null }, personal: { ...syncState.personal, blocked: null } });
  schedule();
}

function onData(): void {
  const data = getDataState();
  setState({ household: scopeState('household', data), personal: scopeState('personal', data) });
  if (canRun(data) && scopes.some((scope) => available(scope, data))) {
    if (running) rerun = true;
    else schedule();
  }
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
  session++;
  for (const scope of scopes) {
    backoff[scope] = new Map();
    blockedAgenda[scope] = null;
  }
  setCalendarUser(null);
  setState({ ...IDLE });
}

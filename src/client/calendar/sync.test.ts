import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eventIdFor } from '../../shared/calendar-event.ts';
import { makeTask } from '../../shared/test-helpers.ts';
import type { CalendarEventRef, HouseholdCalendar, Task } from '../../shared/types.ts';
import { TOAST_MS } from '../feedback.ts';
import { CalendarApiError, createCalendarApi, type CalendarApi } from './api.ts';
import { CalendarAuthError } from './auth.ts';
import { nextRetryDelay, runScopes, runSyncPass, type ScopeRun, type SyncDeps } from './sync.ts';

vi.mock('../data.ts', () => ({ getDataState: () => ({}), subscribeData: () => () => {}, writeContext: () => ({ hid: 'h1', uid: 'u1' }) }));
vi.mock('../native.ts', () => ({ isAndroidApp: true, onAppResume: () => () => {} }));
vi.mock('../task-data.ts', () => ({ markCalendarSynced: vi.fn(), purgeTask: vi.fn() }));

const cal: HouseholdCalendar = { id: 'cal-a', name: 'Famille', setBy: 'u1', setAt: 1 };
const other: HouseholdCalendar = { id: 'cal-b', name: 'Autre', setBy: 'u1', setAt: 1 };
const slot = { date: '2026-12-20', time: '10:00', durationMin: 60 };
const NOW = 1_000_000;

function planned(id: string, over: Partial<Task> = {}): Task {
  return makeTask(id, { id, slot, calendarRev: 2, updatedAt: 10, ...over });
}

function fakeApi(): CalendarApi & { upsertEvent: ReturnType<typeof vi.fn>; deleteEvent: ReturnType<typeof vi.fn> } {
  return {
    listWritableCalendars: vi.fn(() => Promise.resolve([])),
    upsertEvent: vi.fn(() => Promise.resolve()),
    deleteEvent: vi.fn(() => Promise.resolve()),
  };
}

function deps(over: Partial<SyncDeps> = {}) {
  const api = fakeApi();
  const d: SyncDeps = {
    tasks: [],
    pending: new Set(),
    calendar: cal,
    timeZone: 'Europe/Paris',
    now: NOW,
    api,
    token: vi.fn(() => Promise.resolve('tok')),
    invalidate: vi.fn(() => Promise.resolve()),
    markSynced: vi.fn(() => Promise.resolve()),
    purge: vi.fn(),
    backoff: new Map(),
    ...over,
  };
  return { d, api: d.api as ReturnType<typeof fakeApi> };
}

describe('runSyncPass', () => {
  let ref: CalendarEventRef;
  beforeEach(() => {
    ref = { calendarId: 'cal-a', eventId: 'todoold' };
  });

  it('does nothing without an agenda', async () => {
    const { d, api } = deps({ calendar: null, tasks: [planned('t1')] });
    expect(await runSyncPass(d)).toEqual({ acted: 0, blocked: null, more: false });
    expect(api.upsertEvent).not.toHaveBeenCalled();
  });

  it('skips tasks with a write not yet sent, and tasks already synced', async () => {
    const { d, api } = deps({ tasks: [planned('t1'), planned('t2', { calendarSyncedRev: 2 })], pending: new Set(['t1']) });
    expect((await runSyncPass(d)).acted).toBe(0);
    expect(api.upsertEvent).not.toHaveBeenCalled();
  });

  it('inserts, then records the revision it read', async () => {
    const { d, api } = deps({ tasks: [planned('t1')] });
    const result = await runSyncPass(d);
    const target = { calendarId: 'cal-a', eventId: eventIdFor('t1') };
    expect(api.upsertEvent).toHaveBeenCalledWith('tok', target, expect.objectContaining({ summary: 't1' }), false);
    expect(d.markSynced).toHaveBeenCalledWith('t1', 2, target);
    expect(result).toEqual({ acted: 1, blocked: null, more: false });
  });

  it('updates a known event with a patch first', async () => {
    const { d, api } = deps({ tasks: [planned('t1', { calendarEvent: ref })] });
    await runSyncPass(d);
    expect(api.upsertEvent).toHaveBeenCalledWith('tok', ref, expect.anything(), true);
  });

  it('removes the event of a task taken off the planning, keeping the task', async () => {
    const { d, api } = deps({ tasks: [planned('t1', { slot: null, calendarEvent: ref })] });
    await runSyncPass(d);
    expect(api.deleteEvent).toHaveBeenCalledWith('tok', ref);
    expect(d.markSynced).toHaveBeenCalledWith('t1', 2, null);
    expect(d.purge).not.toHaveBeenCalled();
  });

  it('deletes the event of a tombstone, then purges it, once the Undo time has passed', async () => {
    const task = planned('t1', { deletedAt: NOW - TOAST_MS - 2000, calendarEvent: ref });
    const { d, api } = deps({ tasks: [task] });
    await runSyncPass(d);
    expect(api.deleteEvent).toHaveBeenCalledWith('tok', ref);
    expect(d.purge).toHaveBeenCalledWith('t1');
  });

  it('leaves a fresh tombstone to the Undo, and asks to come back', async () => {
    const { d, api } = deps({ tasks: [planned('t1', { deletedAt: NOW - 1000, calendarEvent: ref })] });
    const result = await runSyncPass(d);
    expect(api.deleteEvent).not.toHaveBeenCalled();
    expect(d.purge).not.toHaveBeenCalled();
    expect(result).toEqual({ acted: 0, blocked: null, more: true });
  });

  it('leaves tasks that carry an Undo timer to the phone that deleted them', async () => {
    const { d, api } = deps({ tasks: [planned('t1', { deletedAt: 1, purgeAfter: 5, calendarEvent: ref })] });
    await runSyncPass(d);
    expect(api.deleteEvent).not.toHaveBeenCalled();
    expect(d.purge).not.toHaveBeenCalled();
  });

  it('takes away the event when the task was deleted while it was being sent', async () => {
    const gone = Object.assign(new Error('missing'), { code: 'not-found' });
    const { d, api } = deps({ tasks: [planned('t1')], markSynced: vi.fn(() => Promise.reject(gone)) });
    await runSyncPass(d);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.deleteEvent).toHaveBeenCalledWith('tok', { calendarId: 'cal-a', eventId: eventIdFor('t1') });
  });

  it('on a 401 forgets the token and retries once with a new one', async () => {
    const api = fakeApi();
    api.upsertEvent.mockRejectedValueOnce(new CalendarApiError('auth', 401, null));
    const token = vi.fn().mockResolvedValueOnce('old').mockResolvedValueOnce('new');
    const { d } = deps({ api, token, tasks: [planned('t1')] });
    const result = await runSyncPass(d);
    expect(d.invalidate).toHaveBeenCalledTimes(1);
    expect(api.upsertEvent).toHaveBeenCalledTimes(2);
    expect(api.upsertEvent.mock.calls[1]![0]).toBe('new');
    expect(result.acted).toBe(1);
  });

  it('stops as blocked "consent" when Google needs the user again', async () => {
    const token = vi.fn().mockRejectedValue(new CalendarAuthError('consent-required'));
    const { d, api } = deps({ token, tasks: [planned('t1'), planned('t2')] });
    expect(await runSyncPass(d)).toEqual({ acted: 0, blocked: 'consent', more: false });
    expect(api.upsertEvent).not.toHaveBeenCalled();
  });

  it('stops as blocked "noAccess" and leaves the rest', async () => {
    const api = fakeApi();
    api.upsertEvent.mockRejectedValue(new CalendarApiError('noAccess', 403, null));
    const { d } = deps({ api, tasks: [planned('t1'), planned('t2')] });
    expect(await runSyncPass(d)).toEqual({ acted: 0, blocked: 'noAccess', more: false });
    expect(api.upsertEvent).toHaveBeenCalledTimes(1);
  });

  it('stops as offline on a network failure', async () => {
    const api = fakeApi();
    api.upsertEvent.mockRejectedValue(new CalendarApiError('network', 0, null));
    const { d } = deps({ api, tasks: [planned('t1')] });
    expect((await runSyncPass(d)).blocked).toBe('offline');
  });

  it('backs off a task that Google asks to retry, doubling the wait, and goes on with the others', async () => {
    const api = fakeApi();
    api.upsertEvent.mockRejectedValueOnce(new CalendarApiError('retry', 429, null));
    const { d } = deps({ api, tasks: [planned('t1', { updatedAt: 1 }), planned('t2', { updatedAt: 2 })] });
    const first = await runSyncPass(d);
    expect(first.acted).toBe(1);
    expect(d.backoff.get('t1')).toEqual({ until: NOW + 30_000, attempts: 1 });
    // Not yet: only t2 was done, and t1 is waiting.
    api.upsertEvent.mockClear();
    d.tasks = [planned('t1', { updatedAt: 1 })];
    expect((await runSyncPass({ ...d, now: NOW + 29_000 })).acted).toBe(0);
    expect(api.upsertEvent).not.toHaveBeenCalled();
    api.upsertEvent.mockRejectedValueOnce(new CalendarApiError('retry', 500, null));
    await runSyncPass({ ...d, now: NOW + 30_000 });
    expect(d.backoff.get('t1')).toEqual({ until: NOW + 30_000 + 60_000, attempts: 2 });
  });

  it('caps the wait at 30 minutes', async () => {
    const api = fakeApi();
    api.upsertEvent.mockRejectedValue(new CalendarApiError('retry', 500, null));
    const { d } = deps({ api, tasks: [planned('t1')], backoff: new Map([['t1', { until: 0, attempts: 20 }]]) });
    await runSyncPass(d);
    expect(d.backoff.get('t1')!.until).toBe(NOW + 30 * 60_000);
  });

  it('does at most 25 tasks, oldest first, and says there is more', async () => {
    const tasks = Array.from({ length: 30 }, (_, i) => planned(`t${i}`, { updatedAt: 100 - i }));
    const { d, api } = deps({ tasks });
    const result = await runSyncPass(d);
    expect(result).toEqual({ acted: 25, blocked: null, more: true });
    expect(api.upsertEvent.mock.calls[0]![1].eventId).toBe(eventIdFor('t29'));
  });

  it('deletes the event of the old agenda before writing to the new one', async () => {
    const order: string[] = [];
    const api = fakeApi();
    api.deleteEvent.mockImplementation(() => { order.push('delete'); return Promise.resolve(); });
    api.upsertEvent.mockImplementation(() => { order.push('upsert'); return Promise.resolve(); });
    const { d } = deps({ api, calendar: other, tasks: [planned('t1', { calendarEvent: ref })] });
    await runSyncPass(d);
    expect(order).toEqual(['delete', 'upsert']);
    expect(api.deleteEvent).toHaveBeenCalledWith('tok', ref);
    expect(d.markSynced).toHaveBeenCalledWith('t1', 2, { calendarId: 'cal-b', eventId: eventIdFor('t1') });
  });

  it('two phones at once on one task: one insert, one 409 then patch', async () => {
    const events = new Set<string>();
    const methods: string[] = [];
    const fetchFn = (async (_url: string, init: RequestInit) => {
      methods.push(init.method!);
      await Promise.resolve();
      if (init.method === 'POST') {
        const id = (JSON.parse(String(init.body)) as { id: string }).id;
        if (events.has(id)) return new Response('{}', { status: 409 });
        events.add(id);
      }
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const tasks = [planned('t1')];
    const one = deps({ api: createCalendarApi(fetchFn), tasks });
    const two = deps({ api: createCalendarApi(fetchFn), tasks });
    const [a, b] = await Promise.all([runSyncPass(one.d), runSyncPass(two.d)]);
    expect(a.acted + b.acted).toBe(2);
    expect(methods.filter((m) => m === 'POST')).toHaveLength(2);
    expect(methods.filter((m) => m === 'PATCH')).toHaveLength(1);
    expect(events.size).toBe(1);
  });
});

describe('nextRetryDelay', () => {
  it('gives the wait until the earliest backoff ends, and null when nothing waits', () => {
    expect(nextRetryDelay(new Map(), NOW)).toBeNull();
    const waiting = new Map([['a', { until: NOW + 60_000 }], ['b', { until: NOW + 30_000 }], ['c', { until: NOW - 5 }]]);
    expect(nextRetryDelay(waiting, NOW)).toBe(30_000);
  });
});

describe('runScopes', () => {
  function pair() {
    const { d, api } = deps();
    const shared: ScopeRun = { scope: 'household', tasks: [planned('t1')], calendar: cal, pending: new Set(), backoff: new Map() };
    const personal: ScopeRun = {
      scope: 'personal', tasks: [planned('t1')], calendar: { id: 'cal-p', name: 'Perso' }, pending: new Set(), backoff: new Map(),
    };
    return { shared, personal, api, common: { ...d, markSynced: vi.fn(async () => {}), purge: vi.fn() } };
  }

  it('uses the personal agenda and records the revision on the personal task', async () => {
    const { personal, common, api } = pair();
    await runScopes([personal], common);
    const ref = { calendarId: 'cal-p', eventId: eventIdFor('t1') };
    expect(api.upsertEvent).toHaveBeenCalledWith('tok', ref, expect.anything(), false);
    expect(common.markSynced).toHaveBeenCalledWith('personal', 't1', 2, ref);
  });

  it.each(['consent', 'offline'] as const)('propagates %s to personal without running it', async (blocked) => {
    const { shared, personal, common, api } = pair();
    common.token = vi.fn().mockRejectedValue(new CalendarAuthError(blocked === 'consent' ? 'consent-required' : 'failed'));
    const result = await runScopes([personal, shared], common);
    expect(result.household?.blocked).toBe(blocked);
    expect(result.personal?.blocked).toBe(blocked);
    expect(common.token).toHaveBeenCalledTimes(1);
    expect(api.upsertEvent).not.toHaveBeenCalled();
  });

  it('continues with personal after a household access error', async () => {
    const { shared, personal, common, api } = pair();
    api.upsertEvent.mockRejectedValueOnce(new CalendarApiError('noAccess', 403, null));
    const result = await runScopes([personal, shared], common);
    expect(result.household?.blocked).toBe('noAccess');
    expect(result.personal?.acted).toBe(1);
  });

  it('skips missing agendas and never sends personal tasks to the household agenda', async () => {
    const { shared, personal, common, api } = pair();
    expect(await runScopes([{ ...shared, calendar: null }], common)).toEqual({});
    const result = await runScopes([shared, { ...personal, calendar: cal }], common);
    expect(result.personal).toBeUndefined();
    expect(api.upsertEvent).toHaveBeenCalledTimes(1);
    expect(common.markSynced).toHaveBeenCalledWith('household', 't1', 2, expect.anything());
  });

  it('does not delay a personal task with the same id as a backed-off household task', async () => {
    const { shared, personal, common } = pair();
    shared.backoff.set('t1', { until: NOW + 1000, attempts: 1 });
    const result = await runScopes([shared, personal], common);
    expect(result.household?.acted).toBe(0);
    expect(result.personal?.acted).toBe(1);
  });
});

import { describe, expect, it } from 'vitest';
import { eventBody } from '../../shared/calendar-event.ts';
import { makeTask } from '../../shared/test-helpers.ts';
import { CalendarApiError, createCalendarApi } from './api.ts';

const ref = { calendarId: 'cal@group.example', eventId: 'todoabc' };
const body = eventBody(makeTask('A', { id: 't1', slot: { date: '2026-12-20', time: '10:00', durationMin: 60 } }), 'Europe/Paris');

interface Call {
  method: string;
  url: string;
  auth: string | null;
  body: Record<string, unknown> | null;
}

/** A fake Google: answers are consumed in order. */
function fake(...replies: (number | { status: number; json?: unknown } | 'throw')[]) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({
      method: init.method ?? 'GET',
      url,
      auth: (init.headers as Record<string, string>).Authorization ?? null,
      body: init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null,
    });
    const reply = replies.shift() ?? 200;
    if (reply === 'throw') throw new TypeError('Failed to fetch');
    const { status, json } = typeof reply === 'number' ? { status: reply, json: undefined } : reply;
    return new Response(status === 204 ? null : JSON.stringify(json ?? {}), { status });
  }) as unknown as typeof fetch;
  return { calls, api: createCalendarApi(fetchFn) };
}

async function failure(promise: Promise<unknown>): Promise<CalendarApiError> {
  try {
    await promise;
  } catch (e) {
    return e as CalendarApiError;
  }
  throw new Error('Expected a failure');
}

describe('upsertEvent', () => {
  it('inserts with the fixed id, the reminders off and the token', async () => {
    const { calls, api } = fake(200);
    await api.upsertEvent('tok', ref, body, false);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'POST', url: 'https://www.googleapis.com/calendar/v3/calendars/cal%40group.example/events', auth: 'Bearer tok' });
    expect(calls[0]!.body).toMatchObject({ id: 'todoabc', reminders: { useDefault: false, overrides: [] }, status: 'confirmed' });
    expect('colorId' in calls[0]!.body!).toBe(false);
  });

  it('on a 409 patches the whole event and confirms it', async () => {
    const { calls, api } = fake(409, 200);
    await api.upsertEvent('tok', ref, body, false);
    expect(calls.map((c) => c.method)).toEqual(['POST', 'PATCH']);
    expect(calls[1]!.url).toBe('https://www.googleapis.com/calendar/v3/calendars/cal%40group.example/events/todoabc');
    expect(calls[1]!.body).toMatchObject({ status: 'confirmed', location: null, colorId: null });
    expect('reminders' in calls[1]!.body!).toBe(false);
  });

  it('a patch clears the other kind of start and end, so a timed event can turn all-day and back', async () => {
    const allDay = eventBody(makeTask('A', { id: 't1', slot: { date: '2026-12-20', time: null, durationMin: 60 } }), 'Europe/Paris');
    const { calls, api } = fake(200, 200);
    await api.upsertEvent('tok', ref, allDay, true);
    await api.upsertEvent('tok', ref, body, true);
    expect(calls[0]!.body).toMatchObject({ start: { date: '2026-12-20', dateTime: null, timeZone: null }, end: { date: '2026-12-21', dateTime: null, timeZone: null } });
    expect(calls[1]!.body).toMatchObject({ start: { dateTime: '2026-12-20T10:00:00', timeZone: 'Europe/Paris', date: null } });
  });

  it('patches first when the event is known, and falls back to insert on 404', async () => {
    const { calls, api } = fake(404, 200);
    await api.upsertEvent('tok', ref, body, true);
    expect(calls.map((c) => c.method)).toEqual(['PATCH', 'POST']);
  });

  it('stops after a successful patch', async () => {
    const { calls, api } = fake(200);
    await api.upsertEvent('tok', ref, body, true);
    expect(calls).toHaveLength(1);
  });

  it('reports an unknown agenda on insert as noAccess', async () => {
    const { api } = fake(404);
    expect((await failure(api.upsertEvent('tok', ref, body, false))).kind).toBe('noAccess');
  });
});

describe('deleteEvent', () => {
  it('counts 204, 404 and 410 as deleted', async () => {
    for (const status of [204, 404, 410]) {
      const { calls, api } = fake(status);
      await expect(api.deleteEvent('tok', ref)).resolves.toBeUndefined();
      expect(calls[0]!.method).toBe('DELETE');
    }
  });
});

describe('error mapping', () => {
  const forbidden = (reason: string) => ({ status: 403, json: { error: { errors: [{ reason }] } } });
  it.each([
    [401, 'auth'],
    [403, 'noAccess'],
    [429, 'retry'],
    [500, 'retry'],
    [503, 'retry'],
  ] as const)('maps %i to %s', async (status, kind) => {
    const { api } = fake(status);
    const error = await failure(api.deleteEvent('tok', ref));
    expect(error).toBeInstanceOf(CalendarApiError);
    expect(error.kind).toBe(kind);
    expect(error.status).toBe(status);
  });

  it('treats a 403 rate limit as retry and keeps the reason', async () => {
    const { api } = fake(forbidden('rateLimitExceeded'));
    const error = await failure(api.deleteEvent('tok', ref));
    expect(error.kind).toBe('retry');
    expect(error.reason).toBe('rateLimitExceeded');
  });

  it('treats a 403 forbidden as noAccess', async () => {
    const { api } = fake(forbidden('forbiddenForNonOrganizer'));
    expect((await failure(api.deleteEvent('tok', ref))).kind).toBe('noAccess');
  });

  it('maps a failed fetch to network', async () => {
    const { api } = fake('throw');
    expect((await failure(api.deleteEvent('tok', ref))).kind).toBe('network');
  });
});

describe('listWritableCalendars', () => {
  it('follows the pages and names agendas', async () => {
    const { calls, api } = fake(
      { status: 200, json: { items: [{ id: 'a', summary: 'Perso', primary: true }], nextPageToken: 'next 1' } },
      { status: 200, json: { items: [{ id: 'b', summary: 'Famille', summaryOverride: 'Notre famille' }, { id: 'c' }] } },
    );
    const list = await api.listWritableCalendars('tok');
    expect(list).toEqual([
      { id: 'a', name: 'Perso', primary: true },
      { id: 'b', name: 'Notre famille', primary: false },
      { id: 'c', name: 'c', primary: false },
    ]);
    expect(calls[0]!.url).toContain('minAccessRole=writer');
    expect(calls[1]!.url).toContain('pageToken=next%201');
  });
});

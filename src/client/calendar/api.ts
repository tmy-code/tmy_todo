import { INSERT_ONLY, type EventBody } from '../../shared/calendar-event.ts';
import type { CalendarEventRef } from '../../shared/types.ts';

// The few Google Calendar calls the app makes, straight from the phone with the user's OAuth token (ADR 0006). No API key.

const BASE = 'https://www.googleapis.com/calendar/v3';
const RATE_REASONS = ['rateLimitExceeded', 'userRateLimitExceeded', 'quotaExceeded', 'dailyLimitExceeded'];

export type CalendarApiErrorKind = 'auth' | 'noAccess' | 'notFound' | 'conflict' | 'retry' | 'network';

export class CalendarApiError extends Error {
  status: number;
  reason: string | null;
  kind: CalendarApiErrorKind;
  constructor(kind: CalendarApiErrorKind, status: number, reason: string | null) {
    super(`Calendar ${kind} (${status})`);
    this.name = 'CalendarApiError';
    this.kind = kind;
    this.status = status;
    this.reason = reason;
  }
}

export interface WritableCalendar {
  id: string;
  name: string;
  primary: boolean;
}

export interface CalendarApi {
  /** The agendas the account can write to, following pages. */
  listWritableCalendars(token: string): Promise<WritableCalendar[]>;
  /** Creates or updates the event. `knownToExist`: try the update first (the usual case once an event was made). */
  upsertEvent(token: string, ref: CalendarEventRef, body: EventBody, knownToExist: boolean): Promise<void>;
  /** An event already gone (404, 410) counts as deleted. */
  deleteEvent(token: string, ref: CalendarEventRef): Promise<void>;
}

interface Reply {
  status: number;
  json: unknown;
}

function kindOf(status: number, reason: string | null): CalendarApiErrorKind {
  if (status === 401) return 'auth';
  if (status === 403) return reason && RATE_REASONS.includes(reason) ? 'retry' : 'noAccess';
  if (status === 404 || status === 410) return 'notFound';
  if (status === 409) return 'conflict';
  // 429, 5xx, and a rejected request (400): wait and try again rather than block everything.
  return 'retry';
}

function reasonOf(json: unknown): string | null {
  const error = (json as { error?: { errors?: { reason?: unknown }[]; status?: unknown } } | null)?.error;
  const reason = error?.errors?.[0]?.reason ?? error?.status;
  return typeof reason === 'string' ? reason : null;
}

export function createCalendarApi(fetchFn: typeof fetch = (...args) => fetch(...args)): CalendarApi {
  async function request(token: string, method: string, path: string, body?: unknown, okStatuses: number[] = []): Promise<Reply> {
    let response: Response;
    try {
      response = await fetchFn(`${BASE}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      if (e instanceof TypeError) throw new CalendarApiError('network', 0, null);
      throw e;
    }
    const json: unknown = await response.json().catch(() => null);
    if (response.ok || okStatuses.includes(response.status)) return { status: response.status, json };
    const reason = reasonOf(json);
    throw new CalendarApiError(kindOf(response.status, reason), response.status, reason);
  }

  const eventPath = (ref: CalendarEventRef) => `/calendars/${encodeURIComponent(ref.calendarId)}/events/${encodeURIComponent(ref.eventId)}`;
  const eventsPath = (calendarId: string) => `/calendars/${encodeURIComponent(calendarId)}/events`;

  /** A patch only changes what it carries: send empty values to clear a place or a colour that was removed. */
  function patchBody(body: EventBody) {
    return { ...body, location: body.location ?? null, start: patchTime(body.start), end: patchTime(body.end) };
  }

  /** Google merges a patched start or end with the old one: clear the other kind, or a timed event turned all-day (or back)
   * would carry both `date` and `dateTime` and be refused. */
  function patchTime(time: EventBody['start']) {
    return 'date' in time ? { date: time.date, dateTime: null, timeZone: null } : { ...time, date: null };
  }

  async function patch(token: string, ref: CalendarEventRef, body: EventBody): Promise<void> {
    await request(token, 'PATCH', eventPath(ref), patchBody(body));
  }

  async function insert(token: string, ref: CalendarEventRef, body: EventBody): Promise<void> {
    const { colorId, ...rest } = body;
    const payload = { ...rest, ...(colorId === null ? {} : { colorId }), ...INSERT_ONLY, id: ref.eventId };
    try {
      await request(token, 'POST', eventsPath(ref.calendarId), payload);
    } catch (e) {
      if (e instanceof CalendarApiError && e.kind === 'conflict') {
        // Exists already, or was deleted (cancelled events keep their id): update it, and confirm it again.
        await patch(token, ref, body).catch((error: unknown) => {
          throw error instanceof CalendarApiError && error.kind === 'notFound' ? new CalendarApiError('noAccess', error.status, error.reason) : error;
        });
        return;
      }
      // The agenda itself is unknown or not shared with this account.
      if (e instanceof CalendarApiError && e.kind === 'notFound') throw new CalendarApiError('noAccess', e.status, e.reason);
      throw e;
    }
  }

  return {
    async listWritableCalendars(token) {
      const out: WritableCalendar[] = [];
      let pageToken = '';
      do {
        const query = `minAccessRole=writer&maxResults=250${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
        const { json } = await request(token, 'GET', `/users/me/calendarList?${query}`);
        const page = json as { items?: { id: string; summary?: string; summaryOverride?: string; primary?: boolean }[]; nextPageToken?: string };
        for (const item of page.items ?? []) {
          out.push({ id: item.id, name: item.summaryOverride || item.summary || item.id, primary: item.primary === true });
        }
        pageToken = page.nextPageToken ?? '';
      } while (pageToken);
      return out;
    },

    async upsertEvent(token, ref, body, knownToExist) {
      if (knownToExist) {
        try {
          await patch(token, ref, body);
          return;
        } catch (e) {
          if (!(e instanceof CalendarApiError && e.kind === 'notFound')) throw e;
        }
      }
      await insert(token, ref, body);
    },

    async deleteEvent(token, ref) {
      try {
        await request(token, 'DELETE', eventPath(ref));
      } catch (e) {
        if (e instanceof CalendarApiError && e.kind === 'notFound') return;
        throw e;
      }
    },
  };
}

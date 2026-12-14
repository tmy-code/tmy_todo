import { useSyncExternalStore } from 'react';
import { CALENDAR_SCOPES } from '../../shared/calendar-event.ts';
import { errorCode } from '../updater/plugin.ts';
import { isAndroidApp } from '../native.ts';
import { CalendarAuth } from './plugin.ts';

// The phone's connection to Google Calendar (ADR 0006). The access token lives in memory only: never in Firestore,
// localStorage or the logs. What is saved is a flag "this phone is connected", keyed by user like the household id.

export type CalendarAuthStatus = 'unavailable' | 'disconnected' | 'connected' | 'needsConsent';
export type CalendarAuthErrorCode = 'consent-required' | 'cancelled' | 'scope-denied' | 'failed' | 'unavailable';

export class CalendarAuthError extends Error {
  code: CalendarAuthErrorCode;
  constructor(code: CalendarAuthErrorCode) {
    super(code);
    this.name = 'CalendarAuthError';
    this.code = code;
  }
}

export const CALENDAR_KEY = 'tmy_todo.calendar';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
/** Google's tokens last an hour; reusing one for 50 minutes saves a round trip to Play services on every pass. */
const TOKEN_MS = 50 * 60 * 1000;

let uid: string | null = null;
let needsConsent = false;
let cache: { token: string; at: number } | null = null;
let inFlight: Promise<string> | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((l) => l());
}

function flagFor(user: string | null): boolean {
  return !!user && localStorage.getItem(CALENDAR_KEY) === user;
}

export function calendarAuthStatus(): CalendarAuthStatus {
  if (!isAndroidApp) return 'unavailable';
  if (!flagFor(uid)) return 'disconnected';
  return needsConsent ? 'needsConsent' : 'connected';
}

export function subscribeCalendarAuth(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCalendarAuth(): { status: CalendarAuthStatus } {
  const status = useSyncExternalStore(subscribeCalendarAuth, calendarAuthStatus);
  return { status };
}

/** Tells this module who is signed in, so the saved flag is read for that user only. */
export function setCalendarUser(user: string | null): void {
  if (uid === user) return;
  uid = user;
  needsConsent = false;
  cache = null;
  notify();
}

function toError(e: unknown): CalendarAuthError {
  const code = errorCode(e);
  if (code === 'consent-required' || code === 'cancelled' || code === 'scope-denied') return new CalendarAuthError(code);
  return new CalendarAuthError('failed');
}

async function authorize(email: string, interactive: boolean): Promise<string> {
  try {
    const { accessToken } = await CalendarAuth.authorize({ scopes: [...CALENDAR_SCOPES], account: email || undefined, interactive });
    cache = { token: accessToken, at: Date.now() };
    return accessToken;
  } catch (e) {
    throw toError(e);
  }
}

/** Opens Google's consent screen (the first time) and marks this phone as connected. Needs a tap: never call it by itself. */
export async function connectCalendar(email: string): Promise<void> {
  if (!isAndroidApp) throw new CalendarAuthError('unavailable');
  if (!uid) throw new CalendarAuthError('failed');
  await authorize(email, true);
  localStorage.setItem(CALENDAR_KEY, uid);
  needsConsent = false;
  notify();
}

/** A token with no screen. Throws `consent-required` when Google needs the user again; the status then becomes `needsConsent`. */
export function getCalendarToken(email: string): Promise<string> {
  if (!isAndroidApp) return Promise.reject(new CalendarAuthError('unavailable'));
  if (cache && Date.now() - cache.at < TOKEN_MS) return Promise.resolve(cache.token);
  // Several callers at once share one request to Play services.
  inFlight ??= authorize(email, false)
    .catch((e: unknown) => {
      if (e instanceof CalendarAuthError && (e.code === 'consent-required' || e.code === 'scope-denied') && !needsConsent) {
        needsConsent = true;
        notify();
      }
      throw e;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

/** After a 401: the token was refused, so ask Google to forget it and take a new one next time. */
export async function invalidateCalendarToken(): Promise<void> {
  const old = cache?.token;
  cache = null;
  if (old) await CalendarAuth.clearToken({ token: old }).catch(() => undefined);
}

/** Revokes the access at Google and forgets it on this phone. The saved flag goes even if Google cannot be reached. */
export async function disconnectCalendar(email = ''): Promise<void> {
  try {
    // Revoking needs a token: take a fresh one silently when the phone holds none.
    const token = cache?.token ?? (await authorize(email, false).catch(() => null));
    if (token) {
      await fetch(REVOKE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }),
      }).catch(() => undefined);
      await CalendarAuth.clearToken({ token }).catch(() => undefined);
    }
  } finally {
    forgetCalendarLocally();
  }
}

/** Used when signing out: no network, just the flag and the memory. */
export function forgetCalendarLocally(): void {
  localStorage.removeItem(CALENDAR_KEY);
  needsConsent = false;
  cache = null;
  notify();
}

import { registerPlugin } from '@capacitor/core';

// The typed binding of the native CalendarAuth plugin (android/.../com/tmycode/calendarauth). There is no web implementation:
// nothing calls it when the app does not run on Android.

export interface CalendarAuthPlugin {
  /** Rejects with a `code`: consent-required (no screen allowed), cancelled, scope-denied (Calendar unticked), failed. */
  authorize(o: { scopes: string[]; account?: string; interactive: boolean }): Promise<{ accessToken: string; grantedScopes: string[] }>;
  clearToken(o: { token: string }): Promise<void>;
}

export const CalendarAuth = registerPlugin<CalendarAuthPlugin>('CalendarAuth');

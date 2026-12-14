import { CalendarApiError } from './api.ts';
import { CalendarAuthError } from './auth.ts';

/** What the user reads when connecting or listing the agendas fails: what happened, and the next step. */
export function calendarErrorText(e: unknown): string {
  if (e instanceof CalendarAuthError) {
    if (e.code === 'scope-denied') return 'L’accès à Agenda n’a pas été accordé. Réessaie, et coche bien « Agenda » sur l’écran de Google.';
    if (e.code === 'consent-required') return 'Google Agenda doit être reconnecté sur ce téléphone.';
  }
  if (e instanceof CalendarApiError) {
    if (e.kind === 'network') return 'Vérifie la connexion internet, puis réessaie.';
    if (e.kind === 'auth' || e.kind === 'noAccess') return 'Ton compte Google ne peut pas écrire dans cet agenda. Choisis-en un autre.';
  }
  return 'La connexion à Google a échoué. Réessaie dans un moment.';
}

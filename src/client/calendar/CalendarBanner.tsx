import { useState } from 'react';
import { useAuth } from '../auth.ts';
import { useData } from '../data.ts';
import { calendarErrorText } from './texts.ts';
import { CalendarAuthError, connectCalendar, useCalendarAuth } from './auth.ts';
import { useCalendarSync } from './sync.ts';

const LATER_KEY = 'tmy_todo.calendarLater';
const LATER_MS = 30 * 24 * 60 * 60 * 1000;

function dismissed(): boolean {
  const at = Number(localStorage.getItem(LATER_KEY));
  return Number.isFinite(at) && at > 0 && Date.now() - at < LATER_MS;
}

/** At the top of Tâches: what stops the agenda from following, and the one tap that fixes it (ADR 0006). Nothing when all is well. */
export function CalendarBanner() {
  const { household } = useData();
  const { user } = useAuth();
  const { status } = useCalendarAuth();
  const { blocked } = useCalendarSync();
  const [later, setLater] = useState(dismissed);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const calendar = household?.calendar ?? null;
  if (!calendar || status === 'unavailable') return null;

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      await connectCalendar(user?.email ?? '');
    } catch (e) {
      if (!(e instanceof CalendarAuthError && e.code === 'cancelled')) setError(calendarErrorText(e));
    } finally {
      setBusy(false);
    }
  }

  const failure = error ? <p className="banner banner-error" role="alert">{error}</p> : null;

  if (status === 'needsConsent' || blocked === 'consent') {
    return (
      <>
        <div className="banner banner-warn" role="status">
          <p>Google Agenda doit être reconnecté sur ce téléphone.</p>
          <button type="button" className="button button-small" disabled={busy} onClick={() => void connect()}>{busy ? 'Connexion…' : 'Reconnecter'}</button>
        </div>
        {failure}
      </>
    );
  }
  if (blocked === 'noAccess') {
    return (
      <div className="banner banner-error" role="alert">
        <p>
          Ton compte Google ne peut pas écrire dans l’agenda « {calendar.name} ». Demande à ce qu’il soit partagé avec toi, ou choisis un autre agenda dans les Réglages.
        </p>
        <a className="button button-small" href="#/reglages">Ouvrir les Réglages</a>
      </div>
    );
  }
  if (status === 'disconnected' && !later) {
    return (
      <>
        <div className="banner banner-info" role="status">
          <p>Connecte ton compte Google pour que les tâches planifiées arrivent dans l’agenda « {calendar.name} ».</p>
          <div className="list-status">
            <button type="button" className="button button-small" disabled={busy} onClick={() => void connect()}>{busy ? 'Connexion…' : 'Connecter'}</button>
            <button
              type="button"
              className="button button-small"
              onClick={() => {
                localStorage.setItem(LATER_KEY, String(Date.now()));
                setLater(true);
              }}
            >
              Plus tard
            </button>
          </div>
        </div>
        {failure}
      </>
    );
  }
  return failure;
}

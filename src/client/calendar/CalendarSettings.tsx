import { useState } from 'react';
import { ChoiceChips } from '../components.tsx';
import { useData } from '../data.ts';
import { confirmAction, showToast } from '../feedback.ts';
import { formatCount } from '../format.ts';
import { setHouseholdCalendar } from '../household.ts';
import { createCalendarApi, type WritableCalendar } from './api.ts';
import { CalendarAuthError, connectCalendar, disconnectCalendar, getCalendarToken, invalidateCalendarToken, useCalendarAuth } from './auth.ts';
import { useCalendarSync } from './sync.ts';
import { calendarErrorText } from './texts.ts';

const api = createCalendarApi();

/** "Google Agenda" in Réglages: connect this phone, and choose the household's agenda (ADR 0006). */
export function CalendarSettings({ householdId, email }: { householdId: string; email: string }) {
  const { household } = useData();
  const { status } = useCalendarAuth();
  const { pending, blocked } = useCalendarSync();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<WritableCalendar[] | null>(null);
  const calendar = household?.calendar ?? null;

  const agendaLine = <p>{calendar ? <>Agenda du foyer : « {calendar.name} »</> : 'Aucun agenda choisi pour le foyer.'}</p>;

  if (status === 'unavailable') {
    return (
      <>
        <h2 className="section-title">Google Agenda</h2>
        {agendaLine}
        <p className="muted">Pour envoyer les tâches dans Google Agenda, ouvre _todo sur ton téléphone Android.</p>
      </>
    );
  }

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      await connectCalendar(email);
    } catch (e) {
      if (!(e instanceof CalendarAuthError && e.code === 'cancelled')) setError(calendarErrorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function loadChoices() {
    setBusy(true);
    setError(null);
    try {
      try {
        setChoices(await api.listWritableCalendars(await getCalendarToken(email)));
      } catch (e) {
        // A refused token is replaced once.
        if (!(e instanceof Error && 'kind' in e && e.kind === 'auth')) throw e;
        await invalidateCalendarToken();
        setChoices(await api.listWritableCalendars(await getCalendarToken(email)));
      }
    } catch (e) {
      setChoices(null);
      setError(calendarErrorText(e));
    } finally {
      setBusy(false);
    }
  }

  function choose(id: string | undefined) {
    const picked = choices?.find((c) => c.id === id);
    if (!picked || picked.id === calendar?.id) return;
    setHouseholdCalendar(householdId, { id: picked.id, name: picked.name });
    setChoices(null);
    showToast(`Agenda du foyer : « ${picked.name} »`);
  }

  async function disconnect() {
    const ok = await confirmAction(
      'Déconnecter Google Agenda de ce téléphone ? Les tâches ne partiront plus dans l’agenda depuis ce téléphone. Les événements déjà créés restent.',
      { confirm: 'Déconnecter', cancel: 'Annuler', danger: false },
    );
    if (ok) await disconnectCalendar(email);
  }

  const stopped = blocked === 'consent'
    ? 'Reconnecte ton compte Google pour les envoyer.'
    : blocked === 'noAccess'
      ? 'Ton compte ne peut pas écrire dans cet agenda : choisis-en un autre.'
      : null;

  return (
    <div className="calendar-section">
      <h2 className="section-title">Google Agenda</h2>
      {agendaLine}
      {status === 'disconnected' || status === 'needsConsent' ? (
        <p className="muted">
          {status === 'needsConsent'
            ? 'Google demande de reconnecter ce téléphone.'
            : 'Les tâches planifiées arrivent dans l’agenda du foyer. Chaque téléphone connecte son compte Google une fois.'}
        </p>
      ) : (
        <>
          <p className="muted">Ce téléphone est connecté à Google Agenda.</p>
          {pending > 0 ? (
            <p className="muted">
              {formatCount(pending, 'tâche en attente', 'tâches en attente')} pour l’agenda.{stopped ? ` ${stopped}` : ''}
            </p>
          ) : null}
        </>
      )}
      {error ? <p className="banner banner-error" role="alert">{error}</p> : null}
      {status === 'disconnected' || status === 'needsConsent' ? (
        <>
          <p className="muted">
            Google va afficher « Cette application n’a pas été validée ». C’est normal : touche « Paramètres avancés », puis « Accéder à _todo », et coche « Agenda ».
          </p>
          <div className="calendar-actions">
            <button type="button" className="button button-block" disabled={busy} onClick={() => void connect()}>
              {busy ? 'Connexion…' : status === 'needsConsent' ? 'Reconnecter mon compte Google' : 'Connecter mon compte Google'}
            </button>
          </div>
        </>
      ) : (
        <>
          {choices ? (
            <>
              {choices.length > 0 ? (
                <ChoiceChips
                  label="Agendas"
                  options={choices.map((c) => ({ value: c.id, label: c.name }))}
                  value={calendar ? [calendar.id] : []}
                  onChange={([id]) => choose(id)}
                />
              ) : (
                <p className="muted">Aucun agenda où ton compte peut écrire. Demande à être ajouté à l’agenda du foyer, puis réessaie.</p>
              )}
              <div className="calendar-actions">
                <button type="button" className="button button-block" onClick={() => setChoices(null)}>Annuler</button>
              </div>
            </>
          ) : (
            <div className="calendar-actions">
              <button type="button" className="button button-block" disabled={busy} onClick={() => void loadChoices()}>
                {busy ? 'Chargement…' : 'Choisir l’agenda'}
              </button>
            </div>
          )}
          <div className="calendar-actions calendar-disconnect">
            <button type="button" className="button button-block" onClick={() => void disconnect()}>
              Déconnecter ce téléphone
            </button>
          </div>
        </>
      )}
    </div>
  );
}

import { useState } from 'react';
import { ChoiceChips } from '../components.tsx';
import type { TaskScope } from '../../shared/types.ts';
import { getDataState, useData, writeContext } from '../data.ts';
import { confirmAction, showToast } from '../feedback.ts';
import { formatCount } from '../format.ts';
import { setHouseholdCalendar, setPersonalCalendar } from '../household.ts';
import { createCalendarApi, type WritableCalendar } from './api.ts';
import { CalendarAuthError, connectCalendar, disconnectCalendar, getCalendarToken, invalidateCalendarToken, useCalendarAuth } from './auth.ts';
import { useCalendarSync } from './sync.ts';
import { calendarErrorText } from './texts.ts';

const api = createCalendarApi();

async function writableCalendars(email: string): Promise<WritableCalendar[]> {
  try {
    return await api.listWritableCalendars(await getCalendarToken(email));
  } catch (e) {
    if (!(e instanceof Error && 'kind' in e && e.kind === 'auth')) throw e;
    await invalidateCalendarToken();
    return api.listWritableCalendars(await getCalendarToken(email));
  }
}

function choosePersonal(id: string, name: string) {
  setPersonalCalendar({ id, name });
  showToast(`Mon agenda perso : « ${name} »`);
}

export async function choosePrimaryAsPersonal(email: string): Promise<string | null> {
  try {
    const { uid } = writeContext();
    const primary = (await writableCalendars(email)).find((c) => c.primary);
    if (!primary || uid !== writeContext().uid) return 'Agenda principal introuvable. Choisis un autre agenda dans les Réglages.';
    if (primary.id === getDataState().household?.calendar?.id) {
      return 'Ton agenda principal est déjà l’agenda du foyer. Choisis un autre agenda pour tes tâches perso.';
    }
    choosePersonal(primary.id, 'Agenda principal');
    return null;
  } catch (e) {
    return calendarErrorText(e);
  }
}

/** Connect this phone, then choose the shared and personal agendas (ADR 0006 and 0007). */
export function CalendarSettings({ householdId, email }: { householdId: string; email: string }) {
  const { household, personalCalendar: pc } = useData();
  const { status } = useCalendarAuth();
  const { household: { pending, blocked }, personal } = useCalendarSync();
  const [loading, setLoading] = useState<TaskScope | 'primary' | 'connect' | null>(null);
  const busy = loading !== null;
  const [errorTarget, setErrorTarget] = useState<TaskScope>('household');
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<{ target: TaskScope; list: WritableCalendar[] } | null>(null);
  const calendar = household?.calendar ?? null;

  const agendaLine = <p>{calendar ? <>Agenda du foyer : « {calendar.name} »</> : 'Aucun agenda choisi pour le foyer.'}</p>;

  const personalLine = (
    <>
      <h3 className="group-title">Mon agenda perso</h3>
      <p>{pc ? `Mon agenda perso : « ${pc.name} »` : 'Aucun agenda perso choisi.'}</p>
      <p className="muted">Tes tâches « Pour moi seul » y arrivent depuis ce téléphone. L’autre membre du foyer ne les voit pas.</p>
      {pc && pc.id === calendar?.id ? (
        <p className="banner banner-error" role="alert">Cet agenda est maintenant celui du foyer. Choisis un autre agenda perso.</p>
      ) : null}
    </>
  );

  if (status === 'unavailable') {
    return (
      <>
        <h2 className="section-title">Google Agenda</h2>
        {agendaLine}
        {personalLine}
        <p className="muted">Pour envoyer les tâches dans Google Agenda, ouvre _todo sur ton téléphone Android.</p>
      </>
    );
  }

  async function connect() {
    setLoading('connect');
    setErrorTarget('household');
    setError(null);
    try {
      await connectCalendar(email);
    } catch (e) {
      if (!(e instanceof CalendarAuthError && e.code === 'cancelled')) setError(calendarErrorText(e));
    } finally {
      setLoading(null);
    }
  }

  async function loadChoices(target: TaskScope) {
    setLoading(target);
    setErrorTarget(target);
    setChoices(null);
    setError(null);
    try {
      const list = await writableCalendars(email);
      if (target === 'personal') list.sort((a, b) => Number(b.primary) - Number(a.primary));
      setChoices({ target, list });
    } catch (e) {
      setChoices(null);
      setError(calendarErrorText(e));
    } finally {
      setLoading(null);
    }
  }

  async function choosePrimary() {
    setLoading('primary');
    setErrorTarget('personal');
    setChoices(null);
    setError(null);
    setError(await choosePrimaryAsPersonal(email));
    setLoading(null);
  }

  function choose(id: string | undefined) {
    const picked = choices?.list.find((c) => c.id === id);
    if (!picked || !choices) return;
    setErrorTarget(choices.target);
    const latest = getDataState();
    setError(null);
    if (choices.target === 'personal') {
      if (picked.id === latest.household?.calendar?.id) return setError('Cet agenda est celui du foyer. Choisis un autre agenda perso.');
      choosePersonal(picked.id, picked.name);
    } else {
      if (picked.id === latest.personalCalendar?.id) return setError('Cet agenda est ton agenda perso. Choisis-en un autre pour le foyer.');
      setHouseholdCalendar(householdId, { id: picked.id, name: picked.name });
      showToast(`Agenda du foyer : « ${picked.name} »`);
    }
    setChoices(null);
  }

  function picker(target: TaskScope) {
    const own = target === 'personal';
    if (choices?.target === target) {
      const list = choices.list.filter((c) => !own || c.id !== calendar?.id);
      const selected = own ? pc : calendar;
      return (
        <>
          {list.length ? (
            <ChoiceChips
              label={own ? 'Agendas perso' : 'Agendas du foyer'}
              options={list.map((c) => ({ value: c.id, label: own && c.primary ? `${c.name} (principal)` : c.name }))}
              value={selected ? [selected.id] : []}
              onChange={([id]) => choose(id)}
            />
          ) : (
            <p className="muted">{own
              ? 'Aucun autre agenda disponible. Crée un agenda dans Google Agenda, puis réessaie.'
              : 'Aucun agenda où ton compte peut écrire. Demande à être ajouté à l’agenda du foyer, puis réessaie.'}</p>
          )}
          <div className="calendar-actions">
            <button type="button" className="button button-block" onClick={() => { setChoices(null); setError(null); }}>Annuler</button>
          </div>
        </>
      );
    }
    return (
      <div className="calendar-actions">
        {own && !pc ? (
          <button type="button" className="button button-block" disabled={busy} onClick={() => void choosePrimary()}>
            {loading === 'primary' ? 'Chargement…' : 'Utiliser mon agenda principal'}
          </button>
        ) : null}
        <button type="button" className="button button-block" disabled={busy} onClick={() => void loadChoices(target)}>
          {loading === target ? 'Chargement…' : !own ? 'Choisir l’agenda' : pc ? 'Changer mon agenda perso' : 'Choisir un autre agenda'}
        </button>
      </div>
    );
  }

  async function disconnect() {
    const ok = await confirmAction(
      'Déconnecter Google Agenda de ce téléphone ? Les tâches du foyer ne partiront plus dans l’agenda depuis ce téléphone, ni tes tâches perso dans ton agenda perso. Les événements déjà créés restent.',
      { confirm: 'Déconnecter', cancel: 'Annuler', danger: false },
    );
    if (ok) {
      setChoices(null);
      await disconnectCalendar(email);
    }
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
            : 'Les tâches partagées planifiées arrivent dans l’agenda du foyer. Chaque téléphone connecte son compte Google une fois.'}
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
      {error && errorTarget === 'household' ? <p className="banner banner-error" role="alert">{error}</p> : null}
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
          {picker('household')}
        </>
      )}
      {personalLine}
      {error && errorTarget === 'personal' ? <p className="banner banner-error" role="alert">{error}</p> : null}
      {personal.pending > 0 ? (
        <p className="muted">{formatCount(personal.pending, 'tâche perso en attente', 'tâches perso en attente')} pour ton agenda.</p>
      ) : null}
      {personal.blocked === 'noAccess' && pc?.id !== calendar?.id ? (
        <p className="banner banner-error" role="alert">Ton compte ne peut pas écrire dans ton agenda perso : choisis-en un autre.</p>
      ) : null}
      {status === 'connected' ? (
        <>
          {picker('personal')}
          <div className="calendar-actions calendar-disconnect">
            <button type="button" className="button button-block" disabled={busy} onClick={() => void disconnect()}>
              Déconnecter ce téléphone
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

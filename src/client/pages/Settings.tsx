import { useState } from 'react';
import { signOut } from '../auth.ts';
import { CLOSE_DELAY_MS, useAutoSave } from '../auto-save.ts';
import { CalendarSettings } from '../calendar/CalendarSettings.tsx';
import { Field, FormError, Layout } from '../components.tsx';
import { clearLegacyAisles, readLegacyAisleIds, useData } from '../data.ts';
import { confirmAction, showToast } from '../feedback.ts';
import { pluriel } from '../format.ts';
import { addOtherPerson, cancelInvite, inviteEmail, removeOtherPerson, renameMember } from '../household.ts';
import { hasLegacyAisles, legacyAislePlan } from '../../shared/legacy-aisles.ts';
import { collator } from '../../shared/text.ts';
import { Icon } from '../icons.tsx';
import { NotificationSettings } from './NotificationSettings.tsx';
import { UpdateSettings } from '../updater/UpdateSettings.tsx';

/** The household (members, invitations), the link to the shops, and the account. */
export function Settings({ householdId, user }: { householdId: string; user: { uid: string; email: string } }) {
  const { household, items, shops, sync } = useData();
  const [email, setEmail] = useState('');
  const [newPerson, setNewPerson] = useState('');
  const [renaming, setRenaming] = useState<{ uid: string; name: string } | null>(null);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);

  function saveName() {
    const name = renaming?.name.trim();
    if (renaming && name && household && name !== household.memberNames[renaming.uid]) renameMember(householdId, renaming.uid, name);
  }
  function endRename() {
    saveName();
    setTimeout(() => setRenaming((now) => (now === renaming ? null : now)), CLOSE_DELAY_MS);
  }
  // Leaving the field saves; this covers leaving the screen or the app while it is open.
  useAutoSave(saveName, []);

  const invalidEmail = email.trim() !== '' && !/^\S+@\S+\.\S+$/.test(email.trim());

  function invite() {
    if (email.trim() === '' || invalidEmail) return;
    inviteEmail(householdId, email);
    setEmail('');
  }

  const others = Object.entries(household?.otherNames ?? {}).sort((a, b) => collator.compare(a[1], b[1]));

  const taken = new Set(
    [...Object.values(household?.memberNames ?? {}), ...others.map(([, name]) => name)].map((n) => n.trim().toLocaleLowerCase('fr-FR')),
  );
  const personError = taken.has(newPerson.trim().toLocaleLowerCase('fr-FR')) ? 'Ce prénom est déjà dans le foyer.' : null;
  const full = others.length >= 10;

  async function removePerson(id: string, name: string) {
    const ok = await confirmAction(`Retirer ${name} ? Ses articles seront pour tout le monde.`, { confirm: 'Retirer', cancel: 'Annuler', danger: true });
    if (ok) removeOtherPerson(householdId, id);
  }

  async function clearLegacy() {
    setClearing(true);
    setClearError(null);
    try {
      let ids: string[];
      try {
        ids = await readLegacyAisleIds();
      } catch {
        setClearError('Connecte-toi à internet pour effacer les anciens rayons.');
        return;
      }
      const plan = legacyAislePlan(items, shops, ids);
      const n = plan.aisleIds.length;
      const m = plan.itemIds.length;
      const k = plan.shopIds.length;
      const ok = await confirmAction(
        `Effacer ${n} ${pluriel(n, 'ancien rayon', 'anciens rayons')} ? ${m} ${pluriel(m, 'article perd', 'articles perdent')} son ancien rayon et ${k} ${pluriel(k, 'magasin perd', 'magasins perdent')} son ancien ordre. C’est définitif.`,
        { confirm: 'Effacer', cancel: 'Annuler', danger: true },
      );
      if (!ok) return;
      clearLegacyAisles(plan);
      showToast('Anciens rayons effacés');
    } finally {
      setClearing(false);
    }
  }

  async function logout() {
    if (sync.pending > 0) {
      const n = sync.pending;
      const ok = await confirmAction(
        `${n} ${pluriel(n, 'modification n’est pas encore envoyée', 'modifications ne sont pas encore envoyées')} et ${pluriel(n, 'sera perdue', 'seront perdues')}.`,
        { confirm: 'Se déconnecter', cancel: 'Annuler' },
      );
      if (!ok) return;
    }
    await signOut();
  }

  return (
    <Layout title="Réglages">
      <h2 className="section-title">Foyer</h2>
      <ul className="members">
        {household
          ? household.memberUids.map((uid) => (
              <li key={uid}>
                {renaming?.uid === uid ? (
                  <form
                    className="inline-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      endRename();
                    }}
                  >
                    <Field label="Prénom" error={renaming.name.trim() === '' ? 'Donne un prénom. En attendant, l’ancien est gardé.' : null}>
                      <input value={renaming.name} onChange={(e) => setRenaming({ uid, name: e.target.value })} onBlur={endRename} enterKeyHint="done" autoFocus autoComplete="off" autoCapitalize="words" maxLength={40} />
                    </Field>
                  </form>
                ) : (
                  <>
                    <Icon name="user" /> <span className="item-text">
                      {household.memberNames[uid] ?? 'Membre'}
                      {uid === user.uid ? <span className="muted"> (toi)</span> : null}
                    </span>
                    <button
                      type="button"
                      className="icon-button icon-button-small"
                      aria-label={`Modifier le prénom de ${household.memberNames[uid] ?? 'ce membre'}`}
                      onClick={() => setRenaming({ uid, name: household.memberNames[uid] ?? '' })}
                    >
                      <Icon name="pencil" />
                    </button>
                  </>
                )}
              </li>
            ))
          : null}
      </ul>
      {household && household.invitedEmails.length > 0 ? (
        <>
          <h3 className="group-title">Invitations en attente</h3>
          <ul className="members">
            {household.invitedEmails.map((mail) => (
              <li key={mail}>
                <span className="item-text">{mail}</span>
                <button type="button" className="button button-small" onClick={() => cancelInvite(householdId, mail)}>
                  Annuler l’invitation
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <details className="more-details">
        <summary>
          <span>Inviter quelqu’un</span>
          <Icon name="chevron" />
        </summary>
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            invite();
          }}
        >
          <Field label="Adresse e-mail" error={invalidEmail ? 'Cette adresse ne semble pas valide.' : null}>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" inputMode="email" />
          </Field>
          <button type="submit" className="button button-primary" disabled={email.trim() === '' || invalidEmail}>
            Inviter
          </button>
        </form>
      </details>

      <h3 className="group-title">Autres personnes</h3>
      {others.length > 0 ? (
        <ul className="members">
          {others.map(([id, name]) => (
            <li key={id}>
              <Icon name="user" /> <span className="item-text">{name}</span>
              <button type="button" className="icon-button icon-button-small" aria-label={`Retirer ${name}`} onClick={() => void removePerson(id, name)}>
                <Icon name="close" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <details className="more-details">
        <summary>
          <span>Ajouter une personne sans compte</span>
          <Icon name="chevron" />
        </summary>
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (newPerson.trim() === '' || personError || full) return;
            addOtherPerson(householdId, newPerson);
            setNewPerson('');
          }}
        >
          <Field
            label="Prénom"
            error={personError}
            hint={full ? '10 personnes au maximum : retires-en une pour en ajouter une autre.' : 'Un enfant, par exemple : tu pourras lui destiner des articles.'}
          >
            <input value={newPerson} onChange={(e) => setNewPerson(e.target.value)} autoComplete="off" maxLength={40} />
          </Field>
          <button type="submit" className="button" disabled={newPerson.trim() === '' || personError !== null || full}>
            Ajouter
          </button>
        </form>
      </details>

      <h2 className="section-title">Courses</h2>
      <ul className="list">
        <li><a href="#/magasins">Magasins et rayons</a></li>
      </ul>
      {hasLegacyAisles(items, shops) ? (
        <div className="danger-zone">
          <h3 className="group-title">Anciens rayons</h3>
          <p>Les rayons sont maintenant propres à chaque magasin. Les anciens rayons communs ne servent plus.</p>
          <FormError error={clearError} />
          <button type="button" className="button button-danger button-block" disabled={clearing} onClick={() => void clearLegacy()}>
            {clearing ? 'Vérification…' : 'Effacer les anciens rayons'}
          </button>
        </div>
      ) : null}

      <CalendarSettings householdId={householdId} email={user.email} />

      <NotificationSettings />

      <h2 className="section-title">Compte</h2>
      <p>{user.email}</p>
      <button type="button" className="button button-block" onClick={() => void logout()}>
        Se déconnecter
      </button>
      {/* Always last, in every app: the version is found at the same place. */}
      <UpdateSettings />
    </Layout>
  );
}

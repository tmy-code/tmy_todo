import { useState } from 'react';
import { signOut } from '../auth.ts';
import { CalendarSettings } from '../calendar/CalendarSettings.tsx';
import { Field, Layout } from '../components.tsx';
import { createAisle, renameAisle, useData } from '../data.ts';
import { confirmAction } from '../feedback.ts';
import { pluriel } from '../format.ts';
import { addOtherPerson, cancelInvite, inviteEmail, removeOtherPerson, renameMember } from '../household.ts';
import { collator } from '../../shared/text.ts';
import { Icon } from '../icons.tsx';
import { UpdateSettings } from '../updater/UpdateSettings.tsx';

/** The household (members, invitations), the aisles, and the account. */
export function Settings({ householdId, user }: { householdId: string; user: { uid: string; email: string } }) {
  const { household, aisles, sync } = useData();
  const [email, setEmail] = useState('');
  const [newAisle, setNewAisle] = useState('');
  const [newPerson, setNewPerson] = useState('');
  const [renaming, setRenaming] = useState<{ uid: string; name: string } | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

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
                    className="item-line"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (renaming.name.trim() !== '') renameMember(householdId, uid, renaming.name);
                      setRenaming(null);
                    }}
                  >
                    <Field label="Prénom">
                      <input value={renaming.name} onChange={(e) => setRenaming({ uid, name: e.target.value })} autoFocus autoComplete="off" autoCapitalize="words" maxLength={40} />
                    </Field>
                    <button type="button" className="button button-small" onClick={() => setRenaming(null)}>
                      Annuler
                    </button>
                    <button type="submit" className="button button-small button-primary" disabled={renaming.name.trim() === ''}>
                      Enregistrer
                    </button>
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
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          invite();
        }}
      >
        <Field label="Inviter par adresse e-mail" error={invalidEmail ? 'Cette adresse ne semble pas valide.' : null}>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" inputMode="email" />
        </Field>
        <button type="submit" className="button button-primary" disabled={email.trim() === '' || invalidEmail}>
          Inviter
        </button>
      </form>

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
          label="Ajouter une personne sans compte"
          error={personError}
          hint={full ? '10 personnes au maximum : retires-en une pour en ajouter une autre.' : 'Un enfant, par exemple : tu pourras lui destiner des articles.'}
        >
          <input value={newPerson} onChange={(e) => setNewPerson(e.target.value)} autoComplete="off" maxLength={40} />
        </Field>
        <button type="submit" className="button" disabled={newPerson.trim() === '' || personError !== null || full}>
          Ajouter
        </button>
      </form>

      <h2 className="section-title">Courses</h2>
      <ul className="list">
        <li><a href="#/magasins">Magasins</a></li>
      </ul>
      <h3 className="group-title">Rayons</h3>
      <ul className="list">
        {aisles.map((aisle) => (
          <li key={aisle.id}>
            {editing?.id === aisle.id ? (
              <form
                className="item-line"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (editing.name.trim() !== '') renameAisle(aisle.id, editing.name);
                  setEditing(null);
                }}
              >
                <Field label="Nom du rayon">
                  <input value={editing.name} onChange={(e) => setEditing({ id: aisle.id, name: e.target.value })} autoFocus autoComplete="off" />
                </Field>
                <button type="button" className="button button-small" onClick={() => setEditing(null)}>
                  Annuler
                </button>
                <button type="submit" className="button button-small button-primary">
                  Enregistrer
                </button>
              </form>
            ) : (
              <div className="item-line">
                <span className="item-text">{aisle.name}</span>
                <button type="button" className="icon-button icon-button-small" aria-label={`Renommer ${aisle.name}`} onClick={() => setEditing({ id: aisle.id, name: aisle.name })}>
                  <Icon name="pencil" />
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (newAisle.trim() === '') return;
          createAisle(newAisle);
          setNewAisle('');
        }}
      >
        <Field label="Nouveau rayon">
          <input value={newAisle} onChange={(e) => setNewAisle(e.target.value)} autoComplete="off" />
        </Field>
        <button type="submit" className="button" disabled={newAisle.trim() === ''}>
          Ajouter
        </button>
      </form>

      <CalendarSettings householdId={householdId} email={user.email} />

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

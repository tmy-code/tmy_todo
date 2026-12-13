import { App as CapacitorApp } from '@capacitor/app';
import { useEffect, useState } from 'react';
import { signOut } from '../auth.ts';
import { Field, Layout } from '../components.tsx';
import { createAisle, renameAisle, useData } from '../data.ts';
import { confirmAction } from '../feedback.ts';
import { pluriel } from '../format.ts';
import { cancelInvite, inviteEmail } from '../household.ts';
import { isAndroidApp } from '../native.ts';
import { Icon } from '../icons.tsx';

/** The household (members, invitations), the aisles, and the account. */
export function Settings({ householdId, user }: { householdId: string; user: { uid: string; email: string } }) {
  const { household, aisles, sync } = useData();
  const [email, setEmail] = useState('');
  const [newAisle, setNewAisle] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [version, setVersion] = useState('');

  useEffect(() => {
    if (!isAndroidApp) {
      setVersion('web');
      return;
    }
    void CapacitorApp.getInfo().then((info) => setVersion(info.version)).catch(() => setVersion(''));
  }, []);

  const invalidEmail = email.trim() !== '' && !/^\S+@\S+\.\S+$/.test(email.trim());

  function invite() {
    if (email.trim() === '' || invalidEmail) return;
    inviteEmail(householdId, email);
    setEmail('');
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
                <Icon name="user" /> {household.memberNames[uid] ?? 'Membre'}
                {uid === user.uid ? <span className="muted"> (toi)</span> : null}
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

      <h2 className="section-title">Rayons</h2>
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

      <h2 className="section-title">Compte</h2>
      <p>{user.email}</p>
      <button type="button" className="button button-block" onClick={() => void logout()}>
        Se déconnecter
      </button>
      {version ? <p className="version">Version {version}</p> : null}
    </Layout>
  );
}

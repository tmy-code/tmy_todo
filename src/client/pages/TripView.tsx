import { useEffect, useRef, useState } from 'react';
import { REF_NAME_MAX } from '../../shared/limits.ts';
import { catalogueName } from '../../shared/product-catalogue.ts';
import { barcodeError, normalizeBarcode } from '../../shared/product-refs.ts';
import { matchScan } from '../../shared/trips.ts';
import type { Trip } from '../../shared/types.ts';
import { Field, Layout, NotFound } from '../components.tsx';
import { useData } from '../data.ts';
import { showToast } from '../feedback.ts';
import { formatCount, formatDateTime } from '../format.ts';
import { rememberProduct } from '../household.ts';
import { Icon } from '../icons.tsx';
import { isAndroidApp, scanBarcode } from '../native.ts';
import { lookupProductName } from '../product-lookup.ts';
import { applyTripScan, loadTrip } from '../trip-data.ts';

/** What a scan still needs: which article it is for, then (unknown product) the name of the reference. */
interface Pending {
  code: string;
  name: string | null;
  lineIndex: number | null;
  looking: boolean;
}

/** « Sortie »: one trip, with « Scanner les produits » to note what was bought (ADR 0011). */
export function TripView({ tripId }: { tripId: string }) {
  const { items, shops, household } = useData();
  const [trip, setTrip] = useState<Trip | null | 'offline' | undefined>(undefined);
  const [retry, setRetry] = useState(0);
  const [pending, setPending] = useState<Pending | null>(null);
  const [typed, setTyped] = useState('');
  const current = useRef(pending);
  current.current = pending;

  useEffect(() => {
    let alive = true;
    setTrip(undefined);
    loadTrip(tripId).then((t) => alive && setTrip(t));
    return () => {
      alive = false;
    };
  }, [tripId, retry]);

  if (trip === undefined) {
    return (
      <Layout title="Sortie" back="/historique">
        <p className="empty loading" role="status">
          Chargement…
        </p>
      </Layout>
    );
  }
  if (trip === 'offline') {
    return (
      <Layout title="Sortie" back="/historique">
        <p className="banner banner-error" role="alert">
          Hors ligne. Réessaie une fois connecté.
        </p>
        <div className="actions">
          <button type="button" className="button" onClick={() => setRetry((n) => n + 1)}>
            Réessayer
          </button>
        </div>
      </Layout>
    );
  }
  if (trip === null) return <NotFound />;
  const shown: Trip = trip;
  const shopName = shown.shopId === null ? 'Sans magasin' : (shops.find((s) => s.id === shown.shopId)?.name ?? 'Magasin supprimé');

  function apply(lineIndex: number, code: string, choice: { refId: string } | { name: string }) {
    const result = applyTripScan(shown, lineIndex, code, choice);
    if ('error' in result) {
      showToast(result.error === 'max-refs' ? '10 références au plus pour cet article.' : 'Cet article n’existe plus.');
      return;
    }
    setTrip(result.trip);
    const line = shown.lines[lineIndex]!;
    const refName = 'name' in choice
      ? choice.name.trim().slice(0, REF_NAME_MAX)
      : items.find((i) => i.id === line.itemId)?.refs.find((r) => r.id === choice.refId)?.name ?? '';
    showToast(`Noté : ${refName} pour ${line.name}`);
  }

  async function scan() {
    try {
      const raw = await scanBarcode();
      if (raw === null) return;
      if (barcodeError(raw)) {
        showToast('Ce code n’est pas un code-barres de produit.');
        return;
      }
      const code = normalizeBarcode(raw);
      const match = matchScan(shown.lines, items, household?.products, code);
      if (match.kind === 'ref') {
        apply(match.lineIndex, code, { refId: match.refId });
        return;
      }
      setTyped('');
      setPending({ code, name: match.name, lineIndex: null, looking: false });
    } catch (e) {
      if (e instanceof Error && e.message === 'module-installing') {
        showToast('Le scanner s’installe. Réessaie dans un instant.');
        return;
      }
      showToast('Le scan n’a pas marché. Tape les chiffres sous le code.');
    }
  }

  async function pick(lineIndex: number) {
    if (!pending) return;
    const { code, name } = pending;
    if (name) return finish(lineIndex, code, name, false);
    setPending({ ...pending, lineIndex, looking: true });
    const result = await lookupProductName(code);
    if (current.current?.code !== code) return;
    if (result !== 'unknown' && result !== 'failed') {
      rememberProduct(code, result.name, 'lookup');
      finish(lineIndex, code, result.name, false);
      return;
    }
    if (result === 'unknown') showToast('Produit inconnu, tape son nom.');
    setPending({ code, name: null, lineIndex, looking: false });
  }

  function finish(lineIndex: number, code: string, name: string, typedByUser: boolean) {
    apply(lineIndex, code, { name });
    if (typedByUser) rememberProduct(code, name, 'user');
    setPending(null);
  }

  const asksName = pending !== null && pending.lineIndex !== null && !pending.looking;

  return (
    <Layout title="Sortie" back="/historique" entry={asksName}>
      <p className="muted">
        {[formatDateTime(shown.date), shopName, household?.memberNames[shown.finishedBy] ?? 'quelqu’un', formatCount(shown.lines.length, 'article', 'articles')].join(' · ')}
      </p>
      <ul className="list">
        {shown.lines.map((line) => {
          const item = items.find((i) => i.id === line.itemId);
          const refName = (line.refId ? item?.refs.find((r) => r.id === line.refId)?.name : undefined) ?? catalogueName(household?.products, line.barcode);
          const sub = [refName, line.barcode].filter((x): x is string => Boolean(x));
          return (
            <li key={line.itemId}>
              <div className="item-line">
                <span className="item-text">
                  <span className="item-name">{line.name}</span>
                  {sub.length > 0 ? <span className="item-sub">{sub.join(' · ')}</span> : null}
                </span>
              </div>
            </li>
          );
        })}
      </ul>

      {isAndroidApp && !pending ? (
        <div className="actions">
          <button type="button" className="button button-primary" onClick={() => void scan()}>
            <Icon name="camera" /> Scanner les produits
          </button>
        </div>
      ) : null}

      {pending && pending.lineIndex === null ? (
        <section className="field">
          <h2 className="section-title">Quel article ?</h2>
          <p className="muted">{pending.name ?? pending.code}</p>
          <ul className="list">
            {shown.lines.map((line, i) => {
              const item = items.find((it) => it.id === line.itemId);
              const reason = !item ? 'Article supprimé' : item.kind === 'category' ? 'Catégorie' : null;
              return (
                <li key={line.itemId}>
                  <button type="button" className="button button-block" disabled={reason !== null} onClick={() => void pick(i)}>
                    {line.name}
                    {reason ? <span className="item-sub"> · {reason}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="actions">
            <button type="button" className="button" onClick={() => setPending(null)}>
              Annuler
            </button>
          </div>
        </section>
      ) : null}

      {pending?.looking ? (
        <p className="muted" role="status">
          Recherche du produit…
        </p>
      ) : null}

      {asksName && pending.lineIndex !== null ? (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim() !== '') finish(pending.lineIndex!, pending.code, typed.trim(), true);
          }}
        >
          <Field label="Nom de la référence" hint="Par ex. « Marque Exemple 500 g »">
            <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" maxLength={REF_NAME_MAX} enterKeyHint="done" />
          </Field>
          <div className="actions">
            <button type="submit" className="button button-primary" disabled={typed.trim() === ''}>
              Enregistrer la référence
            </button>
            <button type="button" className="button" onClick={() => setPending(null)}>
              Annuler
            </button>
          </div>
        </form>
      ) : null}
    </Layout>
  );
}

import { useEffect, useRef, useState } from 'react';
import { REF_NAME_MAX } from '../../shared/limits.ts';
import { catalogueName } from '../../shared/product-catalogue.ts';
import { barcodeError, normalizeBarcode } from '../../shared/product-refs.ts';
import { exactMatch, suggest } from '../../shared/search.ts';
import { matchScan, targetFor, type ScanTarget } from '../../shared/trips.ts';
import type { Trip } from '../../shared/types.ts';
import { Field, Layout, NotFound } from '../components.tsx';
import { getDataState, restoreItem, useData } from '../data.ts';
import { showToast } from '../feedback.ts';
import { formatCount, formatDateTime } from '../format.ts';
import { rememberProduct } from '../household.ts';
import { Icon } from '../icons.tsx';
import { isAndroidApp, scanBarcode } from '../native.ts';
import { lookupProductName } from '../product-lookup.ts';
import { applyTripScan, loadTrip, watchTrip } from '../trip-data.ts';

/** What a scan still needs: which article it is for, then (unknown product) the name of the reference. */
interface Pending {
  code: string;
  name: string | null;
  target: ScanTarget | null;
  looking: boolean;
}

/** The scanner covers the whole screen: the time to read what was just noted before it opens again. */
const SCAN_PAUSE_MS = 1200;

const SCAN_ERRORS = {
  'max-refs': '10 références au plus pour cet article.',
  'max-lines': '200 articles au plus dans une sortie.',
  'not-found': 'Cet article n’existe plus.',
} as const;

/** « Sortie »: one trip, with « Scanner les produits » to note what was bought (ADR 0011). */
export function TripView({ tripId }: { tripId: string }) {
  const { items, shops, household } = useData();
  const [trip, setTrip] = useState<Trip | null | 'offline' | undefined>(undefined);
  const [retry, setRetry] = useState(0);
  const [pending, setPending] = useState<Pending | null>(null);
  const [typed, setTyped] = useState('');
  const [other, setOther] = useState('');
  const [scanning, setScanning] = useState(false);
  const current = useRef(pending);
  current.current = pending;
  // One run of scans outlives many renders: it reads the trip here, never from the render that started it.
  const latest = useRef<Trip | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    let wanted = true;
    setTrip(undefined);
    loadTrip(tripId).then((t) => {
      if (!wanted) return;
      latest.current = t === 'offline' ? null : t;
      setTrip(t);
    });
    const stop = watchTrip(tripId, (t) => {
      latest.current = t;
      setTrip(t);
    });
    return () => {
      wanted = false;
      stop();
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

  /** Notes the product; false when it could not. */
  function apply(target: ScanTarget, code: string, choice: { refId: string } | { name: string }): boolean {
    const before = latest.current;
    if (!before) return false;
    const { items: known } = getDataState();
    const result = applyTripScan(before, target, code, choice);
    if ('error' in result) {
      showToast(SCAN_ERRORS[result.error]);
      return false;
    }
    latest.current = result.trip;
    setTrip(result.trip);
    const line = result.trip.lines['lineIndex' in target ? target.lineIndex : result.trip.lines.length - 1]!;
    const refName = 'name' in choice
      ? choice.name.trim().slice(0, REF_NAME_MAX)
      : known.find((i) => i.id === line.itemId)?.refs.find((r) => r.id === choice.refId)?.name ?? '';
    const was = known.find((i) => i.id === line.itemId);
    // Annuler puts the article back on the list; the scan stays noted.
    const undo = result.offList && was
      ? { label: 'Annuler', run: () => restoreItem({ ...was, lastBoughtAt: Math.max(was.lastBoughtAt ?? 0, before.date) }) }
      : undefined;
    showToast(`Noté : ${refName} pour ${line.name}${'lineIndex' in target ? '' : ', ajouté à la sortie'}${result.offList ? ' et retiré de la liste' : ''}`, undo);
    return true;
  }

  /** One product. True when it was noted without a question, so the next one can be scanned. */
  async function scanOne(): Promise<boolean> {
    try {
      const raw = await scanBarcode();
      if (raw === null || !alive.current || !latest.current) return false;
      if (barcodeError(raw)) {
        showToast('Ce code n’est pas un code-barres de produit.');
        return false;
      }
      const code = normalizeBarcode(raw);
      const { items: known, household: home } = getDataState();
      const match = matchScan(latest.current.lines, known, home?.products, code);
      if (match.kind === 'ref') {
        const target = 'itemId' in match.target ? targetFor(latest.current.lines, match.target.itemId) : match.target;
        return apply(target, code, { refId: match.refId });
      }
      setTyped('');
      setOther('');
      setPending({ code, name: match.name, target: null, looking: false });
    } catch (e) {
      showToast(e instanceof Error && e.message === 'module-installing' ? 'Le scanner s’installe. Réessaie dans un instant.' : 'Le scan n’a pas marché. Réessaie.');
    }
    return false;
  }

  /** Scans one product after another, until the scanner is closed or a product needs an answer. */
  async function scan(pauseFirst: boolean) {
    setScanning(true);
    let pause = pauseFirst;
    do {
      if (pause) await new Promise((resolve) => setTimeout(resolve, SCAN_PAUSE_MS));
      pause = true;
    } while (alive.current && (await scanOne()));
    setScanning(false);
  }

  async function pick(target: ScanTarget) {
    if (!pending) return;
    const { code, name } = pending;
    if (name) return finish(target, code, name, false);
    setPending({ ...pending, target, looking: true });
    const result = await lookupProductName(code);
    if (!alive.current || current.current?.code !== code) return;
    if (result !== 'unknown' && result !== 'failed') {
      rememberProduct(code, result.name, 'lookup');
      finish(target, code, result.name, false);
      return;
    }
    if (result === 'unknown') showToast('Produit inconnu, tape son nom.');
    setPending({ code, name: null, target, looking: false });
  }

  function finish(target: ScanTarget, code: string, name: string, typedByUser: boolean) {
    const noted = apply(target, code, { name });
    if (typedByUser) rememberProduct(code, name, 'user');
    setPending(null);
    if (noted) void scan(true);
  }

  const articles = items.filter((i) => i.kind !== 'category');
  const otherName = other.trim();
  /** The article typed in « Autre article »: the one of that name, or a new one. */
  function pickOther() {
    const same = exactMatch(articles, otherName);
    void pick(same ? targetFor(shown.lines, same.id) : { newName: otherName });
  }

  const asksName = pending !== null && pending.target !== null && !pending.looking;

  return (
    <Layout title="Sortie" back="/historique" entry={pending !== null}>
      <p className="muted">
        {[formatDateTime(shown.date), shopName, household?.memberNames[shown.finishedBy] ?? 'quelqu’un', formatCount(shown.lines.length, 'article', 'articles')].join(' · ')}
      </p>
      {isAndroidApp && !pending ? (
        <div className="actions">
          <button type="button" className="button button-primary" disabled={scanning} onClick={() => void scan(false)}>
            <Icon name="camera" /> Scanner les produits
          </button>
        </div>
      ) : null}
      {isAndroidApp && !pending ? <p className="muted">Le scanner se rouvre après chaque produit. Ferme-le quand tu as fini.</p> : null}

      {pending && pending.target === null ? (
        <section className="field">
          <h2 className="section-title">Quel article ?</h2>
          <p className="muted">{pending.name ?? pending.code}</p>
          {/* Above the trip's articles: under a long list, the field and its suggestions would be off screen. */}
          <Field label="Autre article" hint="Acheté sans être sur la liste">
            <input
              value={other}
              onChange={(e) => setOther(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && otherName !== '') pickOther();
              }}
              autoComplete="off"
              autoCapitalize="sentences"
              maxLength={80}
              enterKeyHint="done"
            />
          </Field>
          {otherName !== '' ? (
            <ul className="suggestions" aria-label="Suggestions">
              {suggest(articles, otherName).map((item) => (
                <li key={item.id}>
                  <button type="button" className="suggestion-main" onClick={() => void pick(targetFor(shown.lines, item.id))}>
                    <span className="item-name">{item.name}</span>
                  </button>
                </li>
              ))}
              {!exactMatch(articles, otherName) ? (
                <li>
                  <button type="button" className="suggestion-main" onClick={pickOther}>
                    <span className="item-name">Ajouter « {otherName} » (nouvel article)</span>
                  </button>
                </li>
              ) : null}
            </ul>
          ) : null}
          <ul className="list">
            {shown.lines.map((line, i) => {
              const item = items.find((it) => it.id === line.itemId);
              const reason = !item ? 'Article supprimé' : item.kind === 'category' ? 'Catégorie' : null;
              return (
                <li key={line.itemId}>
                  <button type="button" className="button button-block" disabled={reason !== null} onClick={() => void pick({ lineIndex: i })}>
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

      {asksName && pending.target !== null ? (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim() !== '') finish(pending.target!, pending.code, typed.trim(), true);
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

      {/* A question takes the list's place: under a long trip it would open off screen. */}
      {pending ? null : (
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
      )}
    </Layout>
  );
}

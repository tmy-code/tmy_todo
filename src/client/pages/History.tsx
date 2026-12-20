import { useEffect, useState } from 'react';
import type { Trip } from '../../shared/types.ts';
import { Layout } from '../components.tsx';
import { useData } from '../data.ts';
import { formatCount, formatDateTime } from '../format.ts';
import { Icon } from '../icons.tsx';
import { loadTrips, purgeOldTrips, TRIP_PAGE } from '../trip-data.ts';

/** « Historique »: the trips of « Terminer les courses », newest first, read on demand (ADR 0011). */
export function History() {
  const { shops, household } = useData();
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [more, setMore] = useState(false);
  const [lastPageFull, setLastPageFull] = useState(false);

  useEffect(() => {
    let alive = true;
    purgeOldTrips();
    loadTrips(null, 'cache')
      .then((cached) => alive && cached.length > 0 && setTrips((t) => t ?? cached))
      .catch(() => undefined)
      .then(() => loadTrips(null, 'server'))
      .then((fresh) => {
        if (!alive) return;
        setTrips(fresh);
        setLastPageFull(fresh.length >= TRIP_PAGE);
        setOffline(false);
      })
      .catch(() => alive && (setTrips((t) => t ?? []), setOffline(true)));
    return () => {
      alive = false;
    };
  }, []);

  async function showMore() {
    const last = trips?.[trips.length - 1];
    if (!last) return;
    setMore(true);
    let page: Trip[] = [];
    try {
      page = await loadTrips(last.date, 'server');
      setOffline(false);
    } catch {
      page = await loadTrips(last.date, 'cache').catch(() => []);
      setOffline(true);
    }
    setTrips((t) => [...(t ?? []), ...page]);
    setLastPageFull(page.length >= TRIP_PAGE);
    setMore(false);
  }

  const shopName = (t: Trip) => (t.shopId === null ? 'Sans magasin' : (shops.find((s) => s.id === t.shopId)?.name ?? 'Magasin supprimé'));

  return (
    <Layout title="Historique" back="/">
      {trips === null ? (
        <p className="empty loading" role="status">
          Chargement…
        </p>
      ) : trips.length === 0 ? (
        <p className="empty" role="status">
          {offline ? 'Hors ligne. Réessaie une fois connecté.' : 'Aucune sortie de courses pour le moment. « Terminer les courses » en ajoute une.'}
        </p>
      ) : (
        <>
          {offline ? <p className="muted" role="status">Hors ligne : les sorties les plus récentes peuvent manquer.</p> : null}
          <ul className="list">
            {trips.map((t) => (
              <li key={t.id}>
                <div className="item-line">
                  <a className="item-text" href={`#/historique/${t.id}`}>
                    <span className="item-name">{formatDateTime(t.date)}</span>
                    <span className="item-sub">
                      {[shopName(t), formatCount(t.lines.length, 'article', 'articles'), household?.memberNames[t.finishedBy] ?? 'quelqu’un'].join(' · ')}
                    </span>
                  </a>
                  <Icon name="chevron" />
                </div>
              </li>
            ))}
          </ul>
          {lastPageFull ? (
            <div className="actions">
              <button type="button" className="button button-block" disabled={more} aria-busy={more} onClick={() => void showMore()}>
                {more ? 'Chargement…' : 'Voir plus'}
              </button>
            </div>
          ) : null}
        </>
      )}
    </Layout>
  );
}

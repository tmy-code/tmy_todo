import { useEffect, useState } from 'react';
import { ShopChips, Layout, NotFound } from '../components.tsx';
import { addToList, loadPhoto, removeFromList, restoreItem, undoAddToList, useData } from '../data.ts';
import { showToast } from '../feedback.ts';
import { navigate } from '../router.ts';
import { formatDueDate } from '../../shared/priority.ts';

type PhotoState = { status: 'none' } | { status: 'loading' } | { status: 'ready'; src: string } | { status: 'unavailable' };

/** An article: its photo, what to remember when buying it, and the two things to do with it. */
export function ItemDetail({ itemId }: { itemId: string }) {
  const { items, shops, aisles } = useData();
  const item = items.find((i) => i.id === itemId);
  const version = item?.photoVersion ?? 0;
  const [photo, setPhoto] = useState<PhotoState>({ status: version > 0 ? 'loading' : 'none' });

  useEffect(() => {
    if (version === 0) {
      setPhoto({ status: 'none' });
      return;
    }
    let alive = true;
    setPhoto({ status: 'loading' });
    void loadPhoto(itemId, version).then((src) => {
      if (alive) setPhoto(src ? { status: 'ready', src } : { status: 'unavailable' });
    });
    return () => {
      alive = false;
    };
  }, [itemId, version]);

  if (!item) return <NotFound />;
  const aisle = aisles.find((a) => a.id === item.aisleId);

  function toggleList() {
    if (!item) return;
    if (item.onList) {
      const before = item;
      removeFromList(item.id);
      showToast(`${item.name} retiré de la liste`, { label: 'Annuler', run: () => restoreItem(before) });
    } else {
      addToList(item.id);
      const id = item.id;
      showToast(`${item.name} ajouté`, { label: 'Annuler', run: () => undoAddToList(id) });
    }
  }

  return (
    <Layout title={item.name} back="/articles">
      {photo.status === 'ready' ? <img className="photo-large" src={photo.src} alt={`Photo de ${item.name}`} /> : null}
      {photo.status === 'loading' ? <p className="photo-state">Chargement de la photo…</p> : null}
      {photo.status === 'unavailable' ? (
        <>
          {item.thumb ? <img className="photo-large" src={item.thumb} alt={`Photo de ${item.name}`} /> : null}
          <p className="photo-state">Photo disponible une fois en ligne</p>
        </>
      ) : null}

      <dl className="spec-list">
        {item.brand ? <Row label="Marque" value={item.brand} /> : null}
        {item.quantity ? <Row label="Quantité" value={item.quantity} /> : null}
        {item.note ? <Row label="Note" value={item.note} /> : null}
        {item.urgent ? (
          <div className="spec-row">
            <dt>Priorité</dt>
            <dd>
              <span className="chip chip-urgent">Urgent</span>
            </dd>
          </div>
        ) : null}
        {item.dueDate ? <Row label="À acheter avant le" value={formatDueDate(item.dueDate)} /> : null}
        <Row label="Rayon" value={aisle?.name ?? 'Non choisi'} />
        <div className="spec-row">
          <dt>Magasins</dt>
          <dd>{item.shopIds.length > 0 ? <ShopChips shopIds={item.shopIds} shops={shops} /> : 'Tous les magasins'}</dd>
        </div>
      </dl>

      <div className="actions actions-footer">
        <button type="button" className="button button-primary" onClick={toggleList}>
          {item.onList ? 'Retirer de la liste' : 'Ajouter à la liste'}
        </button>
        <button type="button" className="button" onClick={() => navigate(`/article/${item.id}/modifier`)}>
          Modifier
        </button>
      </div>
    </Layout>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="spec-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

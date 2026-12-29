import { useEffect, useState } from 'react';
import { itemHref } from '../../shared/categories.ts';
import { homeRows, remainingByShop, shopsWithItems } from '../../shared/shop-view.ts';
import type { Item, Shop, Trip } from '../../shared/types.ts';
import { CategoryChip, ForWhomChip, ItemThumb, Layout, PriorityChips, SubLine } from '../components.tsx';
import { finishShopping, removeFromList, restoreItem, useData } from '../data.ts';
import { showToast } from '../feedback.ts';
import { formatCount, formatDaysAgo, pluriel } from '../format.ts';
import { Icon } from '../icons.tsx';
import { isAndroidApp } from '../native.ts';
import { navigate } from '../router.ts';
import { watchRecentTrips } from '../trip-data.ts';
import { QuickAdd } from './QuickAdd.tsx';

/** The visible shops of one kind; hidden shops are left out. */
function shopsOfKind(shops: Shop[], kind: Shop['kind']): Shop[] {
  return shops.filter((s) => !s.archived && s.kind === kind);
}

/** One button per shop, leading to its view, with the count of articles left to buy there. */
function ShopRow({ shops, left }: { shops: Shop[]; left: Record<string, number> }) {
  return (
    <ul className="shop-row-picker">
      {shops.map((shop) => (
        <li key={shop.id}>
          <button type="button" className="button button-block shop-button" onClick={() => navigate(`/magasin/${shop.id}`)}>
            <span title={shop.name}>{shop.name}</span>
            <span className="shop-count">
              {shop.kind === 'online' ? 'En ligne · ' : ''}
              {left[shop.id] ? formatCount(left[shop.id]!, 'article', 'articles') : 'Tout est coché'}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function removeWithUndo(item: Item) {
  removeFromList(item.id);
  showToast(`${item.name} retiré de la liste`, { label: 'Annuler', run: () => restoreItem(item) });
}

const HIDDEN_KEY = 'tmy_todo.scanHidden';

/** Once home, the products of a recent trip are one tap from their scan (ADR 0011). Hidden on this phone only: the other one may
 *  be the one that scans. The scanner exists in the Android app only. */
function ScanOffers({ shops }: { shops: Shop[] }) {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [hidden, setHidden] = useState<string[]>(() => (localStorage.getItem(HIDDEN_KEY) ?? '').split(','));
  useEffect(() => watchRecentTrips(setTrips), []);
  const shown = trips.filter((t) => !hidden.includes(t.id));
  if (shown.length === 0) return null;

  function hide(id: string) {
    // At most three trips are offered at a time: older ids are no longer needed.
    const next = [id, ...hidden].slice(0, 10);
    localStorage.setItem(HIDDEN_KEY, next.join(','));
    setHidden(next);
  }

  return (
    <ul className="list" aria-label="Produits à scanner">
      {shown.map((t) => {
        const where = t.shopId === null ? 'Sans magasin' : (shops.find((s) => s.id === t.shopId)?.name ?? 'Magasin supprimé');
        const title = `${where}, ${formatDaysAgo(t.date, Date.now())}`;
        return (
          <li key={t.id}>
            <div className="item-line">
              <Icon name="camera" />
              <a className="item-text" href={`#/historique/${t.id}`}>
                <span className="item-name">Scanner les produits</span>
                <span className="item-sub">{title}</span>
              </a>
              <button type="button" className="icon-button icon-button-small" aria-label={`Masquer le scan : ${title}`} onClick={() => hide(t.id)}>
                <Icon name="close" />
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** The home screen: pick the shop you are in, see the whole list, add an article in two taps. */
export function Home() {
  const { items, shops, household } = useData();
  const left = remainingByShop(items, shops);
  const rows = homeRows(items);
  const onList = items.filter((i) => i.onList);
  const checked = onList.filter((i) => i.checked);
  const names = household?.memberNames ?? {};
  const withItems = shopsWithItems(items, shops);
  const picker = [...shopsOfKind(withItems, 'store'), ...shopsOfKind(withItems, 'online')];

  function clearBought() {
    const { count, undo } = finishShopping(null);
    showToast(`${count} ${pluriel(count, 'article retiré', 'articles retirés')} de la liste`, { label: 'Annuler', run: undo });
  }

  return (
    <Layout title="Courses" bottom={<QuickAdd items={items} />}>
      {shops.every((s) => s.archived) ? (
        <div className="empty">
          <p>Ajoute les magasins où tu fais tes courses pour voir quoi acheter dans chacun.</p>
          <button type="button" className="button" onClick={() => navigate('/magasins')}>
            <Icon name="plus" /> Ajouter un magasin
          </button>
        </div>
      ) : null}
      {picker.length > 0 ? (
        <>
          <h2 className="section-title">Magasins</h2>
          <ShopRow shops={picker} left={left} />
        </>
      ) : null}

      {isAndroidApp ? <ScanOffers shops={shops} /> : null}

      <div className="heading-row heading-row-section">
        <h2 className="section-title">Liste ({onList.length})</h2>
        <a className="button button-small" href="#/historique">
          Historique
        </a>
      </div>
      {onList.length === 0 ? (
        <p className="empty">Ta liste est vide. Ajoute un article en bas de l’écran.</p>
      ) : (
        <ul className="list">
          {rows.map((item) => (
            <li key={item.id}>
              <div className="item-line">
                <ItemThumb item={item} />
                <a className="item-text" href={item.kind === 'category' ? `#/choisir/${item.id}` : itemHref(item)}>
                  <span className="item-name">{item.name}</span>
                  <SubLine item={item} />
                  {item.kind === 'category' ? <CategoryChip /> : null}
                  <ForWhomChip forWhom={item.forWhom} />
                  <PriorityChips item={item} />
                  {item.checked ? (
                    <span className="chip chip-by">
                      <Icon name="check" /> acheté{item.checkedBy ? ` par ${names[item.checkedBy] ?? 'quelqu’un'}` : ''}
                    </span>
                  ) : null}
                </a>
                <button type="button" className="icon-button icon-button-small" aria-label={`Retirer ${item.name} de la liste`} onClick={() => removeWithUndo(item)}>
                  <Icon name="close" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {checked.length > 0 ? (
        <button type="button" className="button button-block" onClick={clearBought}>
          Retirer {checked.length === 1 ? 'l’article acheté' : `les ${checked.length} articles achetés`}
        </button>
      ) : null}
    </Layout>
  );
}

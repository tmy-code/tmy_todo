import { itemHref, subLine } from '../../shared/categories.ts';
import { homeRows, remainingByShop, shopsWithItems } from '../../shared/shop-view.ts';
import type { Item, Shop } from '../../shared/types.ts';
import { CategoryChip, ForWhomChip, ItemThumb, Layout, PriorityChips } from '../components.tsx';
import { finishShopping, removeFromList, restoreItem, useData } from '../data.ts';
import { showToast } from '../feedback.ts';
import { formatCount, pluriel } from '../format.ts';
import { Icon } from '../icons.tsx';
import { navigate } from '../router.ts';
import { QuickAdd } from './QuickAdd.tsx';

/** The visible shops of one kind; hidden shops are left out. */
function shopsOfKind(shops: Shop[], kind: Shop['kind']): Shop[] {
  return shops.filter((s) => !s.archived && s.kind === kind);
}

/** One button per shop, leading to its view, with the count of articles left to buy there. */
function ShopGrid({ shops, left }: { shops: Shop[]; left: Record<string, number> }) {
  return (
    <ul className="shop-grid">
      {shops.map((shop) => (
        <li key={shop.id}>
          <button type="button" className="button button-block shop-button" onClick={() => navigate(`/magasin/${shop.id}`)}>
            <span title={shop.name}>{shop.name}</span>
            <span className="shop-count">{left[shop.id] ? formatCount(left[shop.id]!, 'article', 'articles') : 'Tout est coché'}</span>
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

/** The home screen: pick the shop you are in, see the whole list, add an article in two taps. */
export function Home() {
  const { items, shops, household } = useData();
  const left = remainingByShop(items, shops);
  const rows = homeRows(items);
  const onList = items.filter((i) => i.onList);
  const checked = onList.filter((i) => i.checked);
  const names = household?.memberNames ?? {};
  const withItems = shopsWithItems(items, shops);
  const stores = shopsOfKind(withItems, 'store');
  const online = shopsOfKind(withItems, 'online');

  function clearBought() {
    const { count, undo } = finishShopping(null);
    showToast(`${count} ${pluriel(count, 'article retiré', 'articles retirés')} de la liste`, { label: 'Annuler', run: undo });
  }

  return (
    <Layout title="Courses" bottom={<QuickAdd items={items} />}>
      {shopsOfKind(shops, 'store').length === 0 ? (
        <p className="muted">Aucun magasin pour le moment. Ajoute-en un dans Réglages &gt; Magasins.</p>
      ) : null}
      {stores.length > 0 ? (
        <>
          <h2 className="section-title">Je suis à…</h2>
          <ShopGrid shops={stores} left={left} />
        </>
      ) : null}
      {online.length > 0 ? (
        <>
          <h2 className="section-title">À commander en ligne</h2>
          <ShopGrid shops={online} left={left} />
        </>
      ) : null}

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
                  {subLine(item) ? <span className="item-sub">{subLine(item)}</span> : null}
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

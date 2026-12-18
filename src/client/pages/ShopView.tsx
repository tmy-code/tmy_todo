import { shopSections } from '../../shared/shop-view.ts';
import type { Item } from '../../shared/types.ts';
import { ForWhomChip, ItemThumb, Layout, NotFound, PriorityChips } from '../components.tsx';
import { finishShopping, setChecked, useData } from '../data.ts';
import { showToast } from '../feedback.ts';
import { pluriel } from '../format.ts';
import { Icon } from '../icons.tsx';
import { navigate } from '../router.ts';
import { QuickAdd } from './QuickAdd.tsx';

/** The list as seen in one shop: its rayons in the shop's order, one big tap per article to tick it. */
export function ShopView({ shopId }: { shopId: string }) {
  const { items, shops } = useData();
  const shop = shops.find((s) => s.id === shopId);
  if (!shop) return <NotFound />;
  const { sections, remaining, checkedHere } = shopSections(items, shop);

  function toggle(item: Item) {
    setChecked(item.id, !item.checked, shopId);
  }

  function finish() {
    const { count, undo } = finishShopping(shopId);
    showToast(`${count} ${pluriel(count, 'article retiré', 'articles retirés')} de la liste`, { label: 'Annuler', run: undo });
    navigate('/');
  }

  return (
    <Layout title={shop.name} back="/">
      <p className="muted">{remaining === 0 ? 'Plus rien à acheter' : `${remaining} ${pluriel(remaining, 'restant', 'restants')}`}</p>
      {sections.length === 0 ? (
        <div className="empty">
          <p>Rien à acheter ici. Ajoute un article juste en dessous.</p>
        </div>
      ) : (
        sections.map((section) => (
          <section key={section.key}>
            {/* A shop with no rayons has one "À acheter" list: its heading would add nothing on screen. */}
            <h2 className={sections.length === 1 && section.key === 'all' ? 'visually-hidden' : 'group-title'}>{section.title}</h2>
            <ul className="list">
              {section.rows.map((item) => (
                <li key={item.id} className={`shop-row${item.checked ? ' shop-row-checked' : ''}`}>
                  <button type="button" className="shop-row-main" aria-pressed={item.checked} onClick={() => toggle(item)}>
                    <span className="tick" aria-hidden="true">
                      <Icon name="check" />
                    </span>
                    <ItemThumb item={item} />
                    <span className="item-text">
                      <span className="item-name">{item.name}</span>
                      {item.brand || item.quantity ? <span className="item-sub">{[item.brand, item.quantity].filter(Boolean).join(' · ')}</span> : null}
                      <ForWhomChip forWhom={item.forWhom} />
                      <PriorityChips item={item} />
                      {item.note ? <span className="item-note">{item.note}</span> : null}
                    </span>
                  </button>
                  <a className="icon-button" href={`#/article/${item.id}`} aria-label={`Modifier ${item.name}`}>
                    <Icon name="chevron" />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      <QuickAdd items={items} shopId={shopId}>
        {checkedHere === 0 ? <p className="hint">Coche les articles achetés</p> : null}
        <button type="button" className="button button-primary button-block" disabled={checkedHere === 0} onClick={finish}>
          Terminer les courses ({checkedHere})
        </button>
      </QuickAdd>
    </Layout>
  );
}

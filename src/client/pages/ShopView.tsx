import { useEffect, useRef, useState } from 'react';
import { itemHref } from '../../shared/categories.ts';
import { MAX_REFS, REF_NAME_MAX } from '../../shared/limits.ts';
import { refsForChoice } from '../../shared/product-refs.ts';
import { shopSections } from '../../shared/shop-view.ts';
import type { Item } from '../../shared/types.ts';
import { CategoryChip, ForWhomChip, ItemThumb, Layout, NotFound, PriorityChips, SubLine } from '../components.tsx';
import { addProductRef, chooseRef, finishShopping, setChecked, useData } from '../data.ts';
import { showToast } from '../feedback.ts';
import { pluriel } from '../format.ts';
import { Icon } from '../icons.tsx';
import { navigate } from '../router.ts';
import { QuickAdd } from './QuickAdd.tsx';

/** "Produit pris ?": under a ticked article, a tap on the reference that went in the basket. */
function RefStrip({ item, onClose }: { item: Item; onClose: () => void }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  // An exact product was wanted: ticking noted it already, so only offer to correct it.
  const [asking, setAsking] = useState(item.checkedRefId === null);
  const taken = item.refs.find((r) => r.id === item.checkedRefId);
  const refs = refsForChoice(item.refs ?? []);
  const box = useRef<HTMLDivElement>(null);
  // On the last rows the strip opens under the bottom panel (Ajouter un article, Terminer): bring it into view.
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [adding, asking]);

  function pick(refId: string) {
    chooseRef(item.id, refId);
    onClose();
  }

  /** Another product was taken but not named: the wanted one must not be recorded as bought. */
  function later() {
    if (taken) chooseRef(item.id, null);
    onClose();
  }

  function addOther() {
    if (name.trim() === '') return;
    addProductRef(item.id, { name, barcode: '', opinion: null }, true);
    onClose();
  }

  if (!asking && taken) {
    return (
      <div className="ref-strip" ref={box}>
        <button type="button" className="choice-chip" onClick={() => setAsking(true)}>
          J’ai pris un autre produit
        </button>
      </div>
    );
  }

  return (
    <div className="ref-strip" ref={box}>
      <span className="field-label">Produit pris ?</span>
      <div className="choice-chips" role="group" aria-label="Produit pris">
        {refs.map((r) => (
          <button key={r.id} type="button" className="choice-chip" onClick={() => pick(r.id)}>
            {r.name}
            {r.opinion === 'liked' ? ' · a plu' : r.opinion === 'disliked' ? ' · n’a pas plu' : ''}
          </button>
        ))}
        {refs.length < MAX_REFS && !adding ? (
          <button type="button" className="choice-chip" onClick={() => setAdding(true)}>
            Autre
          </button>
        ) : null}
        <button type="button" className="choice-chip" onClick={later}>
          Plus tard
        </button>
      </div>
      {adding ? (
        <div className="actions">
          <input
            aria-label="Nom du produit"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addOther();
              }
            }}
            maxLength={REF_NAME_MAX}
            autoComplete="off"
            enterKeyHint="done"
            autoFocus
          />
          <button type="button" className="button button-primary" disabled={name.trim() === ''} onClick={addOther}>
            Ajouter
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** The list as seen in one shop: its rayons in the shop's order, one big tap per article to tick it. */
export function ShopView({ shopId }: { shopId: string }) {
  const { items, shops } = useData();
  const [chooserFor, setChooserFor] = useState<string | null>(null);
  const shop = shops.find((s) => s.id === shopId);
  if (!shop) return <NotFound />;
  const { sections, remaining, checkedHere } = shopSections(items, shop);

  function toggle(item: Item) {
    if (item.kind === 'category' && !item.checked) {
      navigate(`/choisir/${item.id}/${shopId}`);
      return;
    }
    setChecked(item.id, !item.checked, shopId);
    // Ticking an article that has references or belongs to a category asks which reference went in the basket
    // (or, when an exact one was wanted, notes it and offers to correct it).
    const asks = !item.checked && item.kind !== 'category' && ((item.refs ?? []).length > 0 || (item.categoryIds ?? []).length > 0);
    setChooserFor(asks ? item.id : null);
  }

  function finish() {
    const { count, tripId, undo } = finishShopping(shopId);
    const trip = `/historique/${tripId}`;
    const takeBack = () => {
      undo();
      // The trip is gone with it: do not leave its screen open.
      if (window.location.hash === `#${trip}`) navigate('/', { replace: true });
    };
    showToast(`${count} ${pluriel(count, 'article retiré', 'articles retirés')} de la liste`, { label: 'Annuler', run: takeBack });
    // Replaces the shop's screen, so Back goes home.
    navigate(tripId ? trip : '/', { replace: true });
  }

  return (
    <Layout
      title={shop.name}
      back="/"
      bottom={
        <QuickAdd items={items} shopId={shopId}>
          <button type="button" className="button button-primary button-block" disabled={checkedHere === 0} onClick={finish}>
            Terminer les courses ({checkedHere})
          </button>
        </QuickAdd>
      }
    >
      <p className="muted">{remaining === 0 ? 'Plus rien à acheter' : `${remaining} ${pluriel(remaining, 'restant', 'restants')}`}
        {remaining > 0 && checkedHere === 0 ? ' · Coche les articles achetés' : ''}</p>
      {sections.length === 0 ? (
        <div className="empty">
          <p>Rien à acheter ici. Ajoute un article avec le + en bas de l’écran.</p>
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
                      <SubLine item={item} />
                      {item.kind === 'category' ? <CategoryChip /> : null}
                      {item.checked && item.checkedRefId ? (
                        <span className="chip-row">
                          <span className="chip chip-neutral">{item.refs?.find((r) => r.id === item.checkedRefId)?.name ?? ''}</span>
                        </span>
                      ) : null}
                      <ForWhomChip forWhom={item.forWhom} />
                      <PriorityChips item={item} />
                      {item.note ? <span className="item-note">{item.note}</span> : null}
                    </span>
                  </button>
                  <a className="icon-button" href={itemHref(item)} aria-label={`Modifier ${item.name}`}>
                    <Icon name="chevron" />
                  </a>
                  {chooserFor === item.id && item.checked ? <RefStrip item={item} onClose={() => setChooserFor(null)} /> : null}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </Layout>
  );
}

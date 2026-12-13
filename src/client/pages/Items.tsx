import { useState } from 'react';
import { suggest } from '../../shared/search.ts';
import type { Item } from '../../shared/types.ts';
import { ItemThumb, Layout } from '../components.tsx';
import { addToList, undoAddToList, useData } from '../data.ts';
import { showToast } from '../feedback.ts';
import { Icon } from '../icons.tsx';
import { navigate } from '../router.ts';

/** The memory of every article ever added, to find one and put it back on the list. */
export function Items() {
  const { items } = useData();
  const [query, setQuery] = useState('');
  const shown = query.trim() === '' ? items : suggest(items, query, items.length);

  function add(item: Item) {
    addToList(item.id);
    showToast(`${item.name} ajouté`, { label: 'Annuler', run: () => undoAddToList(item.id) });
  }

  return (
    <Layout
      title={`Articles (${items.length})`}
      titleAction={
        <button type="button" className="button button-small" onClick={() => navigate('/article/nouveau')}>
          <Icon name="plus" /> Nouvel article
        </button>
      }
    >
      <label className="field">
        <span className="field-label">Chercher un article</span>
        <input className="search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
      </label>
      {items.length === 0 ? (
        <p className="empty">Aucun article pour le moment. Ils apparaissent ici dès que tu les ajoutes à la liste.</p>
      ) : shown.length === 0 ? (
        <p className="empty">Aucun article ne correspond à « {query.trim()} ».</p>
      ) : (
        <ul className="list">
          {shown.map((item) => (
            <li key={item.id}>
              <div className="item-line">
                <ItemThumb item={item} />
                <a className="item-text" href={`#/article/${item.id}`}>
                  <span className="item-name">{item.name}</span>
                  {item.brand || item.quantity ? <span className="item-sub">{[item.brand, item.quantity].filter(Boolean).join(' · ')}</span> : null}
                </a>
                {item.onList ? (
                  <span className="chip chip-neutral">Dans la liste</span>
                ) : (
                  <button type="button" className="button button-small" aria-label={`Ajouter ${item.name} à la liste`} onClick={() => add(item)}>
                    Ajouter
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Layout>
  );
}

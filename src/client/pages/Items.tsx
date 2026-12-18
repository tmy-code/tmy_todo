import { useState } from 'react';
import { categoriesOf, categoryMembers, subLine } from '../../shared/categories.ts';
import { suggest } from '../../shared/search.ts';
import type { Item } from '../../shared/types.ts';
import { ItemThumb, Layout } from '../components.tsx';
import { addToList, undoAddToList, useData } from '../data.ts';
import { showToast } from '../feedback.ts';
import { Icon } from '../icons.tsx';
import { formatCount } from '../format.ts';
import { navigate } from '../router.ts';

type Tab = 'articles' | 'categories';
/** Kept for the app's lifetime, so coming back from a category's page shows the Catégories tab again. */
let lastTab: Tab = 'articles';

/** The memory of every article ever added, to find one and put it back on the list. */
export function Items() {
  const { items: all } = useData();
  const [tab, setTabState] = useState<Tab>(lastTab);
  function setTab(t: Tab) {
    lastTab = t;
    setTabState(t);
  }
  const [query, setQuery] = useState('');
  const items = all.filter((i) => i.kind !== 'category');
  const categories = categoriesOf(all);
  const shown = query.trim() === '' ? items : suggest(items, query, items.length);

  function add(item: Item) {
    addToList(item.id);
    showToast(`${item.name} ajouté`, { label: 'Annuler', run: () => undoAddToList(item.id) });
  }

  return (
    <Layout
      title={tab === 'articles' ? `Articles (${items.length})` : `Catégories (${categories.length})`}
      titleAction={
        tab === 'articles' ? (
          <button type="button" className="button button-small" onClick={() => navigate('/article/nouveau')}>
            <Icon name="plus" /> Nouvel article
          </button>
        ) : (
          <button type="button" className="button button-small" onClick={() => navigate('/categorie/nouvelle')}>
            <Icon name="plus" /> Nouvelle catégorie
          </button>
        )
      }
    >
      <div className="segmented" role="group" aria-label="Afficher">
        {([['articles', 'Articles'], ['categories', 'Catégories']] as const).map(([key, label]) => (
          <button key={key} type="button" className={tab === key ? 'on' : ''} aria-pressed={tab === key} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'categories' ? (
        categories.length === 0 ? (
          <div className="empty">
            <p>Aucune catégorie. Une catégorie regroupe des articles, par ex. « Petit déjeuner ».</p>
            <button type="button" className="button" onClick={() => navigate('/categorie/nouvelle')}>
              Nouvelle catégorie
            </button>
          </div>
        ) : (
          <ul className="list">
            {categories.map((cat) => {
              const members = categoryMembers(all, cat.id);
              const names = members.slice(0, 3).map((m) => m.name).join(', ');
              return (
                <li key={cat.id}>
                  <div className="item-line">
                    <ItemThumb item={cat} />
                    <a className="item-text" href={`#/categorie/${cat.id}`}>
                      <span className="item-name">{cat.name}</span>
                      <span className="item-sub">{[formatCount(members.length, 'article', 'articles'), names].filter((x) => x !== '').join(' · ')}</span>
                    </a>
                    {cat.onList ? (
                      <span className="chip chip-neutral">Dans la liste</span>
                    ) : (
                      <button type="button" className="button button-small" aria-label={`Ajouter ${cat.name} à la liste`} onClick={() => add(cat)}>
                        Ajouter
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : (
        <>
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
                  {subLine(item) ? <span className="item-sub">{subLine(item)}</span> : null}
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
        </>
      )}
    </Layout>
  );
}

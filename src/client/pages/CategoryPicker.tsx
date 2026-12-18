import { useState } from 'react';
import { choiceRows, formatSince } from '../../shared/categories.ts';
import { preferredRef } from '../../shared/product-refs.ts';
import { Layout, NotFound } from '../components.tsx';
import { chooseFromCategory, createArticleInCategory, setChecked, useData } from '../data.ts';
import { showToast } from '../feedback.ts';
import { pluriel } from '../format.ts';
import { Icon } from '../icons.tsx';
import { goBack, navigate } from '../router.ts';

/** Choose which articles of a category to buy: at home they go on the list, in a shop they are ticked there. */
export function CategoryPicker({ categoryId, shopId }: { categoryId: string; shopId: string | null }) {
  const { items } = useData();
  const category = items.find((i) => i.id === categoryId && i.kind === 'category');
  const [selected, setSelected] = useState<string[]>([]);
  const [other, setOther] = useState('');
  if (!category) return <NotFound />;
  const cat = category;
  const back = shopId ? `/magasin/${shopId}` : '/';
  const rows = choiceRows(items, categoryId);
  const chosen = selected.filter((id) => rows.some((r) => r.id === id));
  const now = Date.now();

  function toggle(id: string) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  function addOther() {
    const name = other.trim();
    if (name === '') return;
    const id = createArticleInCategory(name, categoryId);
    setSelected((s) => [...s, id]);
    setOther('');
  }

  // Text typed in « Autre article » but not added yet counts as a choice.
  const pending = other.trim();
  const count = chosen.length + (pending === '' ? 0 : 1);

  function confirm() {
    if (count === 0) return;
    const ids = pending === '' ? chosen : [...chosen, createArticleInCategory(pending, categoryId)];
    const { undo } = chooseFromCategory(categoryId, ids, shopId);
    showToast(`${ids.length} ${pluriel(ids.length, 'article choisi', 'articles choisis')}`, { label: 'Annuler', run: undo });
    goBack(back);
  }

  function tickWithoutChoosing() {
    if (!shopId) return;
    setChecked(cat.id, true, shopId);
    goBack(back);
  }

  return (
    <Layout
      title={category.name}
      back={back}
      entry
      titleAction={
        <button type="button" className="button button-small" onClick={() => navigate(`/categorie/${categoryId}`)}>
          <Icon name="pencil" /> Modifier
        </button>
      }
    >
      {category.note ? <p className="item-note">{category.note}</p> : null}
      {rows.length === 0 ? (
        <p className="empty">Aucun article dans cette catégorie. Ajoutes-en un ci-dessous ou depuis Modifier.</p>
      ) : (
        <ul className="list">
          {rows.map((a) => {
            const on = selected.includes(a.id);
            const ref = preferredRef(a.refs ?? []);
            return (
              <li key={a.id}>
                <button type="button" className="choice-chip pick-row" aria-pressed={on} onClick={() => toggle(a.id)}>
                  {on ? <Icon name="check" /> : null}
                  <span className="item-text">
                    <span className="item-name">{a.name}</span>
                    <span className="item-sub">{formatSince(a.lastBoughtAt, now)}</span>
                    {ref ? <span className="item-sub">{ref.opinion === 'liked' ? `${ref.name} · a plu` : ref.name}</span> : null}
                  </span>
                  {a.onList ? <span className="chip chip-neutral">Dans la liste</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="field">
        <label className="field-label" htmlFor="picker-other">
          Autre article
        </label>
        <input
          id="picker-other"
          value={other}
          onChange={(e) => setOther(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addOther();
            }
          }}
          maxLength={80}
          autoComplete="off"
          enterKeyHint="done"
        />
        <div className="actions">
          <button type="button" className="button" disabled={other.trim() === ''} onClick={addOther}>
            Ajouter
          </button>
        </div>
      </div>

      <div className="sticky-actions">
        {count === 0 && rows.length > 0 ? <p className="hint">Choisis au moins un article.</p> : null}
        {shopId ? (
          <>
            <button type="button" className="button button-primary button-block" disabled={count === 0} onClick={confirm}>
              J’ai pris ces articles ({count})
            </button>
            <button type="button" className="button button-block" onClick={tickWithoutChoosing}>
              Cocher sans choisir
            </button>
          </>
        ) : (
          <button type="button" className="button button-primary button-block" disabled={count === 0} onClick={confirm}>
            Ajouter à la liste ({count})
          </button>
        )}
      </div>
    </Layout>
  );
}

import { useEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { itemHref } from '../../shared/categories.ts';
import { wantedRef } from '../../shared/product-refs.ts';
import { exactMatch, suggestLevels, type Suggestion } from '../../shared/search.ts';
import { availableIn } from '../../shared/shop-view.ts';
import type { Item, ItemKind } from '../../shared/types.ts';
import { addToList, createItemOnList, deleteItem, setWantedRef, undoAddToList } from '../data.ts';
import { CategoryChip, ItemThumb, SubLine } from '../components.tsx';
import { showToast } from '../feedback.ts';
import { Icon } from '../icons.tsx';
import { navigate } from '../router.ts';

/** The toast's second button: open the new line's form to add a brand, a quantity or a photo. */
const refine = (item: Pick<Item, 'id' | 'kind'>) => ({ label: 'Préciser', run: () => navigate(itemHref(item).slice(1)) });

/** How far the on-screen keyboard covers the page, when the WebView does not shrink for it. */
export function useKeyboardOffset(): number {
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    // When the WebView itself shrinks for the keyboard, the page already moved: only shift when it did not.
    const startHeight = window.innerHeight;
    const update = () => {
      const resized = window.innerHeight < startHeight - 80;
      setOffset(resized ? 0 : Math.max(0, Math.round(startHeight - viewport.height - viewport.offsetTop)));
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);
  return offset;
}

export function useQuickAddInput() {
  const input = useRef<HTMLInputElement>(null);

  // The menu bar steps aside while typing (see styles.css), so it never sits between the field and the keyboard.
  useEffect(() => () => document.body.classList.remove('quick-add-focused'), []);

  // Android's Back closes the keyboard but leaves the focus in the field: when the window grows back to its full
  // height, drop the focus so the menu bar returns.
  useEffect(() => {
    let tallest = window.innerHeight;
    function onResize() {
      const h = window.innerHeight;
      if (h > tallest) tallest = h;
      if (h >= tallest - 80 && document.activeElement === input.current) input.current?.blur();
    }
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return input;
}

/** Nothing left to add: on the list already, for that exact product when the suggestion is one. */
function alreadyListed({ item, ref }: Suggestion): boolean {
  return item.onList && (ref === null || item.checked || wantedRef(item)?.id === ref.id);
}

/** The field at the bottom of the list: type, tap a suggestion (a category, an article or one exact product), done. The best match
 *  sits nearest the thumb.
 *  In a shop's view (`shopId`), the article added, new or not, is put in that shop.
 *  With `children` (the shop view's "Terminer les courses") the panel rests on one line: a "+" that opens the field, then them. */
export function QuickAdd({ items, shopId, children }: { items: Item[]; shopId?: string; children?: ReactNode }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(!children);
  const closedByButton = useRef(false);
  const input = useQuickAddInput();
  const offset = useKeyboardOffset();
  const suggestions = suggestLevels(items, text);
  const exact = exactMatch(items, text);
  const typed = text.trim();

  function addExisting(suggestion: Suggestion) {
    const { item, ref } = suggestion;
    if (alreadyListed(suggestion)) {
      showToast(`${item.name} est déjà dans la liste`);
    } else if (item.onList) {
      const before = item.wantedRefId;
      // An article meant for other shops would not show up in this one.
      const addShop = shopId && !availableIn(item, shopId) ? shopId : undefined;
      setWantedRef(item.id, ref!.id, addShop ? { add: addShop } : undefined);
      showToast(`${item.name} : ${ref!.name} demandé`, { label: 'Annuler', run: () => setWantedRef(item.id, before, addShop ? { remove: addShop } : undefined) });
    } else {
      const addShop = shopId && !item.shopIds.includes(shopId) ? shopId : undefined;
      addToList(item.id, addShop, ref?.id);
      showToast(`${ref ? `${item.name} : ${ref.name}` : item.name} ajouté`, { label: 'Annuler', run: () => undoAddToList(item.id, addShop) }, refine(item));
    }
    done();
  }

  function addNew(kind: ItemKind = 'article') {
    const name = typed;
    const id = createItemOnList(name, shopId, kind);
    showToast(`${name} ajouté`, { label: 'Annuler', run: () => deleteItem(id) }, refine({ id, kind }));
    done();
  }

  function done() {
    setText('');
    input.current?.focus();
  }

  // Touching a suggestion would take the focus from the field first: the keyboard closes, the menu bar comes back and
  // the panel moves before the click lands, so it missed and needed a second tap. Keeping the focus adds in one tap.
  const keepFocus = (event: MouseEvent) => event.preventDefault();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (typed === '') return;
    // The Enter key takes the nearest match: "be" adds Beurre, never a new article « be » (its own row does that).
    const best = exact ? { item: exact, ref: null } : suggestions[0];
    if (!best) addNew();
    else if (alreadyListed(best) && !exact) showToast(`${best.item.name} est déjà dans la liste`);
    else addExisting(best);
  }

  function close() {
    // Removing a focused field fires no blur, and the menu bar would stay hidden.
    input.current?.blur();
    closedByButton.current = true;
    setText('');
    setOpen(false);
  }

  if (!open) {
    return (
      <div className="quick-add quick-add-row">
        <button type="button" className="icon-button quick-add-open" autoFocus={closedByButton.current} aria-label="Ajouter un article" onClick={() => {
          closedByButton.current = false;
          setOpen(true);
        }}>
          <Icon name="plus" />
        </button>
        {children}
      </div>
    );
  }

  return (
    <form className="quick-add" onSubmit={submit} style={offset > 0 ? { transform: `translateY(-${offset}px)` } : undefined}>
      {typed !== '' ? (
        <ul className="suggestions" aria-label="Suggestions">
          {!exact ? (
            <li>
              <button type="button" className="suggestion-main" onMouseDown={keepFocus} onClick={() => addNew()}>
                <span className="item-name">Ajouter « {typed} » (nouvel article)</span>
              </button>
              <button type="button" className="button button-small" aria-label={`Ajouter la catégorie « ${typed} »`} onMouseDown={keepFocus} onClick={() => addNew('category')}>
                Catégorie
              </button>
            </li>
          ) : null}
          {[...suggestions].reverse().map((s) => (
            <li key={`${s.item.id}/${s.ref?.id ?? ''}`}>
              <button type="button" className="suggestion-main" disabled={alreadyListed(s)} onMouseDown={keepFocus} onClick={() => addExisting(s)}>
                {s.ref ? null : <ItemThumb item={s.item} />}
                <span className="item-text">
                  <span className="item-name">{s.ref?.name ?? s.item.name}</span>
                  {s.ref ? <span className="item-sub">Produit · {s.item.name}</span> : <SubLine item={s.item} />}
                  {s.item.kind === 'category' ? <CategoryChip /> : null}
                </span>
                {alreadyListed(s) ? <span className="chip chip-neutral">Déjà dans la liste</span> : <span className="chip">Ajouter</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="quick-add-row">
        <input
          ref={input}
          autoFocus={!!children}
          id="item-quick-add"
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => document.body.classList.add('quick-add-focused')}
          onBlur={() => {
            document.body.classList.remove('quick-add-focused');
            if (children && typed === '') setOpen(false);
          }}
          enterKeyHint="done"
          autoComplete="off"
          autoCapitalize="sentences"
          aria-label="Ajouter un article"
          placeholder="Ajouter un article"
        />
        {children ? (
          <button type="button" className="icon-button" aria-label="Fermer l’ajout" onMouseDown={keepFocus} onClick={close}>
            <Icon name="close" />
          </button>
        ) : null}
      </div>
    </form>
  );
}

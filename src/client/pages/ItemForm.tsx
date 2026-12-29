import { useEffect, useRef, useState } from 'react';
import { categoriesOf, isCategory, knownCategoryIds } from '../../shared/categories.ts';
import { MAX_CATEGORY_IDS } from '../../shared/limits.ts';
import { itemChanges } from '../../shared/list-actions.ts';
import { refsForChoice, wantedRef } from '../../shared/product-refs.ts';
import type { ItemFields } from '../../shared/types.ts';
import { useAutoSave } from '../auto-save.ts';
import { confirmDelete, Field, FormError, ItemThumb, Layout, MultiSelect, NotFound, SaveButton } from '../components.tsx';
import { addToList, createItem, deleteItem, loadPhoto, removeFromList, restoreItem, setWantedRef, undoAddToList, updateItem, useData, type PhotoChange } from '../data.ts';
import { confirmAction, showToast } from '../feedback.ts';
import { Icon } from '../icons.tsx';
import { setLeaveGuard, pickPhoto } from '../native.ts';
import { compressPhoto } from '../photo.ts';
import { goBack } from '../router.ts';
import { CategoryForm } from './CategoryForm.tsx';
import { AisleFields, ForWhomField, PriorityFields, ShopFields, type NewShop } from './ItemFormParts.tsx';
import { ProductRefSection } from './ProductRefForm.tsx';

type SavedPhoto = { status: 'none' } | { status: 'loading' } | { status: 'ready'; src: string } | { status: 'unavailable' };

const EMPTY: ItemFields = { name: '', brand: '', quantity: '', note: '', aisleByShop: {}, shopIds: [], urgent: false, dueDate: null, forWhom: null };

/** The article whose « Plus de détails » was left open, so coming back from one of its references shows them again. */
let openDetailsOf: string | null = null;

/** Creates an article (`itemId` null) or edits one, which saves itself: tapping an article anywhere opens this form. */
export function ItemForm({ itemId }: { itemId: string | null }) {
  const { items } = useData();
  const item = itemId ? items.find((i) => i.id === itemId) : undefined;
  const initial: ItemFields = item
    ? { name: item.name, brand: item.brand, quantity: item.quantity, note: item.note, aisleByShop: item.aisleByShop, shopIds: item.shopIds, urgent: item.urgent, dueDate: item.dueDate, forWhom: item.forWhom }
    : EMPTY;
  const [fields, setFields] = useState<ItemFields>(initial);
  const [photo, setPhoto] = useState<PhotoChange | undefined>(undefined);
  const [replacing, setReplacing] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [newShop, setNewShop] = useState<NewShop>(null);
  const [detailsOpen, setDetailsOpen] = useState(itemId !== null && openDetailsOf === itemId);
  const categories = categoriesOf(items);
  const initialCategoryIds = item ? knownCategoryIds(item, items) : [];
  const [categoryIds, setCategoryIds] = useState<string[]>(initialCategoryIds);
  const startCategoryIds = useRef(initialCategoryIds);
  const saved = useRef(false);
  // The values last saved: an item that changes on the other phone while this is open does not reset typing.
  const start = useRef(initial);
  const savedPhoto = useSavedPhoto(itemId, item?.photoVersion ?? 0);

  // Taking the article off the list clears "Urgent" and the date (and undo puts them back): follow that unless they were changed here,
  // or saving would write the old values back.
  const liveUrgent = item?.urgent;
  const liveDue = item?.dueDate;
  useEffect(() => {
    if (liveUrgent === undefined || liveDue === undefined) return;
    const was = start.current;
    if (liveUrgent === was.urgent && liveDue === was.dueDate) return;
    setFields((f) => ({ ...f, urgent: f.urgent === was.urgent ? liveUrgent : f.urgent, dueDate: f.dueDate === was.dueDate ? liveDue : f.dueDate }));
    start.current = { ...was, urgent: liveUrgent, dueDate: liveDue };
  }, [liveUrgent, liveDue]);

  const dirty =
    photo !== undefined || Object.keys(itemChanges(start.current, fields)).length > 0 || [...categoryIds].sort().join() !== [...startCategoryIds.current].sort().join();
  const shopTyped = newShop !== null && newShop.name.trim() !== '';
  // An existing article saves itself: only a shop typed but not added would be lost.
  const guard = shopTyped ? 'Quitter sans ajouter le magasin ?' : dirty && !itemId ? 'Quitter sans enregistrer ?' : null;

  useEffect(() => {
    if (!guard) {
      setLeaveGuard(null);
      return;
    }
    setLeaveGuard(() => confirmAction(guard, { confirm: 'Quitter', cancel: 'Continuer la saisie' }));
    return () => setLeaveGuard(null);
  }, [guard]);

  useAutoSave(() => {
    if (!itemId || saved.current) return;
    const changes = itemChanges(start.current, fields);
    updateItem(itemId, changes, { categoryIds: { before: startCategoryIds.current, after: categoryIds } });
    start.current = { ...start.current, ...changes };
    startCategoryIds.current = categoryIds;
  }, [fields, categoryIds]);

  // Just deleted here: the live list drops it before the screen is left.
  if (itemId && !item) return saved.current ? null : <NotFound />;
  // An older link to a category opens the category's own form.
  if (item && isCategory(item)) return <CategoryForm itemId={item.id} />;

  const set = <K extends keyof ItemFields>(key: K, value: ItemFields[K]) => setFields((f) => ({ ...f, [key]: value }));
  const shownThumb = photo?.kind === 'set' ? photo.thumb : (item?.thumb ?? null);

  // Named on the closed « Plus de détails », so nothing already noted is out of sight unannounced.
  const filled = [
    shownThumb ? 'photo' : '',
    fields.brand.trim() ? 'marque' : '',
    fields.note.trim() ? 'note' : '',
    categoryIds.length > 0 ? 'catégories' : '',
    item?.refs.length ? 'références' : '',
  ].filter(Boolean);

  async function choosePhoto(source: 'camera' | 'gallery') {
    setError(null);
    try {
      const blob = await pickPhoto(source);
      if (!blob) return;
      setPreparing(true);
      const compressed = await compressPhoto(blob);
      const change: PhotoChange = { kind: 'set', ...compressed };
      if (itemId) updateItem(itemId, {}, { photo: change });
      else setPhoto(change);
      setReplacing(false);
    } catch (e) {
      setError(
        e instanceof Error && e.message === 'trop-lourde'
          ? 'Cette photo est trop lourde. Prends-en une autre.'
          : "La photo n’a pas pu être récupérée. Réessaie.",
      );
    } finally {
      setPreparing(false);
    }
  }

  async function removePhoto() {
    if (!itemId) setPhoto(undefined);
    else if (await confirmDelete('Supprimer la photo ?')) updateItem(itemId, {}, { photo: { kind: 'remove' } });
  }

  function create() {
    if (fields.name.trim() === '') {
      setNameError("Donne un nom à l’article.");
      return;
    }
    saved.current = true;
    setLeaveGuard(null);
    createItem(fields, { photo, categoryIds });
    goBack('/articles');
  }

  /** Writes at once, apart from the form: the list is not one of the fields being edited. */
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

  async function remove() {
    if (!itemId) return;
    if (!(await confirmDelete("Supprimer l’article et sa photo ?"))) return;
    saved.current = true;
    setLeaveGuard(null);
    deleteItem(itemId);
    showToast('Article supprimé');
    goBack('/articles');
  }

  return (
    <Layout title={itemId ? "Modifier l’article" : 'Nouvel article'} back={item?.onList ? '/' : '/articles'} entry>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!itemId) create();
        }}
      >
        <FormError error={error} />
        {item ? (
          <div className="list-status">
            <span className={`chip ${item.onList ? 'chip-ok' : 'chip-neutral'}`}>{item.onList ? 'Dans la liste' : 'Pas dans la liste'}</span>
            <button type="button" className="button button-small" onClick={toggleList}>
              {item.onList ? 'Retirer de la liste' : 'Ajouter à la liste'}
            </button>
          </div>
        ) : null}
        {item?.onList && item.refs.length > 0 ? (
          <Field label="Produit demandé" hint="Pour cette fois seulement">
            <select value={wantedRef(item)?.id ?? ''} onChange={(e) => setWantedRef(item.id, e.target.value || null)}>
              <option value="">N’importe lequel</option>
              {refsForChoice(item.refs).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field label="Nom" error={itemId && fields.name.trim() === '' ? 'Donne un nom à l’article. En attendant, l’ancien est gardé.' : nameError}>
          <input
            value={fields.name}
            onChange={(e) => {
              set('name', e.target.value);
              setNameError(null);
            }}
            autoComplete="off"
            maxLength={80}
            enterKeyHint="next"
          />
        </Field>

        <ShopFields fields={fields} set={set} newShop={newShop} setNewShop={setNewShop} />
        <AisleFields fields={fields} set={set} />
        <Field label="Quantité">
          <input placeholder="Par ex. 2 × 500 g" value={fields.quantity} onChange={(e) => set('quantity', e.target.value)} autoComplete="off" />
        </Field>
        <PriorityFields fields={fields} set={set} />
        <ForWhomField fields={fields} set={set} />

        <details
          className="more-details"
          open={detailsOpen}
          onToggle={(e) => {
            setDetailsOpen(e.currentTarget.open);
            if (itemId) openDetailsOf = e.currentTarget.open ? itemId : null;
          }}
        >
          <summary>
            <span>
              Plus de détails
              <span className="item-sub">{filled.length > 0 ? `Rempli : ${filled.join(', ')}` : 'Photo, marque, note, catégories, références'}</span>
            </span>
            <Icon name="chevron" />
          </summary>
          <div className="form">
            <div className="field">
              <span className="field-label">Photo</span>
              {photo === undefined && savedPhoto.status === 'ready' ? <img className="photo-large" src={savedPhoto.src} alt={`Photo de ${fields.name || item?.name}`} /> : null}
              {photo === undefined && savedPhoto.status === 'loading' ? <p className="photo-state">Chargement de la photo…</p> : null}
              {photo === undefined && savedPhoto.status === 'unavailable' ? (
                <>
                  {item?.thumb ? <img className="photo-large" src={item.thumb} alt={`Photo de ${fields.name || item.name}`} /> : null}
                  <p className="photo-state">Photo disponible une fois en ligne</p>
                </>
              ) : null}
              {shownThumb && (photo !== undefined || savedPhoto.status === 'none') ? (
                <div className="item-line">
                  <ItemThumb item={{ thumb: shownThumb }} />
                  <span className="muted">{photo?.kind === 'set' ? 'Nouvelle photo prête' : 'Photo enregistrée'}</span>
                </div>
              ) : null}
              {preparing ? <p className="muted loading">Préparation de la photo…</p> : null}
              <div className="actions">
                {!shownThumb || replacing ? (
                  <>
                    <button type="button" className="button" disabled={preparing} onClick={() => void choosePhoto('camera')}>
                      Prendre une photo
                    </button>
                    <button type="button" className="button" disabled={preparing} onClick={() => void choosePhoto('gallery')}>
                      Choisir une photo
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" className="button" onClick={() => setReplacing(true)}>
                      Remplacer
                    </button>
                    <button type="button" className="button button-danger" onClick={() => void removePhoto()}>
                      Retirer
                    </button>
                  </>
                )}
              </div>
            </div>

            <Field label="Marque">
              <input value={fields.brand} onChange={(e) => set('brand', e.target.value)} autoComplete="off" />
            </Field>
            <Field label="Note" hint="Ce qui compte à l’achat, par ex. « pas trop coulant »">
              <textarea value={fields.note} onChange={(e) => set('note', e.target.value)} rows={3} />
            </Field>

            <div className="field">
              <span className="field-label">Catégories</span>
              {categories.length > 0 ? (
                <MultiSelect
                  label="Catégories"
                  empty="Aucune catégorie"
                  options={categories.map((c) => ({ value: c.id, label: c.name }))}
                  value={categoryIds}
                  onChange={(v) => setCategoryIds(v.length > MAX_CATEGORY_IDS ? categoryIds : v)}
                />
              ) : (
                <span className="field-hint">Crée une catégorie dans Articles &gt; Catégories.</span>
              )}
            </div>

            {item ? (
              <ProductRefSection item={item} />
            ) : (
              <span className="field-hint">Enregistre l’article pour noter ses références.</span>
            )}
          </div>
        </details>

        {itemId ? null : <SaveButton disabled={preparing} />}

        {itemId ? (
          <div className="danger-zone">
            <button type="button" className="button button-danger button-block" onClick={() => void remove()}>
              Supprimer l’article
            </button>
          </div>
        ) : null}
      </form>
    </Layout>
  );
}

/** The full-size photo of a saved article, read on demand (cache first). */
function useSavedPhoto(itemId: string | null, version: number): SavedPhoto {
  const [photo, setPhoto] = useState<SavedPhoto>({ status: itemId && version > 0 ? 'loading' : 'none' });
  useEffect(() => {
    if (!itemId || version === 0) {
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
  return photo;
}

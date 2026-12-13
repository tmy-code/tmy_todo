import { useEffect, useRef, useState } from 'react';
import { todayKey } from '../../shared/priority.ts';
import type { ItemFields, ShopKind } from '../../shared/types.ts';
import { ChoiceChips, confirmDelete, Field, FormError, ItemThumb, Layout, NotFound } from '../components.tsx';
import { createShop, deleteItem, saveItem, useData, type PhotoChange } from '../data.ts';
import { confirmAction, showToast } from '../feedback.ts';
import { setLeaveGuard, pickPhoto } from '../native.ts';
import { Icon } from '../icons.tsx';
import { compressPhoto } from '../photo.ts';
import { goBack, navigate } from '../router.ts';

const EMPTY: ItemFields = { name: '', brand: '', quantity: '', note: '', aisleId: null, shopIds: [], urgent: false, dueDate: null };

/** Creates an article (`itemId` null) or edits one. */
export function ItemForm({ itemId }: { itemId: string | null }) {
  const { items, shops, aisles } = useData();
  const item = itemId ? items.find((i) => i.id === itemId) : undefined;
  const initial: ItemFields = item
    ? { name: item.name, brand: item.brand, quantity: item.quantity, note: item.note, aisleId: item.aisleId, shopIds: item.shopIds, urgent: item.urgent, dueDate: item.dueDate }
    : EMPTY;
  const [fields, setFields] = useState<ItemFields>(initial);
  const [photo, setPhoto] = useState<PhotoChange | undefined>(undefined);
  const [replacing, setReplacing] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [newShop, setNewShop] = useState<{ name: string; kind: ShopKind } | null>(null);
  const saved = useRef(false);
  // The values the form started from: an item that changes on the other phone while this is open does not reset typing.
  const start = useRef(initial);

  const dirty =
    !saved.current &&
    (photo !== undefined ||
      fields.name !== start.current.name ||
      fields.brand !== start.current.brand ||
      fields.quantity !== start.current.quantity ||
      fields.note !== start.current.note ||
      fields.aisleId !== start.current.aisleId ||
      fields.shopIds.join() !== start.current.shopIds.join() ||
      fields.urgent !== start.current.urgent ||
      fields.dueDate !== start.current.dueDate ||
      (newShop !== null && newShop.name.trim() !== ''));

  useEffect(() => {
    if (!dirty) {
      setLeaveGuard(null);
      return;
    }
    setLeaveGuard(() => confirmAction('Quitter sans enregistrer ?', { confirm: 'Quitter', cancel: 'Continuer la saisie' }));
    return () => setLeaveGuard(null);
  }, [dirty]);

  if (itemId && !item) return <NotFound />;

  const set = <K extends keyof ItemFields>(key: K, value: ItemFields[K]) => setFields((f) => ({ ...f, [key]: value }));
  const shownThumb = photo?.kind === 'set' ? photo.thumb : photo?.kind === 'remove' ? null : (item?.thumb ?? null);

  async function choosePhoto(source: 'camera' | 'gallery') {
    setError(null);
    try {
      const blob = await pickPhoto(source);
      if (!blob) return;
      setPreparing(true);
      const compressed = await compressPhoto(blob);
      setPhoto({ kind: 'set', ...compressed });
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

  function addShop() {
    if (!newShop || newShop.name.trim() === '') return;
    const id = createShop(newShop.name, newShop.kind);
    set('shopIds', [...fields.shopIds, id]);
    setNewShop(null);
  }

  function save() {
    if (fields.name.trim() === '') {
      setNameError("Donne un nom à l’article.");
      return;
    }
    saved.current = true;
    setLeaveGuard(null);
    const id = saveItem(itemId, fields, photo);
    if (itemId) goBack(`/article/${id}`);
    else navigate(`/article/${id}`, { replace: true });
  }

  async function remove() {
    if (!itemId) return;
    if (!(await confirmDelete("Supprimer l’article et sa photo ?"))) return;
    saved.current = true;
    setLeaveGuard(null);
    deleteItem(itemId);
    showToast('Article supprimé');
    navigate('/articles', { replace: true });
  }

  const today = new Date();
  const quickDays = [
    { value: todayKey(today), label: 'Aujourd’hui' },
    { value: todayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)), label: 'Demain' },
  ];
  const shopOptions = shops.filter((s) => !s.archived || fields.shopIds.includes(s.id)).map((s) => ({ value: s.id, label: s.name }));

  return (
    <Layout title={itemId ? "Modifier l’article" : 'Nouvel article'} back={itemId ? `/article/${itemId}` : '/articles'} entry>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <FormError error={error} />
        <Field label="Nom" error={nameError}>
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

        <div className="field">
          <span className="field-label">Photo</span>
          {shownThumb ? (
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
                <button
                  type="button"
                  className="button button-danger"
                  onClick={() => {
                    setPhoto(item && item.photoVersion > 0 ? { kind: 'remove' } : undefined);
                  }}
                >
                  Retirer
                </button>
              </>
            )}
          </div>
        </div>

        <Field label="Marque">
          <input value={fields.brand} onChange={(e) => set('brand', e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Quantité" hint="Par exemple « 2 × 500 g »">
          <input value={fields.quantity} onChange={(e) => set('quantity', e.target.value)} autoComplete="off" />
        </Field>

        <div className="field">
          <span className="field-label">Priorité</span>
          <div className="choice-chips">
            <button type="button" className="choice-chip" aria-pressed={fields.urgent} onClick={() => set('urgent', !fields.urgent)}>
              {fields.urgent ? <Icon name="check" /> : null}
              Urgent
            </button>
          </div>
          <span className="field-hint">Les articles urgents passent en tête de leur rayon.</span>
        </div>

        <div className="field">
          <span className="field-label">À acheter avant le</span>
          <ChoiceChips label="Échéance rapide" options={quickDays} value={quickDays.filter((d) => d.value === fields.dueDate).map((d) => d.value)} onChange={(v) => set('dueDate', v[0] ?? null)} />
        </div>
        <Field label="Autre date" hint="Facultatif. Effacée une fois l’article acheté.">
          <input type="date" value={fields.dueDate ?? ''} onChange={(e) => set('dueDate', e.target.value || null)} />
        </Field>
        {fields.dueDate ? (
          <div className="actions">
            <button type="button" className="button button-small" onClick={() => set('dueDate', null)}>
              Effacer la date
            </button>
          </div>
        ) : null}

        <div className="field">
          <span className="field-label">Rayon</span>
          <ChoiceChips label="Rayon" options={aisles.map((a) => ({ value: a.id, label: a.name }))} value={fields.aisleId ? [fields.aisleId] : []} onChange={(v) => set('aisleId', v[0] ?? null)} />
        </div>

        <div className="field">
          <span className="field-label">Magasins</span>
          <ChoiceChips label="Magasins" multiple options={shopOptions} value={fields.shopIds} onChange={(v) => set('shopIds', v)} />
          <span className="field-hint">Sans magasin choisi, l’article apparaît dans tous les magasins.</span>
          {newShop ? (
            <div className="form">
              <Field label="Nom du magasin">
                <input
                  value={newShop.name}
                  onChange={(e) => setNewShop({ ...newShop, name: e.target.value })}
                  onKeyDown={(e) => {
                    // Enter adds the shop; it must not save the whole article.
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addShop();
                    }
                  }}
                  enterKeyHint="done"
                  autoComplete="off"
                />
              </Field>
              <div className="segmented" role="group" aria-label="Type de magasin">
                {(['store', 'online'] as const).map((kind) => (
                  <button key={kind} type="button" className={newShop.kind === kind ? 'on' : ''} aria-pressed={newShop.kind === kind} onClick={() => setNewShop({ ...newShop, kind })}>
                    {kind === 'store' ? 'Physique' : 'En ligne'}
                  </button>
                ))}
              </div>
              <div className="actions">
                <button type="button" className="button" onClick={() => setNewShop(null)}>
                  Annuler
                </button>
                <button type="button" className="button button-primary" disabled={newShop.name.trim() === ''} onClick={addShop}>
                  Ajouter ce magasin
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="button" onClick={() => setNewShop({ name: '', kind: 'store' })}>
              Nouveau magasin
            </button>
          )}
        </div>

        <Field label="Note" hint="Ce qui compte à l’achat, par ex. « pas trop coulant »">
          <textarea value={fields.note} onChange={(e) => set('note', e.target.value)} rows={3} />
        </Field>

        <div className="sticky-actions">
          <button type="submit" className="button button-primary button-block" disabled={preparing}>
            Enregistrer
          </button>
        </div>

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

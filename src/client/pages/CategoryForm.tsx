import { useEffect, useRef, useState } from 'react';
import { categoryMembers } from '../../shared/categories.ts';
import { itemChanges } from '../../shared/list-actions.ts';
import { suggest } from '../../shared/search.ts';
import { collator } from '../../shared/text.ts';
import type { ItemFields } from '../../shared/types.ts';
import { useAutoSave } from '../auto-save.ts';
import { confirmDelete, Field, Layout, NotFound, SaveButton } from '../components.tsx';
import { addToList, createItem, deleteCategory, removeFromList, restoreItem, setCategoryMembers, undoAddToList, updateItem, useData } from '../data.ts';
import { confirmAction, showToast } from '../feedback.ts';
import { formatCount } from '../format.ts';
import { Icon } from '../icons.tsx';
import { setLeaveGuard } from '../native.ts';
import { goBack } from '../router.ts';
import { AisleFields, ForWhomField, PriorityFields, ShopFields, type NewShop } from './ItemFormParts.tsx';

const EMPTY: ItemFields = { name: '', brand: '', quantity: '', note: '', aisleByShop: {}, shopIds: [], urgent: false, dueDate: null, forWhom: null };

/** Creates (`itemId` null) or edits a category, which saves itself: a name, the articles it groups, and the usual list fields. */
export function CategoryForm({ itemId }: { itemId: string | null }) {
  const { items } = useData();
  const item = itemId ? items.find((i) => i.id === itemId && i.kind === 'category') : undefined;
  const initial: ItemFields = item
    ? { name: item.name, brand: item.brand, quantity: item.quantity, note: item.note, aisleByShop: item.aisleByShop, shopIds: item.shopIds, urgent: item.urgent, dueDate: item.dueDate, forWhom: item.forWhom }
    : EMPTY;
  const [fields, setFields] = useState<ItemFields>(initial);
  const [initialMembers] = useState<string[]>(() => (item ? categoryMembers(items, item.id).map((a) => a.id) : []));
  const [members, setMembers] = useState<string[]>(initialMembers);
  const [query, setQuery] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [newShop, setNewShop] = useState<NewShop>(null);
  const saved = useRef(false);
  // The values last saved.
  const start = useRef(initial);
  const savedMembers = useRef(initialMembers);

  // Taking the category off the list clears "Urgent" and the date (and undo puts them back): follow that unless changed here.
  const liveUrgent = item?.urgent;
  const liveDue = item?.dueDate;
  useEffect(() => {
    if (liveUrgent === undefined || liveDue === undefined) return;
    const was = start.current;
    if (liveUrgent === was.urgent && liveDue === was.dueDate) return;
    setFields((f) => ({ ...f, urgent: f.urgent === was.urgent ? liveUrgent : f.urgent, dueDate: f.dueDate === was.dueDate ? liveDue : f.dueDate }));
    start.current = { ...was, urgent: liveUrgent, dueDate: liveDue };
  }, [liveUrgent, liveDue]);

  const dirty = Object.keys(itemChanges(start.current, fields)).length > 0 || members.length > 0;
  const shopTyped = newShop !== null && newShop.name.trim() !== '';
  // An existing category saves itself: only a shop typed but not added would be lost.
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
    if (!item || saved.current) return;
    const changes = itemChanges(start.current, fields);
    updateItem(item.id, changes);
    setCategoryMembers(item.id, savedMembers.current, members);
    start.current = { ...start.current, ...changes };
    savedMembers.current = members;
  }, [fields, members]);

  if (itemId && !item) return saved.current ? null : <NotFound />;

  const set = <K extends keyof ItemFields>(key: K, value: ItemFields[K]) => setFields((f) => ({ ...f, [key]: value }));
  const articles = items.filter((i) => i.kind !== 'category');
  // The articles already in the category first, then the others; a search narrows both.
  const ordered = [
    ...articles.filter((a) => initialMembers.includes(a.id)).sort((a, b) => collator.compare(a.name, b.name)),
    ...articles.filter((a) => !initialMembers.includes(a.id)),
  ];
  const shown = query.trim() === '' ? ordered : suggest(articles, query, articles.length);
  const back = item?.onList ? '/' : '/articles';

  function toggleMember(id: string) {
    setMembers((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
  }

  function create() {
    if (fields.name.trim() === '') {
      setNameError('Donne un nom à la catégorie.');
      return;
    }
    saved.current = true;
    setLeaveGuard(null);
    setCategoryMembers(createItem(fields, { kind: 'category' }), [], members);
    goBack(back);
  }

  /** Writes at once, apart from the form: the list is not one of the fields being edited. */
  function toggleList() {
    if (!item) return;
    if (item.onList) {
      const before = item;
      removeFromList(item.id);
      showToast(`${item.name} retirée de la liste`, { label: 'Annuler', run: () => restoreItem(before) });
    } else {
      const id = item.id;
      addToList(id);
      showToast(`${item.name} ajoutée`, { label: 'Annuler', run: () => undoAddToList(id) });
    }
  }

  async function remove() {
    if (!itemId) return;
    if (!(await confirmDelete('Supprimer la catégorie ? Ses articles restent.'))) return;
    saved.current = true;
    setLeaveGuard(null);
    deleteCategory(itemId);
    showToast('Catégorie supprimée');
    goBack('/articles');
  }

  return (
    <Layout title={itemId ? 'Modifier la catégorie' : 'Nouvelle catégorie'} back={back} entry>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!itemId) create();
        }}
      >
        {item ? (
          <div className="list-status">
            <span className={`chip ${item.onList ? 'chip-ok' : 'chip-neutral'}`}>{item.onList ? 'Dans la liste' : 'Pas dans la liste'}</span>
            <button type="button" className="button button-small" onClick={toggleList}>
              {item.onList ? 'Retirer de la liste' : 'Ajouter à la liste'}
            </button>
          </div>
        ) : null}
        <Field label="Nom" error={itemId && fields.name.trim() === '' ? 'Donne un nom à la catégorie. En attendant, l’ancien est gardé.' : nameError}>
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
        <Field label="Quantité" hint="Par exemple « 2 »">
          <input value={fields.quantity} onChange={(e) => set('quantity', e.target.value)} autoComplete="off" />
        </Field>
        <PriorityFields fields={fields} set={set} />
        <ForWhomField fields={fields} set={set} />

        <div className="field">
          <span className="field-label">Articles de la catégorie</span>
          {articles.length === 0 ? (
            <p className="muted">Aucun article pour le moment. Ajoute d’abord des articles.</p>
          ) : (
            <>
              <input className="search" type="search" aria-label="Chercher un article" placeholder="Chercher un article" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" enterKeyHint="search" onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
              <span className="field-hint">{formatCount(members.length, 'article choisi', 'articles choisis')}</span>
              {shown.length === 0 ? (
                <p className="empty">Aucun article ne correspond à « {query.trim()} ».</p>
              ) : (
                <div className="choice-chips" role="group" aria-label="Articles de la catégorie">
                  {shown.map((a) => {
                    const on = members.includes(a.id);
                    return (
                      <button key={a.id} type="button" className="choice-chip" aria-pressed={on} onClick={() => toggleMember(a.id)}>
                        {on ? <Icon name="check" /> : null}
                        {a.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        <Field label="Note" hint="Par ex. « pas deux semaines de suite la même chose »">
          <textarea value={fields.note} onChange={(e) => set('note', e.target.value)} rows={3} />
        </Field>

        {itemId ? null : <SaveButton />}

        {itemId ? (
          <div className="danger-zone">
            <button type="button" className="button button-danger button-block" onClick={() => void remove()}>
              Supprimer la catégorie
            </button>
          </div>
        ) : null}
      </form>
    </Layout>
  );
}

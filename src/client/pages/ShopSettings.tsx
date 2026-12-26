import { useEffect, useRef, useState } from 'react';
import { AISLE_NAME_MAX, AISLES_PER_SHOP_MAX, aisleNameTaken, reorderedAisles, renamedAisle, withAisle, withoutAisle } from '../../shared/shop-aisles.ts';
import type { ShopAisle, ShopKind } from '../../shared/types.ts';
import { CLOSE_DELAY_MS, useAutoSave } from '../auto-save.ts';
import { Field, Layout, NotFound } from '../components.tsx';
import { getDataState, newAisleId, updateShop, useData } from '../data.ts';
import { confirmAction, showToast } from '../feedback.ts';
import { Icon } from '../icons.tsx';
import { setLeaveGuard } from '../native.ts';
import { SortableList } from '../sortable-list.tsx';
import { KindToggle } from './Shops.tsx';

const DUPLICATE = 'Ce rayon existe déjà dans ce magasin.';

/** One shop: its name and type, its rayons (add, rename, delete, order of the shop's own walk; a physical shop only), and hiding it. */
export function ShopSettings({ shopId }: { shopId: string }) {
  const { shops } = useData();
  const shop = shops.find((s) => s.id === shopId);
  const [name, setName] = useState(shop?.name ?? '');
  const [kind, setKind] = useState<ShopKind>(shop?.kind ?? 'store');
  const [newAisle, setNewAisle] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  // The values last saved.
  const start = useRef({ name, kind });
  // The rayons as last written: a tap right after a rename comes before the live list shows it, and would undo it.
  const latestAisles = useRef(shop?.aisles ?? []);
  useEffect(() => {
    latestAisles.current = shop?.aisles ?? [];
  }, [shop?.aisles]);
  // Everything here saves itself; only a rayon typed but not added would be lost on leaving.
  const guarded = newAisle.trim() !== '';

  useEffect(() => {
    if (!guarded) {
      setLeaveGuard(null);
      return;
    }
    setLeaveGuard(() => confirmAction('Quitter sans ajouter le rayon ?', { confirm: 'Quitter', cancel: 'Continuer la saisie' }));
    return () => setLeaveGuard(null);
  }, [guarded]);

  const editTrimmed = editing ? editing.name.trim() : '';
  const editDuplicate = editing !== null && shop !== undefined && editTrimmed !== '' && aisleNameTaken(shop.aisles, editTrimmed, editing.id);

  function setAisles(next: ShopAisle[]) {
    latestAisles.current = next;
    updateShop(shopId, { aisles: next });
  }

  function save() {
    if (!shop) return;
    const was = start.current;
    const next = { name: name.trim() || was.name, kind };
    const patch = {
      ...(next.name !== was.name ? { name: next.name } : {}),
      ...(next.kind !== was.kind ? { kind } : {}),
    };
    if (Object.keys(patch).length > 0) updateShop(shop.id, patch);
    start.current = next;
    const aisle = latestAisles.current.find((a) => a.id === editing?.id);
    if (aisle && editTrimmed !== '' && !editDuplicate && editTrimmed !== aisle.name) setAisles(renamedAisle(latestAisles.current, aisle.id, editTrimmed));
  }
  // A rename is not in the list: it waits for the end of typing, or a half-typed name would reach the other phone.
  useAutoSave(save, [name, kind]);

  if (!shop) return <NotFound />;

  const aisles = shop.aisles;
  const full = aisles.length >= AISLES_PER_SHOP_MAX;
  const newTrimmed = newAisle.trim();
  const newDuplicate = newTrimmed !== '' && aisleNameTaken(aisles, newTrimmed);

  /** Ends a rename; a name already taken stays open with its error. */
  function endRename() {
    if (editDuplicate) return;
    save();
    setTimeout(() => setEditing((now) => (now === editing ? null : now)), CLOSE_DELAY_MS);
  }

  function toggleHidden() {
    if (!shop) return;
    const archived = !shop.archived;
    updateShop(shop.id, { archived });
    showToast(archived ? `${shop.name} masqué` : `${shop.name} affiché`, { label: 'Annuler', run: () => updateShop(shop.id, { archived: !archived }) });
  }

  function removeAisle(id: string, aisleName: string) {
    if (!shop) return;
    const index = latestAisles.current.findIndex((a) => a.id === id);
    const removed = latestAisles.current[index];
    if (!removed) return;
    setAisles(withoutAisle(latestAisles.current, id));
    // Undo puts back only this rayon, at its old place in the current list, so a change made meanwhile on the other phone stays.
    showToast(`Rayon « ${aisleName} » supprimé`, {
      label: 'Annuler',
      run: () => {
        const current = getDataState().shops.find((s) => s.id === shopId)?.aisles ?? [];
        if (current.some((a) => a.id === id)) return;
        updateShop(shopId, { aisles: [...current.slice(0, index), removed, ...current.slice(index)] });
      },
    });
  }

  return (
    <Layout title={shop.name} back="/magasins" entry>
      <form className="form" onSubmit={(e) => e.preventDefault()}>
        <Field label="Nom du magasin" error={name.trim() === '' ? 'Donne un nom au magasin. En attendant, l’ancien est gardé.' : null}>
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </Field>
        <KindToggle value={kind} onChange={setKind} />
      </form>

      {kind === 'store' ? (
        <>
          <h2 className="section-title">Rayons</h2>
          {aisles.length >= 2 ? <p className="muted">Fais glisser les rayons dans l’ordre où tu les croises dans ce magasin.</p> : null}
          {aisles.length === 0 ? (
            <p className="empty">Aucun rayon pour l’instant. Sans rayon, les articles de ce magasin forment une seule liste.</p>
          ) : (
            <SortableList
              items={aisles}
              label={(a) => a.name}
              render={(a) =>
                editing?.id === a.id ? (
                  <form
                    className="inline-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      endRename();
                    }}
                  >
                    <Field label="Nom du rayon" error={editDuplicate ? DUPLICATE : editTrimmed === '' ? 'Donne un nom au rayon. En attendant, l’ancien est gardé.' : null}>
                      <input
                        value={editing.name}
                        onChange={(e) => setEditing({ id: a.id, name: e.target.value })}
                        onBlur={endRename}
                        enterKeyHint="done"
                        autoFocus
                        autoComplete="off"
                        maxLength={AISLE_NAME_MAX}
                      />
                    </Field>
                  </form>
                ) : (
                  <>
                    <span className="item-text">{a.name}</span>
                    <button type="button" className="icon-button icon-button-small" aria-label={`Renommer ${a.name}`} onClick={() => setEditing({ id: a.id, name: a.name })}>
                      <Icon name="pencil" />
                    </button>
                    <button type="button" className="icon-button icon-button-small" aria-label={`Supprimer ${a.name}`} onClick={() => removeAisle(a.id, a.name)}>
                      <Icon name="trash" />
                    </button>
                  </>
                )
              }
              onReorder={(ids) => setAisles(reorderedAisles(latestAisles.current, ids))}
            />
          )}
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (newTrimmed === '' || newDuplicate || full) return;
              setAisles(withAisle(latestAisles.current, { id: newAisleId(), name: newTrimmed }));
              setNewAisle('');
            }}
          >
            <Field label="Nouveau rayon" error={newDuplicate ? DUPLICATE : null} hint={full ? `${AISLES_PER_SHOP_MAX} rayons au maximum dans un magasin.` : undefined}>
              <input value={newAisle} onChange={(e) => setNewAisle(e.target.value)} autoComplete="off" maxLength={AISLE_NAME_MAX} />
            </Field>
            <button type="submit" className="button" disabled={newTrimmed === '' || newDuplicate || full}>
              Ajouter
            </button>
          </form>
        </>
      ) : null}

      <div className="danger-zone">
        <button type="button" className="button button-block" onClick={toggleHidden}>
          {shop.archived ? 'Afficher ce magasin' : 'Masquer ce magasin'}
        </button>
      </div>
    </Layout>
  );
}

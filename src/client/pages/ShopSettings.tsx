import { useEffect, useState } from 'react';
import { AISLE_NAME_MAX, AISLES_PER_SHOP_MAX, aisleNameTaken, reorderedAisles, renamedAisle, withAisle, withoutAisle } from '../../shared/shop-aisles.ts';
import type { ShopKind } from '../../shared/types.ts';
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
  const changed = shop ? name.trim() !== shop.name || kind !== shop.kind : false;
  // Rayons save at once, but text typed in a rayon field is still lost on leaving: guard it too.
  const typing = newAisle.trim() !== '' || editing !== null;
  const guarded = changed || typing;

  useEffect(() => {
    if (!guarded) {
      setLeaveGuard(null);
      return;
    }
    setLeaveGuard(() => confirmAction('Quitter sans enregistrer ?', { confirm: 'Quitter', cancel: 'Continuer la saisie' }));
    return () => setLeaveGuard(null);
  }, [guarded]);

  if (!shop) return <NotFound />;

  const aisles = shop.aisles;
  const full = aisles.length >= AISLES_PER_SHOP_MAX;
  const newTrimmed = newAisle.trim();
  const newDuplicate = newTrimmed !== '' && aisleNameTaken(aisles, newTrimmed);
  const editTrimmed = editing ? editing.name.trim() : '';
  const editDuplicate = editing !== null && editTrimmed !== '' && aisleNameTaken(aisles, editTrimmed, editing.id);

  function toggleHidden() {
    if (!shop) return;
    const archived = !shop.archived;
    updateShop(shop.id, { archived });
    showToast(archived ? `${shop.name} masqué` : `${shop.name} affiché`, { label: 'Annuler', run: () => updateShop(shop.id, { archived: !archived }) });
  }

  function removeAisle(id: string, aisleName: string) {
    if (!shop) return;
    const index = shop.aisles.findIndex((a) => a.id === id);
    const removed = shop.aisles[index];
    const shopId = shop.id;
    if (!removed) return;
    updateShop(shopId, { aisles: withoutAisle(shop.aisles, id) });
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
      <form
        id="shop-form"
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() !== '') updateShop(shop.id, { name: name.trim(), kind });
        }}
      >
        <Field label="Nom du magasin">
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </Field>
        <KindToggle value={kind} onChange={setKind} />
      </form>

      {kind === 'store' ? (
        <>
          <h2 className="section-title">Rayons</h2>
          <p className="muted">
            Les rayons s’enregistrent tout de suite.{aisles.length >= 2 ? ' Fais glisser les rayons dans l’ordre où tu les croises dans ce magasin.' : ''}
          </p>
          {aisles.length === 0 ? (
            <p className="empty">Aucun rayon pour l’instant. Sans rayon, les articles de ce magasin forment une seule liste.</p>
          ) : (
            <SortableList
              items={aisles}
              label={(a) => a.name}
              render={(a) =>
                editing?.id === a.id ? (
                  <form
                    className="inline-form inline-form-stack"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (editTrimmed !== '' && !editDuplicate) updateShop(shop.id, { aisles: renamedAisle(aisles, a.id, editTrimmed) });
                      if (!editDuplicate) setEditing(null);
                    }}
                  >
                    <Field label="Nom du rayon" error={editDuplicate ? DUPLICATE : null}>
                      <input
                        value={editing.name}
                        onChange={(e) => setEditing({ id: a.id, name: e.target.value })}
                        autoFocus
                        autoComplete="off"
                        maxLength={AISLE_NAME_MAX}
                      />
                    </Field>
                    <button type="button" className="button button-small" onClick={() => setEditing(null)}>
                      Annuler
                    </button>
                    <button type="submit" className="button button-small button-primary" disabled={editTrimmed === '' || editDuplicate}>
                      Enregistrer
                    </button>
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
              onReorder={(ids) => updateShop(shop.id, { aisles: reorderedAisles(aisles, ids) })}
            />
          )}
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (newTrimmed === '' || newDuplicate || full) return;
              updateShop(shop.id, { aisles: withAisle(aisles, { id: newAisleId(), name: newTrimmed }) });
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

      <div className="sticky-actions">
        <button type="submit" form="shop-form" className="button button-primary button-block" disabled={!changed || name.trim() === ''}>
          Enregistrer
        </button>
      </div>
    </Layout>
  );
}

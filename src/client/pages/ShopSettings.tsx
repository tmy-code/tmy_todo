import { useEffect, useState } from 'react';
import { effectiveAisleOrder } from '../../shared/shop-view.ts';
import type { ShopKind } from '../../shared/types.ts';
import { Field, Layout, NotFound } from '../components.tsx';
import { updateShop, useData } from '../data.ts';
import { confirmAction, showToast } from '../feedback.ts';
import { setLeaveGuard } from '../native.ts';
import { SortableList } from '../sortable-list.tsx';
import { KindToggle } from './Shops.tsx';

/** One shop: its name and type, the order of its aisles (the order of the shop's own walk; a physical shop only), and hiding it. */
export function ShopSettings({ shopId }: { shopId: string }) {
  const { shops, aisles } = useData();
  const shop = shops.find((s) => s.id === shopId);
  const [name, setName] = useState(shop?.name ?? '');
  const [kind, setKind] = useState<ShopKind>(shop?.kind ?? 'store');
  const changed = shop ? name.trim() !== shop.name || kind !== shop.kind : false;

  useEffect(() => {
    if (!changed) {
      setLeaveGuard(null);
      return;
    }
    setLeaveGuard(() => confirmAction('Quitter sans enregistrer ?', { confirm: 'Quitter', cancel: 'Continuer la saisie' }));
    return () => setLeaveGuard(null);
  }, [changed]);

  if (!shop) return <NotFound />;

  const order = effectiveAisleOrder(shop, aisles)
    .map((id) => aisles.find((a) => a.id === id))
    .filter((a): a is NonNullable<typeof a> => Boolean(a));

  function toggleHidden() {
    if (!shop) return;
    const archived = !shop.archived;
    updateShop(shop.id, { archived });
    showToast(archived ? `${shop.name} masqué` : `${shop.name} affiché`, { label: 'Annuler', run: () => updateShop(shop.id, { archived: !archived }) });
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
          <h2 className="section-title">Ordre des rayons</h2>
          <p className="muted">Fais glisser les rayons dans l’ordre où tu les croises dans ce magasin.</p>
          <SortableList items={order} label={(a) => a.name} render={(a) => a.name} onReorder={(ids) => updateShop(shop.id, { aisleOrder: ids })} />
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

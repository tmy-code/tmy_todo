import { useState } from 'react';
import type { ShopKind } from '../../shared/types.ts';
import { Field, Layout } from '../components.tsx';
import { createShop, useData } from '../data.ts';
import { Icon } from '../icons.tsx';
import { navigate } from '../router.ts';

export function KindToggle({ value, onChange }: { value: ShopKind; onChange: (kind: ShopKind) => void }) {
  return (
    <div className="segmented" role="group" aria-label="Type de magasin">
      {(['store', 'online'] as const).map((kind) => (
        <button key={kind} type="button" className={value === kind ? 'on' : ''} aria-pressed={value === kind} onClick={() => onChange(kind)}>
          {kind === 'store' ? 'Physique' : 'En ligne'}
        </button>
      ))}
    </div>
  );
}

/** The shops, to add one or open one to set up its rayons. */
export function Shops() {
  const { shops } = useData();
  // With no visible shop, the main thing to do here is to add one.
  const [adding, setAdding] = useState(shops.every((s) => s.archived));
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ShopKind>('store');

  function add() {
    if (name.trim() === '') return;
    const id = createShop(name, kind);
    setAdding(false);
    setName('');
    navigate(`/magasins/${id}`);
  }

  return (
    <Layout
      title="Magasins"
      back="/reglages"
      titleAction={
        <button type="button" className="button button-small" onClick={() => setAdding(true)}>
          <Icon name="plus" /> Ajouter un magasin
        </button>
      }
    >
      {adding ? (
        <form
          className="form card"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <Field label="Nom du magasin">
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoFocus />
          </Field>
          <KindToggle value={kind} onChange={setKind} />
          <div className="actions">
            <button type="button" className="button" onClick={() => setAdding(false)}>
              Annuler
            </button>
            <button type="submit" className="button button-primary" disabled={name.trim() === ''}>
              Ajouter
            </button>
          </div>
        </form>
      ) : null}
      {shops.length === 0 ? (
        <p className="empty">Ajoute les magasins où tu fais tes courses.</p>
      ) : (
        <ul className="list">
          {shops.map((shop) => (
            <li key={shop.id}>
              <a href={`#/magasins/${shop.id}`}>
                <span className="item-name">{shop.name}</span>
                {shop.kind === 'online' ? <span className="chip chip-shop">En ligne</span> : null}
                {shop.archived ? <span className="chip chip-neutral">Masqué</span> : null}
              </a>
            </li>
          ))}
        </ul>
      )}
    </Layout>
  );
}

import { useState } from 'react';
import { EVERYONE, forWhomOptions } from '../../shared/for-whom.ts';
import { todayKey } from '../../shared/priority.ts';
import { aislePickerShops, setAisleFor } from '../../shared/shop-aisles.ts';
import type { ItemFields, ShopKind } from '../../shared/types.ts';
import { Field, MultiSelect } from '../components.tsx';
import { createShop, useData, writeContext } from '../data.ts';

/** The form state the shared field blocks read and write. */
export interface FieldsProps {
  fields: ItemFields;
  set: <K extends keyof ItemFields>(key: K, value: ItemFields[K]) => void;
}

export type NewShop = { name: string; kind: ShopKind } | null;

export function ForWhomField({ fields, set }: FieldsProps) {
  const { household } = useData();
  const choices = forWhomOptions(household, writeContext().uid);
  return (
    <Field label="Pour qui" hint="Gardé pour la prochaine fois.">
      <select
        // A person removed from the household since: the article is shown as for everyone.
        value={choices.some((o) => o.value === fields.forWhom) ? (fields.forWhom as string) : EVERYONE}
        onChange={(e) => set('forWhom', e.target.value === EVERYONE ? null : e.target.value)}
      >
        {choices.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** Urgent or not, then the due date: none, today, or a date chosen in its own field. */
export function PriorityFields({ fields, set }: FieldsProps) {
  // Keeps the date field open while it is empty or being typed.
  const [otherDate, setOtherDate] = useState(false);
  const today = todayKey();
  const other = otherDate || (fields.dueDate !== null && fields.dueDate !== today);
  return (
    <>
      <Field label="Priorité" hint="Les articles urgents passent en tête de leur rayon.">
        <select value={fields.urgent ? 'urgent' : ''} onChange={(e) => set('urgent', e.target.value === 'urgent')}>
          <option value="">Normale</option>
          <option value="urgent">Urgent</option>
        </select>
      </Field>

      <Field label="Pour quand" hint="Facultatif. Effacée une fois l’article acheté.">
        <select
          value={other ? 'other' : (fields.dueDate ?? '')}
          onChange={(e) => {
            const picked = e.target.value;
            setOtherDate(picked === 'other');
            if (picked !== 'other') set('dueDate', picked || null);
          }}
        >
          <option value="">Pas de date</option>
          <option value={today}>Aujourd’hui</option>
          <option value="other">Choisir date</option>
        </select>
      </Field>
      {other ? (
        <Field label="Date">
          <input
            type="date"
            value={fields.dueDate ?? ''}
            onChange={(e) => {
              setOtherDate(true);
              set('dueDate', e.target.value || null);
            }}
          />
        </Field>
      ) : null}
    </>
  );
}

/** The shop dropdown and the "Nouveau magasin" sub-form. The sub-form's state lives in the screen (it counts as unsaved input). */
export function ShopFields({ fields, set, newShop, setNewShop }: FieldsProps & { newShop: NewShop; setNewShop: (next: NewShop) => void }) {
  const { shops } = useData();
  const shopOptions = shops.filter((s) => !s.archived || fields.shopIds.includes(s.id)).map((s) => ({ value: s.id, label: s.name }));

  function addShop() {
    if (!newShop || newShop.name.trim() === '') return;
    const id = createShop(newShop.name, newShop.kind);
    set('shopIds', [...fields.shopIds, id]);
    setNewShop(null);
  }

  return (
    <div className="field">
      <span className="field-label">Magasins</span>
      <MultiSelect label="Magasins" empty="Tous les magasins" options={shopOptions} value={fields.shopIds} onChange={(v) => set('shopIds', v)}>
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
      </MultiSelect>
      <span className="field-hint">Sans magasin choisi, l’article apparaît dans tous les magasins.</span>
    </div>
  );
}

/** One "Rayon chez …" choice per chosen shop that has rayons, or the hint to add some. */
export function AisleFields({ fields, set }: FieldsProps) {
  const { shops } = useData();
  const pickerShops = aislePickerShops(shops, fields.shopIds);
  return (
    <>
      {pickerShops.map((shop) => (
        <Field key={shop.id} label={`Rayon chez ${shop.name}`}>
          <select value={fields.aisleByShop[shop.id] ?? ''} onChange={(e) => set('aisleByShop', setAisleFor(fields.aisleByShop, shop.id, e.target.value || null))}>
            <option value="">Aucun rayon</option>
            {shop.aisles.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
      ))}
      {pickerShops.length === 0 ? (
        <span className="field-hint">
          Pour ranger l’article par rayon, ajoute des rayons à un magasin dans <a href="#/magasins">Réglages &gt; Magasins</a>.
        </span>
      ) : null}
    </>
  );
}

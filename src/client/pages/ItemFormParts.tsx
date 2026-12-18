import { EVERYONE, forWhomOptions } from '../../shared/for-whom.ts';
import { todayKey } from '../../shared/priority.ts';
import { aislePickerShops, setAisleFor } from '../../shared/shop-aisles.ts';
import type { ItemFields, ShopKind } from '../../shared/types.ts';
import { ChoiceChips, Field } from '../components.tsx';
import { createShop, useData, writeContext } from '../data.ts';
import { Icon } from '../icons.tsx';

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
    <div className="field">
      <span className="field-label">Pour qui</span>
      <ChoiceChips
        label="Pour qui"
        options={choices}
        // A person removed from the household since: the article is shown as for everyone.
        value={[choices.some((o) => o.value === fields.forWhom) ? (fields.forWhom as string) : EVERYONE]}
        onChange={(v) => set('forWhom', v[0] && v[0] !== EVERYONE ? v[0] : null)}
      />
      <span className="field-hint">Gardé pour la prochaine fois.</span>
    </div>
  );
}

/** Urgent, the quick days, the date and "Effacer la date". */
export function PriorityFields({ fields, set }: FieldsProps) {
  const today = new Date();
  const quickDays = [
    { value: todayKey(today), label: 'Aujourd’hui' },
    { value: todayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)), label: 'Demain' },
  ];
  return (
    <>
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
    </>
  );
}

/** The shop chips and the "Nouveau magasin" sub-form. The sub-form's state lives in the screen (it counts as unsaved input). */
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
  );
}

/** One "Rayon chez …" choice per chosen shop that has rayons, or the hint to add some. */
export function AisleFields({ fields, set }: FieldsProps) {
  const { shops } = useData();
  const pickerShops = aislePickerShops(shops, fields.shopIds);
  return (
    <>
      {pickerShops.map((shop) => (
        <div className="field" key={shop.id}>
          <span className="field-label">Rayon chez {shop.name}</span>
          <ChoiceChips
            label={`Rayon chez ${shop.name}`}
            options={shop.aisles.map((a) => ({ value: a.id, label: a.name }))}
            value={fields.aisleByShop[shop.id] ? [fields.aisleByShop[shop.id]!] : []}
            onChange={(v) => set('aisleByShop', setAisleFor(fields.aisleByShop, shop.id, v[0] ?? null))}
          />
        </div>
      ))}
      {pickerShops.length === 0 ? (
        <span className="field-hint">
          Pour ranger l’article par rayon, ajoute des rayons à un magasin dans <a href="#/magasins">Réglages &gt; Magasins</a>.
        </span>
      ) : null}
    </>
  );
}

import { useEffect, useRef, useState } from 'react';
import { formatSince } from '../../shared/categories.ts';
import { MAX_REFS, REF_NAME_MAX } from '../../shared/limits.ts';
import { catalogueName } from '../../shared/product-catalogue.ts';
import { barcodeError, lastPurchase, normalizeBarcode, refShopIds, refsForChoice } from '../../shared/product-refs.ts';
import type { Item, ProductRef, RefOpinion } from '../../shared/types.ts';
import { useAutoSave } from '../auto-save.ts';
import { ChoiceChips, confirmDelete, Field, GuardedLink, Layout, NotFound, SaveButton } from '../components.tsx';
import { addProductRef, deleteProductRef, deletePurchase, recordPurchase, restoreProductRefs, updateProductRef, useData } from '../data.ts';
import { confirmAction, showToast } from '../feedback.ts';
import { formatDateTime } from '../format.ts';
import { Icon } from '../icons.tsx';
import { rememberProduct } from '../household.ts';
import { isAndroidApp, scanBarcode, setLeaveGuard } from '../native.ts';
import { lookupProductName } from '../product-lookup.ts';
import { goBack } from '../router.ts';

/** "A plu" / "N’a pas plu": a word and a colour, never the colour alone. */
export function OpinionChip({ opinion }: { opinion: RefOpinion }) {
  if (!opinion) return null;
  return opinion === 'liked' ? (
    <span className="chip chip-ok">
      <Icon name="check" /> A plu
    </span>
  ) : (
    <span className="chip chip-urgent">
      <Icon name="close" /> N’a pas plu
    </span>
  );
}

function shopNames(ids: string[], shops: { id: string; name: string }[]): string[] {
  return ids.map((id) => shops.find((s) => s.id === id)?.name).filter((n): n is string => Boolean(n));
}

/** The references of a saved article. Every change is written at once, apart from the article's own form. */
export function ProductRefSection({ item }: { item: Item }) {
  const { shops } = useData();
  const refs = refsForChoice(item.refs ?? []);
  const full = refs.length >= MAX_REFS;
  const now = Date.now();
  return (
    <section className="field">
      <div className="heading-row">
        <h2>Références</h2>
        {full ? (
          <button type="button" className="button button-small" disabled>
            <Icon name="plus" /> Nouvelle référence
          </button>
        ) : (
          <GuardedLink className="button button-small" to={`/article/${item.id}/reference/nouvelle`}>
            <Icon name="plus" /> Nouvelle référence
          </GuardedLink>
        )}
      </div>
      {full ? <span className="field-hint">10 références au plus</span> : null}
      {refs.length === 0 ? (
        <>
          <p className="muted">Aucune référence notée.</p>
          {item.brand.trim() !== '' ? (
            <button
              type="button"
              className="button"
              onClick={() => addProductRef(item.id, { name: item.brand.trim(), barcode: '', opinion: null }, false)}
            >
              Ajouter « {item.brand.trim()} » comme référence
            </button>
          ) : null}
        </>
      ) : (
        <ul className="list">
          {refs.map((ref) => {
            const last = lastPurchase(ref);
            const where = shopNames(refShopIds(ref), shops).join(', ');
            return (
              <li key={ref.id}>
                <div className="item-line">
                  <GuardedLink className="item-text" to={`/article/${item.id}/reference/${ref.id}`}>
                    <span className="item-name">{ref.name}</span>
                    <span className="item-sub">{[formatSince(last?.at ?? null, now), where].filter(Boolean).join(' · ')}</span>
                    {ref.opinion ? (
                      <span className="chip-row">
                        <OpinionChip opinion={ref.opinion} />
                      </span>
                    ) : null}
                  </GuardedLink>
                  <GuardedLink className="icon-button" to={`/article/${item.id}/reference/${ref.id}`} aria-label={`Modifier ${ref.name}`}>
                    <Icon name="chevron" />
                  </GuardedLink>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Creates (`refId` 'nouvelle') or edits one product reference of an article, which saves itself, with its purchases. */
export function ProductRefForm({ itemId, refId }: { itemId: string; refId: string }) {
  const { items, shops, household } = useData();
  const item = items.find((i) => i.id === itemId);
  const existing = item?.refs?.find((r) => r.id === refId);
  const creating = refId === 'nouvelle';
  const [name, setName] = useState(existing?.name ?? '');
  const [barcode, setBarcode] = useState(existing?.barcode ?? '');
  // The barcode once typed or scanned: saved half-typed, 8 digits of 13 would pass for a real code.
  const [doneBarcode, setDoneBarcode] = useState(barcode);
  const [opinion, setOpinion] = useState<RefOpinion>(existing?.opinion ?? null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  // The name as typed now, read after the lookup's await so it never overwrites what was typed meanwhile.
  const nameNow = useRef(name);
  nameNow.current = name;
  // The values last saved.
  const start = useRef({ name: existing?.name ?? '', barcode: existing?.barcode ?? '', opinion: existing?.opinion ?? null });
  const saved = useRef(false);

  const bError = barcodeError(barcode);
  const dirty = creating && !saved.current && (name !== start.current.name || barcode !== start.current.barcode || opinion !== start.current.opinion);

  useEffect(() => {
    if (!dirty) {
      setLeaveGuard(null);
      return;
    }
    setLeaveGuard(() => confirmAction('Quitter sans enregistrer ?', { confirm: 'Quitter', cancel: 'Continuer la saisie' }));
    return () => setLeaveGuard(null);
  }, [dirty]);

  useAutoSave(() => {
    if (!existing || saved.current) return;
    const was = start.current;
    // An empty name or a wrong barcode is not saved: the old one stays.
    const next = { name: name.trim() || was.name, barcode: bError ? was.barcode : normalizeBarcode(barcode), opinion };
    const product = next.name !== was.name || next.barcode !== was.barcode;
    if (!product && next.opinion === was.opinion) return;
    updateProductRef(itemId, refId, {
      ...(next.name !== was.name ? { name: next.name } : {}),
      ...(next.barcode !== was.barcode ? { barcode: next.barcode } : {}),
      ...(next.opinion !== was.opinion ? { opinion } : {}),
    });
    if (product && next.barcode !== '') rememberProduct(next.barcode, next.name, 'user');
    start.current = next;
  }, [name, doneBarcode, opinion]);

  if (!item) return saved.current ? null : <NotFound />;
  if (!creating && !existing) return saved.current ? null : <NotFound />;
  const back = `/article/${itemId}`;
  const full = creating && (item.refs ?? []).length >= MAX_REFS;

  function create() {
    if (!item) return;
    if (name.trim() === '') {
      setNameError('Donne un nom à la référence.');
      return;
    }
    if (bError || full) return;
    saved.current = true;
    setLeaveGuard(null);
    addProductRef(itemId, { name, barcode, opinion }, false);
    if (normalizeBarcode(barcode) !== '') rememberProduct(barcode, name, 'user');
    goBack(back);
  }

  async function remove() {
    if (!item || !existing) return;
    if (!(await confirmDelete('Supprimer la référence ?'))) return;
    saved.current = true;
    setLeaveGuard(null);
    const before: ProductRef[] = item.refs;
    const checkedBefore = item.checkedRefId;
    deleteProductRef(itemId, refId);
    showToast('Référence supprimée', { label: 'Annuler', run: () => restoreProductRefs(itemId, before, checkedBefore) });
    goBack(back);
  }

  async function scan() {
    try {
      const code = await scanBarcode();
      if (code === null) return;
      if (barcodeError(code)) {
        showToast('Ce code n’est pas un code-barres de produit.');
        return;
      }
      const clean = normalizeBarcode(code);
      setBarcode(clean);
      setDoneBarcode(clean);
      if (nameNow.current.trim() === '') {
        const known = catalogueName(household?.products, clean);
        if (known) {
          setName(known);
          setNameError(null);
        } else void fillName(clean);
      }
    } catch (e) {
      if (e instanceof Error && e.message === 'module-installing') {
        showToast('Le scanner s’installe. Réessaie dans un instant.');
        return;
      }
      showToast('Le scan n’a pas marché. Tape les chiffres sous le code.');
    }
  }

  async function fillName(code: string) {
    setLooking(true);
    const result = await lookupProductName(code);
    setLooking(false);
    if (result !== 'unknown' && result !== 'failed') rememberProduct(code, result.name, 'lookup');
    if (nameNow.current.trim() !== '') return;
    if (result === 'unknown') showToast('Produit inconnu, tape son nom.');
    else if (result !== 'failed') {
      setName(result.name);
      setNameError(null);
    }
  }

  function removePurchase(at: number) {
    if (!existing) return;
    // Only the purchases go back: the name or barcode may have been saved since.
    const { purchases } = existing;
    deletePurchase(itemId, refId, at);
    showToast('Achat supprimé', { label: 'Annuler', run: () => updateProductRef(itemId, refId, { purchases }) });
  }

  function notePurchase() {
    if (!existing) return;
    const { purchases } = existing;
    recordPurchase(itemId, refId, null);
    showToast('Achat noté', { label: 'Annuler', run: () => updateProductRef(itemId, refId, { purchases }) });
  }

  const purchases = existing ? [...existing.purchases].sort((a, b) => b.at - a.at) : [];

  return (
    <Layout title={creating ? 'Nouvelle référence' : 'Modifier la référence'} back={back} entry>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (creating) create();
        }}
      >
        <p className="muted">{item.name}</p>
        {full ? <p className="banner banner-error">10 références au plus. Supprime-en une d’abord.</p> : null}
        <Field label="Nom" error={existing && name.trim() === '' ? 'Donne un nom à la référence. En attendant, l’ancien est gardé.' : nameError} hint={looking ? <span role="status">Recherche du produit…</span> : 'Par ex. « Marque Exemple 500 g »'}>
          <input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setNameError(null);
            }}
            autoComplete="off"
            maxLength={REF_NAME_MAX}
            enterKeyHint="next"
          />
        </Field>
        <Field label="Code-barres" error={bError && existing ? `${bError} En attendant, l’ancien est gardé.` : bError} hint="Facultatif. Les chiffres sous le code.">
          <input value={barcode} onChange={(e) => setBarcode(e.target.value)} onBlur={() => setDoneBarcode(barcode)} inputMode="numeric" autoComplete="off" maxLength={20} />
        </Field>
        {isAndroidApp ? (
          <div className="actions">
            <button type="button" className="button" onClick={() => void scan()}>
              <Icon name="camera" /> Scanner le code-barres
            </button>
          </div>
        ) : null}
        <div className="field">
          <span className="field-label">Avis</span>
          <ChoiceChips
            label="Avis"
            options={[
              { value: 'liked', label: 'A plu' },
              { value: 'disliked', label: 'N’a pas plu' },
            ]}
            value={opinion ? [opinion] : []}
            onChange={(v) => setOpinion((v[0] as RefOpinion | undefined) ?? null)}
          />
        </div>

        {existing ? (
          <div className="field">
            <span className="field-label">Achats</span>
            {purchases.length === 0 ? (
              <p className="muted">Aucun achat noté. « Terminer les courses » en ajoute un quand tu choisis cette référence.</p>
            ) : (
              <ul className="list">
                {purchases.map((p) => (
                  <li key={p.at}>
                    <div className="item-line">
                      <span className="item-text">
                        <span className="item-name">{formatDateTime(p.at)}</span>
                        {p.shopId ? <span className="item-sub">{shops.find((s) => s.id === p.shopId)?.name ?? ''}</span> : null}
                      </span>
                      <button type="button" className="icon-button icon-button-small" aria-label={`Supprimer l’achat du ${formatDateTime(p.at)}`} onClick={() => removePurchase(p.at)}>
                        <Icon name="close" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="actions">
              <button type="button" className="button" onClick={notePurchase}>
                Noter un achat aujourd’hui
              </button>
            </div>
          </div>
        ) : null}

        {creating ? <SaveButton disabled={full || (barcode.trim() !== '' && bError !== null)} /> : null}

        {existing ? (
          <div className="danger-zone">
            <button type="button" className="button button-danger button-block" onClick={() => void remove()}>
              Supprimer la référence
            </button>
          </div>
        ) : null}
      </form>
    </Layout>
  );
}

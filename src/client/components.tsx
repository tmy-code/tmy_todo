import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { subLine } from '../shared/categories.ts';
import { forWhomLabel } from '../shared/for-whom.ts';
import { dueLabel, todayKey } from '../shared/priority.ts';
import { wantedRef } from '../shared/product-refs.ts';
import type { Item, ItemKind } from '../shared/types.ts';
import { dismissWriteError, useData, writeContext } from './data.ts';
import { confirmAction, dismissToast, useFeedback } from './feedback.ts';
import { formatCount } from './format.ts';
import { Icon, type IconName } from './icons.tsx';
import { leaveAllowed } from './native.ts';
import { navigate, useRoute } from './router.ts';

/** The save button of a form: it floats at the bottom of the screen, above the menu, so it is always in reach however long
 * the form. For something new only: what already exists saves itself (`useAutoSave`). */
export function SaveButton({ children = 'Enregistrer', disabled }: { children?: ReactNode; disabled?: boolean }) {
  return (
    <div className="save-fab">
      <button type="submit" className="button button-primary" disabled={disabled}>
        <Icon name="check" />
        {children}
      </button>
    </div>
  );
}

/** A link that first asks the open screen whether it may be left (unsaved input), then goes there. */
export function GuardedLink({ to, className, children, ...rest }: { to: string; className?: string; children: ReactNode } & { 'aria-label'?: string; 'aria-current'?: 'page' }) {
  function go(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    void leaveAllowed().then((ok) => {
      if (ok) navigate(to);
    });
  }
  return (
    <a className={className} href={`#${to}`} onClick={go} {...rest}>
      {children}
    </a>
  );
}

export function Layout({
  title,
  back,
  titleAction,
  entry,
  bottom,
  children,
}: {
  title: string;
  back?: string;
  /** Sits right next to the page's name, for acting on what it names. */
  titleAction?: ReactNode;
  /** A screen with typed input: on a phone the menu steps aside while a field is being typed in. */
  entry?: boolean;
  /** The quick-add panel: always at the bottom of the screen, just above the menu, however short the page. */
  bottom?: ReactNode;
  children: ReactNode;
}) {
  // "_todo" sits at the left of every top bar and leads home; the page's own name is its heading below. Home screens (no back
  // arrow) would only repeat it, so their heading is for screen readers only.
  return (
    <>
      <header className="topbar">
        <div className="topbar-side">
          {back !== undefined ? (
            <GuardedLink className="back" to={back} aria-label="Retour">
              ‹
            </GuardedLink>
          ) : null}
          <GuardedLink className="home-link" to="/">
            _todo
          </GuardedLink>
        </div>
        <TabBar entry={entry} />
        <div className="topbar-side topbar-end">
          <SyncBadge />
        </div>
      </header>
      <WriteErrorBanner />
      <main>
        <div className="page-body">
          {titleAction ? (
            <div className="page-title-row">
              <h1 className="page-title">{title}</h1>
              {titleAction}
            </div>
          ) : (
            <h1 className={back !== undefined ? 'page-title' : 'visually-hidden'}>{title}</h1>
          )}
          {children}
        </div>
        {bottom}
      </main>
      <FeedbackHosts />
    </>
  );
}

/** Toasts and confirm dialogs. Every screen renders this once, also those without Layout (sign-in, household setup),
 *  or confirmAction() waits for an answer to a dialog nobody can see. */
export function FeedbackHosts() {
  return (
    <>
      <ToastHost />
      <ConfirmHost />
    </>
  );
}

const SECTIONS: readonly { key: string; label: string; path: string; icon: IconName }[] = [
  { key: 'list', label: 'Courses', path: '/', icon: 'list' },
  { key: 'tasks', label: 'Tâches', path: '/taches', icon: 'task' },
  { key: 'items', label: 'Articles', path: '/articles', icon: 'cart' },
  { key: 'settings', label: 'Réglages', path: '/reglages', icon: 'settings' },
];

/** Which menu entry the screen at this route belongs to. */
function sectionOf([first]: string[]): string {
  if (first === 'articles' || first === 'article' || first === 'categorie') return 'items';
  if (first === 'choisir') return 'list';
  if (first === 'tache' || first === 'taches') return 'tasks';
  if (first === 'reglages' || first === 'magasins') return 'settings';
  return 'list';
}

/** The main sections, one tap away: a bar along the bottom on a phone, in the top bar on a wide screen. */
function TabBar({ entry }: { entry?: boolean }) {
  const current = sectionOf(useRoute());
  return (
    <nav className={`tabbar${entry ? ' tabbar-entry' : ''}`} aria-label="Menu principal">
      {SECTIONS.map(({ key, label, path, icon }) => (
        <GuardedLink key={key} to={path} className={key === current ? 'active' : undefined} aria-current={key === current ? 'page' : undefined}>
          <Icon name={icon} />
          <span>{label}</span>
        </GuardedLink>
      ))}
    </nav>
  );
}

function SyncBadge() {
  const { sync } = useData();
  const waiting = sync.pending;
  let label: string;
  if (sync.tone === 'offline') label = waiting > 0 ? `Hors ligne · ${waiting} en attente` : 'Hors ligne';
  else if (sync.tone === 'syncing') label = 'Synchronisation…';
  else label = 'Synchronisé';
  // Always spelled out: a lone tick did not say what it meant. Colour only when something is wrong (offline).
  return (
    <span className={`sync sync-${sync.tone}`} role="status">
      {sync.tone === 'offline' ? null : <Icon name={sync.tone === 'syncing' ? 'sync' : 'check'} />}
      {label}
    </span>
  );
}

/** A write that Firestore refused (rules, quota, deleted document): said once, calmly, with what to do. */
function WriteErrorBanner() {
  const { writeError } = useData();
  if (!writeError) return null;
  return (
    <div className="banner banner-error" role="alert">
      <p>{writeError}</p>
      <button type="button" className="button button-small" onClick={dismissWriteError}>
        Fermer
      </button>
    </div>
  );
}

function ToastHost() {
  const { toast } = useFeedback();
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {toast ? (
        <div className={`toast${toast.undo && toast.action ? ' toast-two' : ''}`} key={toast.id}>
          <span>{toast.text}</span>
          {[toast.undo, toast.action].map((button) =>
            button ? (
              <button
                key={button.label}
                type="button"
                onClick={() => {
                  dismissToast();
                  void button.run();
                }}
              >
                {button.label}
              </button>
            ) : null,
          )}
          <button type="button" className="toast-close" onClick={dismissToast} aria-label="Fermer le message">
            ×
          </button>
        </div>
      ) : null}
    </div>
  );
}

function ConfirmHost() {
  const { confirm } = useFeedback();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (confirm && !el.open) el.showModal();
    if (!confirm && el.open) el.close();
  }, [confirm]);
  return (
    <dialog
      ref={dialog}
      className="confirm"
      onCancel={(e) => {
        e.preventDefault();
        confirm?.resolve(false);
      }}
    >
      {confirm ? (
        <>
          <p>{confirm.message}</p>
          <div className="actions">
            {/* Cancel first and focused: the safe choice is the default one. */}
            <button type="button" className="button" autoFocus onClick={() => confirm.resolve(false)}>
              {confirm.cancelLabel}
            </button>
            <button type="button" className={confirm.danger ? 'button button-danger-solid' : 'button button-primary'} onClick={() => confirm.resolve(true)}>
              {confirm.confirmLabel}
            </button>
          </div>
        </>
      ) : null}
    </dialog>
  );
}

/** Asks before deleting something, in the app's own dialog. */
export function confirmDelete(message: string): Promise<boolean> {
  return confirmAction(message, { confirm: 'Supprimer', cancel: 'Annuler' });
}

/** A form's error, brought into view when it appears so it isn't missed below the fold. */
export function FormError({ error }: { error: string | null }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) ref.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [error]);
  if (!error) return null;
  return (
    <p ref={ref} className="banner banner-error" role="alert">
      {error}
    </p>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode }) {
  return (
    <label className={`field ${error ? 'field-invalid' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

/** A date picked from a dropdown: none, a quick day, or a date chosen in its own field (`dateLabel`). */
export function DateSelect({ label, dateLabel = 'Date', hint, quickDays, value, onChange }: {
  label: string;
  dateLabel?: string;
  hint?: ReactNode;
  quickDays: { value: string; label: string }[];
  value: string | null;
  onChange: (date: string | null) => void;
}) {
  // Keeps the date field open while it is empty or being typed.
  const [otherDate, setOtherDate] = useState(false);
  const other = otherDate || (value !== null && !quickDays.some((d) => d.value === value));
  return (
    <>
      <Field label={label} hint={hint}>
        <select
          value={other ? 'other' : (value ?? '')}
          onChange={(e) => {
            const picked = e.target.value;
            setOtherDate(picked === 'other');
            if (picked !== 'other') onChange(picked || null);
          }}
        >
          <option value="">Pas de date</option>
          {quickDays.map((d) => (
            <option key={d.value} value={d.value}>
              {d.label}
            </option>
          ))}
          <option value="other">Choisir date</option>
        </select>
      </Field>
      {other ? (
        <Field label={dateLabel}>
          <input
            type="date"
            max="9999-12-31"
            value={value ?? ''}
            onChange={(e) => {
              setOtherDate(true);
              onChange(e.target.value || null);
            }}
          />
        </Field>
      ) : null}
    </>
  );
}

/** The item's photo, or a category's icon. Nothing for an article without a photo: its name takes the room. */
export function ItemThumb({ item }: { item: Pick<Item, 'thumb'> & { kind?: ItemKind } }) {
  if (item.kind === 'category') {
    return (
      <span className="thumb thumb-empty" aria-hidden="true">
        <Icon name="list" />
      </span>
    );
  }
  return item.thumb ? <img className="thumb" src={item.thumb} alt="" loading="lazy" /> : null;
}

/** Under an item's name: the exact product wanted (bright, it must be seen in the shop), or the usual one, then the quantity. */
export function SubLine({ item }: { item: Item }) {
  const text = subLine(item);
  return text ? <span className={`item-sub${wantedRef(item) ? ' item-sub-wanted' : ''}`}>{text}</span> : null;
}

/** Marks a row that is a category, not an article. */
export function CategoryChip() {
  return (
    <span className="chip-row">
      <span className="chip chip-neutral">
        <Icon name="list" /> Catégorie
      </span>
    </span>
  );
}

/** "Urgent" and how close the due date is, as small chips. Nothing when the item has neither. */
export function PriorityChips({ item }: { item: Pick<Item, 'urgent' | 'dueDate' | 'checked'> }) {
  if (item.checked) return null;
  const due = dueLabel(item, todayKey());
  if (!item.urgent && !due) return null;
  return (
    <span className="chip-row">
      {item.urgent ? <span className="chip chip-urgent">Urgent</span> : null}
      {due ? <span className={`chip chip-due-${due.tone}`}>{due.text}</span> : null}
    </span>
  );
}

/** "Pour qui": "Moi", a first name, or nothing when the article is for everyone. */
export function ForWhomChip({ forWhom }: { forWhom: string | null }) {
  const { household } = useData();
  const label = forWhomLabel(forWhom, household, writeContext().uid);
  if (!label) return null;
  return (
    <span className="chip-row">
      <span className="chip chip-for">
        <Icon name="user" /> {label}
      </span>
    </span>
  );
}

/** Choices shown as outlined chips, ticked when chosen. In single mode a second tap on the chosen one clears it. */
export function ChoiceChips<T extends string>({
  options,
  value,
  multiple,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T[];
  multiple?: boolean;
  onChange: (next: T[]) => void;
  label: string;
}) {
  function toggle(v: T) {
    const on = value.includes(v);
    if (multiple) onChange(on ? value.filter((x) => x !== v) : [...value, v]);
    else onChange(on ? [] : [v]);
  }
  return (
    <div className="choice-chips" role="group" aria-label={label}>
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button key={o.value} type="button" className="choice-chip" aria-pressed={on} onClick={() => toggle(o.value)}>
            {on ? <Icon name="check" /> : null}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** A dropdown for several choices: closed, it reads like a select and lists what is chosen. `children` go under the choices. */
export function MultiSelect<T extends string>({
  options,
  value,
  onChange,
  label,
  empty,
  children,
}: {
  options: { value: T; label: string }[];
  value: T[];
  onChange: (next: T[]) => void;
  label: string;
  empty: string;
  children?: ReactNode;
}) {
  const chosen = options.filter((o) => value.includes(o.value)).map((o) => o.label).join(', ') || empty;
  return (
    <details className="multi-select">
      <summary aria-label={`${label} : ${chosen}`}>
        <span>{chosen}</span>
        <Icon name="chevron" />
      </summary>
      <div className="multi-select-panel">
        <ChoiceChips label={label} multiple options={options} value={value} onChange={onChange} />
        {children}
      </div>
    </details>
  );
}

export function NotFound({ task = false }: { task?: boolean }) {
  if (task) return (
    <Layout title="Tâche introuvable" back="/taches">
      <p className="empty">Cette tâche n’existe pas ou a été supprimée.</p>
    </Layout>
  );
  return (
    <Layout title="Page introuvable" back="/">
      <p className="empty">Cette page n’existe pas, ou l’article a été supprimé.</p>
    </Layout>
  );
}

export function Loading() {
  return <p className="empty loading">Chargement…</p>;
}

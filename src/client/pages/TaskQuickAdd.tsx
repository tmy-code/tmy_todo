import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { parseTask, type ParseKind, type ParsedTask } from '../../shared/task-parse.ts';
import { showToast } from '../feedback.ts';
import { formatDue, formatSlot } from '../format.ts';
import { Icon, type IconName } from '../icons.tsx';
import { writeContext } from '../data.ts';
import { createTask, undoQuickTask } from '../task-data.ts';
import { useKeyboardOffset, useQuickAddInput } from './QuickAdd.tsx';

function nowTime(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

/** One chip per kind of thing understood, in the order of the form. */
function chips(parsed: ParsedTask, today: string): { kind: ParseKind; icon: IconName; label: string }[] {
  const list: { kind: ParseKind; icon: IconName; label: string }[] = [];
  if (parsed.slot) list.push({ kind: 'when', icon: 'calendar', label: formatSlot(parsed.slot, today) });
  if (parsed.dueDate) list.push({ kind: 'due', icon: 'calendar', label: formatDue(parsed.dueDate, today) });
  if (parsed.place) list.push({ kind: 'place', icon: 'pin', label: parsed.place });
  if (parsed.personal) list.push({ kind: 'personal', icon: 'user', label: 'Pour moi seul' });
  if (parsed.claim && !parsed.personal) list.push({ kind: 'claim', icon: 'check', label: 'Je m’en occupe' });
  return list;
}

/** The typed text with the understood words marked, drawn behind the transparent field. */
function marked(text: string, parsed: ParsedTask): ReactNode[] {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const token of parsed.tokens) {
    if (token.kind === 'claim' && parsed.personal) continue;
    parts.push(text.slice(at, token.start), <mark key={token.start}>{text.slice(token.start, token.end)}</mark>);
    at = token.end;
  }
  parts.push(text.slice(at));
  return parts;
}

export function TaskQuickAdd({ disabled, today, text, setText }: { disabled: boolean; today: string; text: string; setText: (text: string) => void }) {
  const input = useQuickAddInput();
  const offset = useKeyboardOffset();
  const mirror = useRef<HTMLDivElement>(null);
  // Chips the user dismissed: their kind is not read again until the field is emptied.
  const [off, setOff] = useState<ReadonlySet<ParseKind>>(new Set());
  const [error, setError] = useState('');
  const parsed = useMemo(() => parseTask(text, today, nowTime(), off), [text, today, off]);
  const understood = chips(parsed, today);

  function change(next: string) {
    setText(next);
    if (error) setError('');
    if (!next.trim() && off.size) setOff(new Set());
  }

  function dismiss(kind: ParseKind) {
    setOff(new Set([...off, kind]));
    input.current?.focus();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled || !text.trim()) return;
    if (!parsed.title) {
      setError('Écris aussi ce qu’il faut faire, pas seulement quand.');
      return;
    }
    const personal = parsed.personal;
    const id = createTask(
      { title: parsed.title, slot: parsed.slot, dueDate: parsed.dueDate, place: parsed.place, claimedBy: parsed.claim ? writeContext().uid : null },
      personal ? 'personal' : 'household',
    );
    showToast(`« ${parsed.title} » ajoutée${personal ? ' à tes tâches perso' : ''}`, {
      label: 'Annuler',
      run: () => undoQuickTask(id, personal ? 'personal' : 'household'),
    });
    change('');
    input.current?.focus();
  }

  const syncScroll = () => {
    if (mirror.current && input.current) mirror.current.scrollLeft = input.current.scrollLeft;
  };

  return (
    <form className="quick-add" onSubmit={submit} style={offset > 0 ? { transform: `translateY(-${offset}px)` } : undefined}>
      {understood.length ? (
        <div className="parsed-chips" role="group" aria-label="Compris dans ta saisie">
          {understood.map(({ kind, icon, label }) => (
            <button
              key={kind}
              type="button"
              className="chip chip-parsed"
              aria-label={`Retirer : ${label}`}
              // Keep the focus (and the keyboard) in the field.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => dismiss(kind)}
            >
              <Icon name={icon} /> {label} <Icon name="close" className="chip-dismiss" />
            </button>
          ))}
        </div>
      ) : null}
      <p className="visually-hidden" aria-live="polite">{understood.length ? `Compris : ${understood.map((c) => c.label).join(', ')}` : ''}</p>
      <div className="field">
        <div className="quick-add-row">
          <span className="parsed-field">
            <span ref={mirror} className="parsed-mirror" aria-hidden="true">{marked(text, parsed)}</span>
            <input
              ref={input}
              id="task-quick-add"
              type="text"
              disabled={disabled}
              value={text}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'task-quick-add-error' : undefined}
              onChange={(e) => {
                change(e.target.value);
                requestAnimationFrame(syncScroll);
              }}
              onScroll={syncScroll}
              onSelect={syncScroll}
              onFocus={() => document.body.classList.add('quick-add-focused')}
              onBlur={() => document.body.classList.remove('quick-add-focused')}
              enterKeyHint="send"
              maxLength={200}
              autoComplete="off"
              autoCapitalize="sentences"
              aria-label="Ajouter une tâche"
              placeholder="Ajouter une tâche"
            />
          </span>
          <button
            type="submit"
            className="button button-primary"
            disabled={disabled || !text.trim()}
            // Keep the focus (and the keyboard) in the field.
            onMouseDown={(e) => e.preventDefault()}
          >
            Ajouter
          </button>
        </div>
      </div>
      {error ? <p id="task-quick-add-error" className="field-error parsed-hint" role="alert">{error}</p> : null}
      {!text && !error ? (
        <p className="field-hint parsed-hint">Tu peux écrire quand (demain 9h), @lieu, #perso pour toi seul, !moi si tu t’en occupes.</p>
      ) : null}
    </form>
  );
}

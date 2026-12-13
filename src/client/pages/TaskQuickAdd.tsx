import type { FormEvent } from 'react';
import { showToast } from '../feedback.ts';
import { createTask, undoQuickTask } from '../task-data.ts';
import { useKeyboardOffset, useQuickAddInput } from './QuickAdd.tsx';

export function TaskQuickAdd({ disabled, text, setText }: { disabled: boolean; text: string; setText: (text: string) => void }) {
  const input = useQuickAddInput();
  const offset = useKeyboardOffset();

  function submit(event: FormEvent) {
    event.preventDefault();
    const title = text.trim();
    if (!title || disabled) return;
    const id = createTask({ title });
    showToast(`« ${title} » ajoutée`, { label: 'Annuler', run: () => undoQuickTask(id) });
    setText('');
    input.current?.focus();
  }

  return (
    <form className="quick-add" onSubmit={submit} style={offset > 0 ? { transform: `translateY(-${offset}px)` } : undefined}>
      <label className="field">
        <span className="field-label">Ajouter une tâche</span>
        <input
          ref={input}
          type="text"
          disabled={disabled}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => document.body.classList.add('quick-add-focused')}
          onBlur={() => document.body.classList.remove('quick-add-focused')}
          enterKeyHint="done"
          maxLength={200}
          autoComplete="off"
          autoCapitalize="sentences"
          placeholder="Récupérer le colis, rendez-vous…"
        />
      </label>
    </form>
  );
}

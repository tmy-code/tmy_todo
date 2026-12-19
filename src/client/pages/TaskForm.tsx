import { useEffect, useRef, useState, type FormEvent } from 'react';
import { addDaysIso } from '../../shared/local-date.ts';
import { slotEquals } from '../../shared/task-actions.ts';
import { calendarStatus, visibleTasks, type CalendarStatus } from '../../shared/task-view.ts';
import type { ScopedTask, TaskFields } from '../../shared/types.ts';
import { useCalendarAuth } from '../calendar/auth.ts';
import { ChoiceChips, Field, FormError, Layout, NotFound, SaveButton } from '../components.tsx';
import { useData, writeContext } from '../data.ts';
import { confirmAction, showToast } from '../feedback.ts';
import { Icon } from '../icons.tsx';
import { setLeaveGuard } from '../native.ts';
import { goBack, navigate } from '../router.ts';
import { agendaFor, claimTask, createTask, deleteTask, isTaskPending, saveTask, scopedTasks } from '../task-data.ts';
import { claimLabel, useToday } from './Tasks.tsx';

const EMPTY: TaskFields = { title: '', place: '', note: '', slot: null, dueDate: null };
const DURATIONS = [
  { value: '30', label: '30 min' },
  { value: '60', label: '1 h' },
  { value: '120', label: '2 h' },
  { value: '180', label: '3 h' },
];

/** The usual durations, plus an unusual one typed in the quick-add field (« pendant 45 min »), so it shows as chosen. */
function durationOptions(current: number): { value: string; label: string }[] {
  if (DURATIONS.some((d) => d.value === String(current))) return DURATIONS;
  const hours = Math.floor(current / 60);
  const minutes = current % 60;
  // Same style as the usual choices: « 45 min », « 2 h », « 1 h 30 min ».
  const label = [hours ? `${hours} h` : '', minutes ? `${minutes} min` : ''].filter(Boolean).join(' ');
  return [...DURATIONS, { value: String(current), label }].sort((a, b) => Number(a.value) - Number(b.value));
}

/** Where the task stands in Google Agenda, under the heading of the screen. */
function AgendaLine({ status, name, personal }: { status: CalendarStatus; name: string | null; personal: boolean }) {
  let text: string | null = null;
  if (status === 'noCalendar') text = personal
    ? 'Aucun agenda perso choisi. Va dans Réglages, section Google Agenda.'
    : 'Aucun agenda choisi. Va dans Réglages, section Google Agenda.';
  else if (name && status === 'waiting') text = `En attente d’envoi à ${personal ? 'ton agenda perso' : 'l’agenda'} « ${name} »`;
  else if (name && status === 'synced') text = `Dans ${personal ? 'ton agenda perso' : 'l’agenda'} « ${name} »`;
  if (!text) return null;
  return (
    <p className="field-hint">
      <Icon name={status === 'waiting' ? 'sync' : 'calendar'} /> {text}
    </p>
  );
}

export function TaskForm({ taskId }: { taskId: string | null }) {
  const data = useData();
  const tasksError = data.tasksError ?? data.personalTasksError;
  const task = taskId ? visibleTasks(scopedTasks(data)).find((t) => t.id === taskId) : undefined;
  // The cache can be empty before the first live result. Only open the editor with a real snapshot.
  const [before, setBefore] = useState(task);
  if (!before && task) setBefore(task);
  if (taskId && !before) {
    if (tasksError) return <Layout title="Modifier la tâche" back="/taches" entry><FormError error={tasksError} /></Layout>;
    return <NotFound task />;
  }
  return <TaskEditor before={before} current={task?.scope === before?.scope ? task : undefined} />;
}

/** Creates a task, or edits one: tapping a task in the list opens this form. `current` is its live copy, for the immediate actions. */
function TaskEditor({ before, current }: { before?: ScopedTask; current?: ScopedTask }) {
  const data = useData();
  const { household } = data;
  const [personal, setPersonal] = useState(before?.scope === 'personal');
  const tasksError = personal ? data.personalTasksError : data.tasksError;
  const missing = !!before && !current && !tasksError;
  const { status: authStatus } = useCalendarAuth();
  const calendar = agendaFor(personal ? 'personal' : 'household', data);
  const taskId = before?.id;
  const initial = before ?? EMPTY;
  const [fields, setFields] = useState<TaskFields>(initial);
  const [noteOpen, setNoteOpen] = useState(!!initial.note);
  const [claim, setClaim] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = useRef<HTMLInputElement>(null);
  const deleted = useRef(false);
  const today = useToday();
  const { uid } = writeContext();
  const { slot } = fields;
  const dirty = (!before && personal) || claim || fields.title !== initial.title || fields.note !== initial.note || fields.place !== initial.place
    || fields.dueDate !== initial.dueDate || !slotEquals(slot, initial.slot);

  useEffect(() => {
    if (!dirty) return;
    setLeaveGuard(() => confirmAction('Quitter sans enregistrer ?', { confirm: 'Quitter', cancel: 'Continuer la saisie' }));
    return () => setLeaveGuard(null);
  }, [dirty]);

  // Just deleted here: the live list drops it before the screen is left.
  if (deleted.current) return null;
  if (missing && !dirty) return <NotFound task />;

  function setDate(date: string) {
    setFields({ ...fields, slot: date ? { date, time: slot?.time ?? null, durationMin: slot?.durationMin ?? 60 } : null });
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (tasksError) return;
    if (!fields.title.trim()) {
      setError('Donne un titre à la tâche.');
      title.current?.focus();
      return;
    }
    setLeaveGuard(null);
    if (before && !missing) {
      saveTask(before, fields);
      goBack('/taches');
    } else {
      if (personal) createTask(fields, false, 'personal');
      else createTask(fields, claim);
      navigate('/taches', { replace: true });
    }
  }

  /** Immediate, with an undo toast: whatever was typed goes with the task. */
  function remove(task: ScopedTask) {
    deleted.current = true;
    setLeaveGuard(null);
    const { undo } = deleteTask(task);
    showToast('Tâche supprimée', { label: 'Annuler', run: undo });
    goBack('/taches');
  }

  return (
    <Layout title={taskId ? 'Modifier la tâche' : 'Nouvelle tâche'} back="/taches" entry>
      <form className="form task-form" onSubmit={save}>
        <FormError error={tasksError} />
        {missing ? (
          <p className="banner banner-warn" role="alert">
            Cette tâche a été supprimée pendant ta saisie. Tu peux enregistrer tes modifications dans une nouvelle tâche.
          </p>
        ) : null}
        {personal && before ? (
          <p className="field-hint"><Icon name="user" /> Tâche perso : visible seulement par toi.</p>
        ) : current && !missing ? (
          <div className="field">
            <h2 className="field-label">Qui</h2>
            <div className="list-status">
              <span>{claimLabel(current, uid, household?.memberNames ?? {})}</span>
              <button type="button" className="button button-small" onClick={() => claimTask(current.id, current.claimedBy !== uid)}>
                {current.claimedBy === uid ? 'Je ne m’en occupe plus' : 'Je m’en occupe'}
              </button>
            </div>
          </div>
        ) : null}
        {current && !missing ? <AgendaLine personal={personal} status={calendarStatus(current, calendar, isTaskPending(current, data))} name={calendar?.name ?? null} /> : null}
        <Field label="Titre" error={error}>
          <input
            ref={title}
            autoFocus={!taskId}
            autoComplete="off"
            autoCapitalize="sentences"
            aria-required="true"
            maxLength={200}
            value={fields.title}
            onChange={(e) => {
              setFields({ ...fields, title: e.target.value });
              setError(null);
            }}
          />
        </Field>
        {!taskId ? (
          <div className="field">
            <div className="choice-chips">
              <button type="button" className="choice-chip" aria-pressed={personal} onClick={() => {
                setPersonal(!personal);
                setClaim(false);
              }}>
                {personal ? <Icon name="check" /> : null}
                Pour moi seul
              </button>
            </div>
            {personal ? <p className="field-hint">Visible seulement par toi, jamais par l’autre membre du foyer.</p> : null}
          </div>
        ) : null}
        <div className="field">
          <h2 className="field-label">Quand</h2>
          <ChoiceChips
            label="Planifier"
            options={[{ value: today, label: 'Aujourd’hui' }, { value: addDaysIso(today, 1), label: 'Demain' }]}
            value={slot ? [slot.date] : []}
            onChange={(next) => setDate(next[0] ?? '')}
          />
        </div>
        <div className="row task-slot">
          <Field label="Date">
            <input type="date" max="9999-12-31" value={slot?.date ?? ''} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Heure" hint={slot ? 'Vide : toute la journée' : 'Choisis d’abord une date.'}>
            <input
              type="time"
              value={slot?.time ?? ''}
              disabled={!slot}
              onChange={(e) => slot && setFields({ ...fields, slot: { ...slot, time: e.target.value || null } })}
            />
          </Field>
        </div>
        {slot?.time ? (
          <div className="field">
            <span className="field-label">Durée</span>
            <ChoiceChips
              label="Durée"
              options={durationOptions(slot.durationMin)}
              value={[String(slot.durationMin)]}
              onChange={([next]) => next && setFields({ ...fields, slot: { ...slot, durationMin: Number(next) } })}
            />
          </div>
        ) : null}
        {slot ? (
          <p className="field-hint">
            {personal ? (
              !calendar
                ? 'Choisis ton agenda perso dans les Réglages pour l’y ajouter.'
                : authStatus === 'connected'
                  ? `Elle sera ajoutée à ton agenda « ${calendar.name} ».`
                  : `Elle sera ajoutée à ton agenda « ${calendar.name} » quand ce téléphone sera connecté à Google.`
            ) : !calendar
              ? 'Choisis un agenda dans les Réglages pour l’y ajouter.'
              : authStatus === 'connected'
                ? `Elle sera ajoutée à l’agenda « ${calendar.name} ».`
                : `Elle sera ajoutée à l’agenda « ${calendar.name} » dès qu’un téléphone connecté à Google sera en ligne.`}
          </p>
        ) : null}
        {slot ? <button type="button" className="button" onClick={() => setDate('')}>Retirer du planning</button> : null}
        <div className="field">
          <h2 className="field-label">Où</h2>
          <Field label="Lieu">
            <input value={fields.place} maxLength={200} onChange={(e) => setFields({ ...fields, place: e.target.value })} />
          </Field>
        </div>
        <div className="field">
          <h2 className="field-label">Échéance</h2>
          <Field label="À faire avant le">
            <input type="date" max="9999-12-31" value={fields.dueDate ?? ''} onChange={(e) => setFields({ ...fields, dueDate: e.target.value || null })} />
          </Field>
          {fields.dueDate ? (
            <button type="button" className="button" onClick={() => setFields({ ...fields, dueDate: null })}>Retirer l’échéance</button>
          ) : null}
        </div>
        {noteOpen ? (
          <Field label="Note">
            <textarea rows={3} maxLength={2000} value={fields.note} onChange={(e) => setFields({ ...fields, note: e.target.value })} />
          </Field>
        ) : (
          <button type="button" className="button" onClick={() => setNoteOpen(true)}>Ajouter une note</button>
        )}
        {!taskId && !personal ? (
          <div className="choice-chips">
            <button type="button" className="choice-chip" aria-pressed={claim} onClick={() => setClaim(!claim)}>
              {claim ? <Icon name="check" /> : null}
              Je m’en occupe
            </button>
          </div>
        ) : null}
        <SaveButton disabled={!!tasksError}>{missing ? 'Enregistrer comme nouvelle tâche' : 'Enregistrer'}</SaveButton>
        {current && !missing ? (
          <div className="danger-zone">
            <button type="button" className="button button-danger button-block" onClick={() => remove(current)}>
              Supprimer la tâche
            </button>
          </div>
        ) : null}
      </form>
    </Layout>
  );
}

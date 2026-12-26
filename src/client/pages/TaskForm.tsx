import { useEffect, useRef, useState, type FormEvent } from 'react';
import { assigneeOptions } from '../../shared/for-whom.ts';
import { addDaysIso } from '../../shared/local-date.ts';
import { editWrite, slotEquals } from '../../shared/task-actions.ts';
import { calendarStatus, visibleTasks, type CalendarStatus } from '../../shared/task-view.ts';
import type { ScopedTask, TaskFields } from '../../shared/types.ts';
import { useCalendarAuth } from '../calendar/auth.ts';
import { useAutoSave } from '../auto-save.ts';
import { DateSelect, Field, FormError, Layout, Loading, NotFound, SaveButton } from '../components.tsx';
import { useData, writeContext } from '../data.ts';
import { confirmAction, showToast } from '../feedback.ts';
import { Icon } from '../icons.tsx';
import { setLeaveGuard } from '../native.ts';
import { goBack, navigate } from '../router.ts';
import { agendaFor, createTask, deleteTask, isTaskPending, saveTask, scopedTasks } from '../task-data.ts';
import { useToday } from './Tasks.tsx';

const EMPTY: TaskFields = { title: '', place: '', note: '', slot: null, dueDate: null, claimedBy: null };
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
    // Opened from a notification, the task may not have reached this phone yet.
    if (!data.tasksLive) {
      return (
        <Layout title="Modifier la tâche" back="/taches" entry>
          {data.sync.tone === 'offline'
            ? <p className="empty">Pas de connexion. Vérifie internet : la tâche s’affichera dès que le téléphone sera en ligne.</p>
            : <Loading />}
        </Layout>
      );
    }
    return <NotFound task />;
  }
  return <TaskEditor before={before} current={task?.scope === before?.scope ? task : undefined} />;
}

/** Creates a task, or edits one, which saves itself: tapping a task in the list opens this form. `current` is its live copy, for the delete button and the agenda line. */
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
  const [error, setError] = useState<string | null>(null);
  const title = useRef<HTMLInputElement>(null);
  const deleted = useRef(false);
  const lastSaved = useRef(before);
  // The time and duration come back when the date is emptied, then chosen again.
  const lastSlot = useRef(before?.slot ?? null);
  const today = useToday();
  const { uid } = writeContext();
  const { slot } = fields;
  const assignees = assigneeOptions(household, uid);
  // For an existing task, only what is not saved yet.
  const dirty = lastSaved.current ? Object.keys(editWrite(lastSaved.current, fields, 0, uid).patch).length > 0 : personal || fields.claimedBy !== initial.claimedBy || fields.title !== initial.title || fields.note !== initial.note || fields.place !== initial.place
    || fields.dueDate !== initial.dueDate || !slotEquals(slot, initial.slot);

  // Only a new task, or one that can no longer be written, still needs the button.
  const guarded = dirty && !current;

  useEffect(() => {
    if (!guarded) return;
    setLeaveGuard(() => confirmAction('Quitter sans enregistrer ?', { confirm: 'Quitter', cancel: 'Continuer la saisie' }));
    return () => setLeaveGuard(null);
  }, [guarded]);

  useAutoSave(() => {
    const was = lastSaved.current;
    if (!was || !current || deleted.current) return;
    saveTask(was, fields);
    lastSaved.current = { ...was, ...fields, title: fields.title.trim() || was.title, place: fields.place.trim() };
  }, [fields, !current]);

  // Just deleted here: the live list drops it before the screen is left.
  if (deleted.current) return null;
  if (missing && !dirty) return <NotFound task />;

  const quickDays = [{ value: today, label: 'Aujourd’hui' }, { value: addDaysIso(today, 1), label: 'Demain' }];

  function setDate(date: string | null) {
    if (slot) lastSlot.current = slot;
    const kept = lastSlot.current;
    setFields({ ...fields, slot: date ? { date, time: kept?.time ?? null, durationMin: kept?.durationMin ?? 60 } : null });
  }

  function create(event: FormEvent) {
    event.preventDefault();
    if (current || tasksError) return;
    if (!fields.title.trim()) {
      setError('Donne un titre à la tâche.');
      title.current?.focus();
      return;
    }
    setLeaveGuard(null);
    // A new task cannot name someone who has left the household: the rules would refuse it and the input would be lost.
    const claimedBy = assignees.some((o) => o.value === fields.claimedBy) ? fields.claimedBy : null;
    createTask({ ...fields, claimedBy }, personal ? 'personal' : 'household');
    navigate('/taches', { replace: true });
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
      <form className="form task-form" onSubmit={create}>
        <FormError error={tasksError} />
        {missing ? (
          <p className="banner banner-warn" role="alert">
            Cette tâche a été supprimée pendant ta saisie. Tu peux enregistrer tes modifications dans une nouvelle tâche.
          </p>
        ) : null}
        {personal && before ? (
          <p className="field-hint"><Icon name="user" /> Tâche perso : visible seulement par toi.</p>
        ) : null}
        {current && !missing ? <AgendaLine personal={personal} status={calendarStatus(current, calendar, isTaskPending(current, data))} name={calendar?.name ?? null} /> : null}
        <Field label="Titre" error={current && !fields.title.trim() ? 'Donne un titre à la tâche. En attendant, l’ancien est gardé.' : error}>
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
                if (!personal) setFields({ ...fields, claimedBy: null });
              }}>
                {personal ? <Icon name="check" /> : null}
                Pour moi seul
              </button>
            </div>
            {personal ? <p className="field-hint">Visible seulement par toi, jamais par l’autre membre du foyer.</p> : null}
          </div>
        ) : null}
        {!personal ? (
          <Field label="Qui">
            <select value={fields.claimedBy ?? ''} onChange={(e) => setFields({ ...fields, claimedBy: e.target.value || null })}>
              {/* Someone who has left the household stays shown until another choice is made. */}
              {fields.claimedBy && !assignees.some((o) => o.value === fields.claimedBy) ? <option value={fields.claimedBy}>Ancien membre</option> : null}
              {assignees.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <DateSelect label="Quand" quickDays={quickDays} value={slot?.date ?? null} onChange={setDate} />
        {slot ? (
          <div className="row task-slot">
            <Field label="Heure" hint={slot.time ? null : 'Vide : toute la journée'}>
              <input type="time" value={slot.time ?? ''} onChange={(e) => setFields({ ...fields, slot: { ...slot, time: e.target.value || null } })} />
            </Field>
            {slot.time ? (
              <Field label="Durée">
                <select value={String(slot.durationMin)} onChange={(e) => setFields({ ...fields, slot: { ...slot, durationMin: Number(e.target.value) } })}>
                  {durationOptions(slot.durationMin).map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}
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
        <Field label="Lieu">
          <input value={fields.place} maxLength={200} onChange={(e) => setFields({ ...fields, place: e.target.value })} />
        </Field>
        <DateSelect label="À faire avant le" dateLabel="Date limite" quickDays={quickDays} value={fields.dueDate} onChange={(dueDate) => setFields({ ...fields, dueDate })} />
        {noteOpen ? (
          <Field label="Note">
            <textarea rows={3} maxLength={2000} value={fields.note} onChange={(e) => setFields({ ...fields, note: e.target.value })} />
          </Field>
        ) : (
          <button type="button" className="button" onClick={() => setNoteOpen(true)}>Ajouter une note</button>
        )}
        {!before || missing ? <SaveButton disabled={!!tasksError}>{missing ? 'Enregistrer comme nouvelle tâche' : 'Enregistrer'}</SaveButton> : null}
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

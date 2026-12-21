import { useEffect, useState } from 'react';
import { todayKey } from '../../shared/priority.ts';
import { calendarStatus, taskSections, visibleTasks } from '../../shared/task-view.ts';
import { normalize } from '../../shared/text.ts';
import type { ScopedTask, Task } from '../../shared/types.ts';
import { CalendarBanner } from '../calendar/CalendarBanner.tsx';
import { Layout } from '../components.tsx';
import { useData, writeContext } from '../data.ts';
import { showToast } from '../feedback.ts';
import { formatCount, formatDue, formatSlot } from '../format.ts';
import { Icon } from '../icons.tsx';
import { onAppResume } from '../native.ts';
import { agendaFor, canClearDone, clearDoneTasks, isTaskPending, scopedTasks, setTaskDone } from '../task-data.ts';
import { TaskQuickAdd } from './TaskQuickAdd.tsx';

export function useToday(): string {
  const [today, setToday] = useState(() => todayKey());
  useEffect(() => {
    const refresh = () => setToday(todayKey());
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    const timer = setTimeout(refresh, midnight.getTime() - Date.now());
    const stop = onAppResume(refresh);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [today]);
  return today;
}

export function claimLabel(task: Task, uid: string, names: Record<string, string>): string {
  if (!task.claimedBy) return 'Personne pour le moment';
  return task.claimedBy === uid ? 'Je m’en occupe' : `${names[task.claimedBy] ?? 'Un membre du foyer'} s’en occupe`;
}

export function toggleDone(task: ScopedTask) {
  setTaskDone(task.scope, task.id, !task.done);
  showToast(task.done ? 'À faire' : 'Fait', { label: 'Annuler', run: () => setTaskDone(task.scope, task.id, task.done) });
}

function TaskRows({ rows, today }: { rows: ScopedTask[]; today: string }) {
  const data = useData();
  const { uid } = writeContext();
  return (
    <ul className="list">
      {rows.map((task) => {
        const date = task.slot ? formatSlot(task.slot, today) : task.dueDate ? formatDue(task.dueDate, today) : '';
        const sub = [date, task.place].filter(Boolean).join(' · ');
        const overdue = !task.done && task.dueDate && task.dueDate < today;
        const personal = task.scope === 'personal';
        const calendar = agendaFor(task.scope, data);
        const waiting = calendarStatus(task, calendar, isTaskPending(task, data)) === 'waiting' && !!calendar;
        return (
          <li key={task.scope + task.id} className={task.done ? 'task-done' : undefined}>
            <div className="item-line">
              <button
                type="button"
                className="icon-button"
                aria-pressed={task.done}
                aria-label={task.done ? `Remettre « ${task.title} » à faire` : `Marquer « ${task.title} » comme fait`}
                onClick={() => toggleDone(task)}
              >
                <span className="tick" aria-hidden="true"><Icon name="check" /></span>
              </button>
              <a className="item-text task-link" href={`#/tache/${task.id}`}>
                <span className="item-name">{task.title}</span>
                {sub ? <span className="item-sub">{sub}</span> : null}
                {personal || task.claimedBy || overdue || waiting ? (
                  <span className="chip-row">
                    {personal ? <span className="chip chip-for"><Icon name="user" /> Perso</span> : null}
                    {!personal && task.claimedBy ? <span className="chip chip-by">{claimLabel(task, uid, data.household?.memberNames ?? {})}</span> : null}
                    {overdue ? <span className="chip chip-due-soon"><Icon name="calendar" /> Échéance passée</span> : null}
                    {waiting ? <span className="chip chip-calendar"><Icon name="sync" /> Agenda en attente</span> : null}
                  </span>
                ) : null}
              </a>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function clearDone() {
  const { count, undo } = clearDoneTasks();
  showToast(formatCount(count, 'tâche effacée', 'tâches effacées'), { label: 'Annuler', run: undo });
}

export function Tasks({ draft, onDraftChange }: { draft: string; onDraftChange: (text: string) => void }) {
  const data = useData();
  const { tasksError, personalTasksError } = data;
  const tasks = scopedTasks(data);
  const available = !tasksError || !personalTasksError;
  const today = useToday();
  const [query, setQuery] = useState('');
  const key = normalize(query);
  const open = visibleTasks(tasks).filter((task) => !task.done);
  const matches = key ? open.filter((task) => normalize(`${task.title} ${task.place} ${task.note}`).includes(key)) : open;
  // Completed tasks stay together so clearing them never removes a filtered-out row.
  const sections = taskSections([...matches, ...tasks.filter((task) => task.done)], today);
  const canClear = canClearDone(data);
  return (
    <Layout title="Tâches" bottom={<TaskQuickAdd disabled={!!tasksError} today={today} text={draft} setText={onDraftChange} />}>
      {tasksError ? <p className="banner banner-error" role="alert">{tasksError}</p> : null}
      {personalTasksError && personalTasksError !== tasksError ? <p className="banner banner-error" role="alert">{personalTasksError}</p> : null}
      {available ? <CalendarBanner /> : null}
      {available && (open.length > 8 || query) ? (
        <label className="field">
          <span className="field-label">Chercher parmi les tâches à faire ({matches.length.toLocaleString('fr-FR')})</span>
          <input className="search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
        </label>
      ) : null}
      {available && key && !matches.length ? <p className="empty">Aucune tâche à faire ne correspond à ta recherche.</p> : null}
      {available && !key && sections.length === 0 ? (
        <p className="empty">{tasksError
          ? 'Aucune tâche perso. Touche « + Tâche », puis « Pour moi seul » pour en ajouter une.'
          : 'Aucune tâche. Ajoute-en une en bas de l’écran.'}</p>
      ) : null}
      {available && sections.map(({ key, title, rows }) => key === 'done' ? (
        <details key={key} className="done-tasks">
          <summary className="section-title">{title} ({rows.length.toLocaleString('fr-FR')})</summary>
          <TaskRows rows={rows} today={today} />
          {!canClear ? <p className="muted">Attends la fin de la synchronisation pour effacer ces tâches.</p> : null}
          <button type="button" className="button button-danger button-block" disabled={!canClear} onClick={clearDone}>
            Effacer les tâches faites
          </button>
        </details>
      ) : (
        <section key={key}>
          <h2 className="section-title">{title}</h2>
          <TaskRows rows={rows} today={today} />
        </section>
      ))}
    </Layout>
  );
}

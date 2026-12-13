import { visibleTasks } from '../../shared/task-view.ts';
import { GuardedLink, Layout, NotFound } from '../components.tsx';
import { useData, writeContext } from '../data.ts';
import { showToast } from '../feedback.ts';
import { formatDue, formatSlot } from '../format.ts';
import { Icon } from '../icons.tsx';
import { navigate } from '../router.ts';
import { claimTask, deleteTask } from '../task-data.ts';
import { claimLabel, toggleDone, useToday } from './Tasks.tsx';

export function TaskDetail({ taskId }: { taskId: string }) {
  const { tasks, tasksError, household } = useData();
  const today = useToday();
  if (tasksError) return (
    <Layout title="Tâche" back="/taches">
      <p className="banner banner-error" role="alert">{tasksError}</p>
    </Layout>
  );
  const task = visibleTasks(tasks).find((t) => t.id === taskId);
  if (!task) return <NotFound task />;
  const { uid } = writeContext();
  const mine = task.claimedBy === uid;

  return (
    <Layout
      title={task.title}
      back="/taches"
      titleAction={
        <GuardedLink className="icon-button" to={`/tache/${task.id}/modifier`} aria-label="Modifier la tâche">
          <Icon name="pencil" />
        </GuardedLink>
      }
    >
      <dl className="spec-list">
        <div className="spec-row">
          <dt><Icon name="calendar" /> Quand</dt>
          <dd>{task.slot ? formatSlot(task.slot, today) : 'Non planifiée'}</dd>
        </div>
        <div className="spec-row">
          <dt><Icon name="pin" /> Où</dt>
          <dd>{task.place || 'Non précisé'}</dd>
        </div>
        <div className="spec-row">
          <dt>Échéance</dt>
          <dd>{task.dueDate ? formatDue(task.dueDate, today) : 'Aucune'}</dd>
        </div>
        {task.note ? <div className="spec-row"><dt>Note</dt><dd>{task.note}</dd></div> : null}
        <div className="spec-row">
          <dt><Icon name="user" /> Qui</dt>
          <dd>{claimLabel(task, uid, household?.memberNames ?? {})}</dd>
        </div>
      </dl>
      <div className="actions actions-footer">
        <button type="button" className="button button-primary" onClick={() => toggleDone(task)}>
          {task.done ? 'Remettre à faire' : 'Marquer comme fait'}
        </button>
        <button type="button" className="button" onClick={() => claimTask(task.id, !mine)}>
          {mine ? 'Je ne m’en occupe plus' : 'Je m’en occupe'}
        </button>
      </div>
      <div className="danger-zone">
        <button
          type="button"
          className="button button-danger button-block"
          onClick={() => {
            const { undo } = deleteTask(task);
            navigate('/taches', { replace: true });
            showToast('Tâche supprimée', { label: 'Annuler', run: undo });
          }}
        >
          Supprimer la tâche
        </button>
      </div>
    </Layout>
  );
}

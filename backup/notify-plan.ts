// What to notify (docs/adr/0012), pure. The last state already told (`base`) is compared with the current one (`seen`):
// never timestamps, so what was done and undone in between says nothing.

export type Base<T> = Record<string, T>;

export interface ListEntry {
  name: string;
  category: boolean;
  onList: boolean;
  checked: boolean;
  addedAt: number | null;
  addedBy: string | null;
  boughtAt: number | null;
  /** The fields a person edits, as JSON. */
  sig: string;
  editedBy: string | null;
  removedBy: string | null;
}

export interface TaskEntry {
  title: string;
  open: boolean;
  assignee: string | null;
  assignedAt: number | null;
  assignedBy: string | null;
}

export interface ListChanges {
  added: string[];
  removed: string[];
  edited: string[];
}

export interface Member {
  name: string;
  tokens: string[];
  tasks: boolean;
  shopping: boolean;
}

export interface Push {
  /** A member's uid. */
  to: string;
  title: string;
  body: string;
  route: string;
}

const MAX_TOKENS = 10;
const UNKNOWN_NAME = 'Un membre du foyer';

const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);
const time = (value: unknown): number | null => (typeof value === 'number' ? value : null);

export function trackItem(prev: ListEntry | undefined, data: Record<string, unknown>): ListEntry {
  const shopIds = Array.isArray(data['shopIds']) ? [...(data['shopIds'] as string[])].sort() : [];
  const sig = JSON.stringify([
    data['name'] ?? '', data['brand'] ?? '', data['quantity'] ?? '', data['note'] ?? '', data['urgent'] ?? false,
    data['dueDate'] ?? null, data['forWhom'] ?? null, shopIds,
  ]);
  const onList = data['onList'] === true;
  const updatedBy = text(data['updatedBy']);
  return {
    name: text(data['name']) ?? '',
    category: data['kind'] === 'category',
    onList,
    checked: data['checked'] === true,
    addedAt: time(data['listAddedAt']),
    addedBy: text(data['listAddedBy']),
    boughtAt: time(data['lastBoughtAt']),
    sig,
    editedBy: prev && prev.sig !== sig ? updatedBy : (prev?.editedBy ?? null),
    removedBy: prev?.onList && !onList ? updatedBy : (prev?.removedBy ?? null),
  };
}

export function trackTask(prev: TaskEntry | undefined, data: Record<string, unknown>): TaskEntry {
  const assignee = text(data['claimedBy']);
  return {
    title: text(data['title']) ?? '',
    open: data['done'] !== true && data['deletedAt'] == null,
    assignee,
    assignedAt: time(data['claimedAt']),
    assignedBy: !prev || prev.assignee !== assignee ? text(data['updatedBy']) : prev.assignedBy,
  };
}

/** Whether nothing that matters changed: ticking does not. */
export function sameItem(a: ListEntry | undefined, b: ListEntry): boolean {
  return !!a && a.name === b.name && a.category === b.category && a.onList === b.onList && a.addedAt === b.addedAt
    && a.addedBy === b.addedBy && a.boughtAt === b.boughtAt && a.sig === b.sig && a.editedBy === b.editedBy && a.removedBy === b.removedBy;
}

/** What each person changed on the list. A bought article, a deleted one and a category taken off say nothing. */
export function listChanges(base: Base<ListEntry>, seen: Base<ListEntry>): Map<string, ListChanges> {
  const changes = new Map<string, ListChanges>();
  const add = (actor: string | null, kind: keyof ListChanges, name: string) => {
    if (!actor) return;
    const mine = changes.get(actor) ?? { added: [], removed: [], edited: [] };
    mine[kind].push(name);
    changes.set(actor, mine);
  };
  for (const [id, now] of Object.entries(seen)) {
    const before = base[id];
    if (!before?.onList) {
      if (now.onList && !now.checked && now.addedAt !== before?.addedAt) add(now.addedBy, 'added', now.name);
    } else if (!now.onList) {
      if (now.boughtAt === before.boughtAt && !now.category) add(now.removedBy, 'removed', now.name);
    } else if (!now.checked && now.sig !== before.sig) {
      add(now.editedBy, 'edited', now.name);
    }
  }
  return changes;
}

function names(list: string[]): string {
  if (list.length > 3) return `${list[0]}, ${list[1]} et ${list.length - 2} autres`;
  return list.length > 1 ? `${list.slice(0, -1).join(', ')} et ${list.at(-1)}` : (list[0] ?? '');
}

export function listSentence(actor: string, c: ListChanges): string {
  const parts = ([['ajouté', c.added], ['retiré', c.removed], ['modifié', c.edited]] as const)
    .filter(([, list]) => list.length > 0)
    .map(([verb, list]) => `${verb} ${names(list)}`);
  return `${actor} a ${parts.join(', ')}`;
}

export function listPushes(changes: Map<string, ListChanges>, members: Map<string, Member>): Push[] {
  const pushes: Push[] = [];
  for (const [actor, c] of changes) {
    const body = listSentence(members.get(actor)?.name ?? UNKNOWN_NAME, c);
    for (const [uid, member] of members) {
      if (uid !== actor && member.shopping && member.tokens.length) pushes.push({ to: uid, title: 'Liste des courses', body, route: '/' });
    }
  }
  return pushes;
}

/** The open tasks newly given to someone by someone else, since `since`. */
export function taskPushes(base: Base<TaskEntry>, seen: Base<TaskEntry>, members: Map<string, Member>, since: number): Push[] {
  const pushes: Push[] = [];
  for (const [id, task] of Object.entries(seen)) {
    const { assignee, assignedBy } = task;
    if (!assignee || assignee === base[id]?.assignee || !task.open || !assignedBy || assignedBy === assignee) continue;
    if (task.assignedAt === null || task.assignedAt < since) continue;
    const member = members.get(assignee);
    if (!member?.tasks || !member.tokens.length) continue;
    const actor = members.get(assignedBy)?.name ?? UNKNOWN_NAME;
    pushes.push({ to: assignee, title: 'Nouvelle tâche pour toi', body: `${actor} t’a confié : ${task.title}`, route: `/tache/${id}` });
  }
  return pushes;
}

export function readMember(name: string | undefined, user: Record<string, unknown> | undefined): Member {
  const tokens = Array.isArray(user?.['pushTokens']) ? (user['pushTokens'] as unknown[]) : [];
  const notify = (user?.['notify'] ?? {}) as { tasks?: unknown; shopping?: unknown };
  return {
    name: name?.trim() || UNKNOWN_NAME,
    tokens: tokens.filter((t): t is string => typeof t === 'string' && t !== '').slice(-MAX_TOKENS),
    tasks: notify.tasks !== false,
    shopping: notify.shopping !== false,
  };
}

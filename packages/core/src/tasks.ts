import { addDays, endOfDay, isSameDay, startOfDay, startOfWeek } from 'date-fns';
import type { CalendarEvent, Project, Task } from './model';
import { nextRecurringInstance } from './recurrence';

export const isActive = (t: Task) => !t.deletedAt;

/** Complete a task. Returns the updated task and, for recurring tasks, the next instance. */
export function completeTask(task: Task, now = new Date()): { updated: Task; next: Task | null } {
  const updated: Task = { ...task, status: 'done', completedAt: now.toISOString() };
  return { updated, next: nextRecurringInstance(task, now) };
}

export function reopenTask(task: Task): Task {
  return { ...task, status: 'todo', completedAt: null };
}

export function taskDay(t: Task): Date | null {
  const iso = t.scheduledStart ?? t.dueAt;
  return iso ? new Date(iso) : null;
}

export interface TodayGroups {
  overdue: Task[];
  scheduled: Task[];
  anytime: Task[];
  done: Task[];
}

/**
 * Today = overdue (due before today, not done) + scheduled/due today + "anytime" (no date,
 * top-level, not done, in the inbox or flagged for today via order).
 */
export function groupToday(tasks: Task[], now = new Date()): TodayGroups {
  const sod = startOfDay(now).getTime();
  const eod = endOfDay(now).getTime();
  const groups: TodayGroups = { overdue: [], scheduled: [], anytime: [], done: [] };
  for (const t of tasks) {
    if (t.deletedAt || t.parentTaskId) continue;
    const d = taskDay(t)?.getTime() ?? null;
    if (t.status === 'done') {
      if (t.completedAt && new Date(t.completedAt).getTime() >= sod) groups.done.push(t);
      continue;
    }
    if (d === null) groups.anytime.push(t);
    else if (d < sod) groups.overdue.push(t);
    else if (d <= eod) groups.scheduled.push(t);
  }
  const byTime = (a: Task, b: Task) =>
    (taskDay(a)?.getTime() ?? 0) - (taskDay(b)?.getTime() ?? 0) ||
    a.priority - b.priority ||
    a.order - b.order;
  groups.overdue.sort(byTime);
  groups.scheduled.sort(byTime);
  groups.anytime.sort((a, b) => a.order - b.order || a.priority - b.priority);
  groups.done.sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  return groups;
}

export function tasksOnDay(tasks: Task[], day: Date): Task[] {
  return tasks.filter((t) => {
    if (t.deletedAt || t.parentTaskId) return false;
    const d = taskDay(t);
    return d ? isSameDay(d, day) : false;
  });
}

export function eventsOnDay(events: CalendarEvent[], day: Date): CalendarEvent[] {
  const s = startOfDay(day).getTime();
  const e = endOfDay(day).getTime();
  return events.filter(
    (ev) => !ev.deletedAt && new Date(ev.start).getTime() <= e && new Date(ev.end).getTime() >= s,
  );
}

export function weekDays(anchor: Date, weekStartsOn: 0 | 1 = 1): Date[] {
  const start = startOfWeek(anchor, { weekStartsOn });
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Move a task to another day, keeping its time of day when it has one. */
export function moveTaskToDay(task: Task, day: Date): Task {
  const shift = (iso: string | null) => {
    if (!iso) return null;
    const d = new Date(iso);
    const n = new Date(day);
    n.setHours(d.getHours(), d.getMinutes(), 0, 0);
    return n.toISOString();
  };
  if (task.scheduledStart) {
    const start = new Date(task.scheduledStart);
    const len = task.scheduledEnd ? new Date(task.scheduledEnd).getTime() - start.getTime() : 0;
    const ns = shift(task.scheduledStart)!;
    return {
      ...task,
      scheduledStart: ns,
      scheduledEnd: len ? new Date(new Date(ns).getTime() + len).toISOString() : null,
      dueAt: task.dueAt ? shift(task.dueAt) : null,
    };
  }
  const due = task.dueAt ? shift(task.dueAt) : startOfDay(day).toISOString();
  return { ...task, dueAt: due };
}

export interface ProjectProgress {
  total: number;
  done: number;
  ratio: number;
  next: Task | null;
}

export function projectProgress(project: Project, tasks: Task[]): ProjectProgress {
  const own = tasks.filter((t) => !t.deletedAt && t.projectId === project.id && !t.parentTaskId);
  const done = own.filter((t) => t.status === 'done').length;
  const open = own
    .filter((t) => t.status !== 'done')
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        (a.dueAt ?? '~').localeCompare(b.dueAt ?? '~') ||
        a.order - b.order,
    );
  return {
    total: own.length,
    done,
    ratio: own.length ? done / own.length : 0,
    next: open[0] ?? null,
  };
}

/** `[[Title]]` links inside markdown notes. */
export function extractWikiLinks(markdown: string): string[] {
  return [...markdown.matchAll(/\[\[([^\]\n]+)\]\]/g)].map((m) => m[1]!.trim());
}

export function resolveWikiLink(
  title: string,
  tasks: Task[],
  projects: Project[],
): { type: 'task'; item: Task } | { type: 'project'; item: Project } | null {
  const needle = title.toLowerCase();
  const p = projects.find((x) => !x.deletedAt && x.title.toLowerCase() === needle);
  if (p) return { type: 'project', item: p };
  const t = tasks.find((x) => !x.deletedAt && x.title.toLowerCase() === needle);
  return t ? { type: 'task', item: t } : null;
}

/** Fuzzy-ish search used by the command palette and Mul's searchTasks tool. */
export function searchTasks(tasks: Task[], query: string, limit = 20): Task[] {
  const q = query.toLowerCase().trim();
  if (!q) return [];
  const terms = q.split(/\s+/);
  return tasks
    .filter((t) => !t.deletedAt)
    .map((t) => {
      const hay = `${t.title} ${t.notes} ${t.tags.map((x) => '#' + x).join(' ')}`.toLowerCase();
      const hits = terms.filter((term) => hay.includes(term)).length;
      const titleBonus = t.title.toLowerCase().startsWith(q) ? 2 : 0;
      return { t, score: hits === terms.length ? hits + titleBonus : 0 };
    })
    .filter((x) => x.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score || (a.t.status === 'done' ? 1 : 0) - (b.t.status === 'done' ? 1 : 0),
    )
    .slice(0, limit)
    .map((x) => x.t);
}

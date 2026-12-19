/**
 * Mul's typed internal API. The model calls these by name; they validate input,
 * build changes and hand them to Autopilot. Nothing here touches storage directly
 * except through Repo reads and Autopilot writes.
 */
import {
  eventsOnDay,
  makeTask,
  moveTaskToDay,
  searchTasks as coreSearch,
  tasksOnDay,
  weekDays,
  groupToday,
  type Priority,
  type Settings,
  type Task,
} from '@heuleum/core';
import type { Repo } from '@heuleum/storage';
import { format } from 'date-fns';
import type { Autopilot, Change } from './autopilot';
import type { ToolSpec } from './runtime';

export interface TaskBrief {
  id: string;
  title: string;
  priority: Priority;
  status: Task['status'];
  due: string | null;
  start: string | null;
  end: string | null;
  estimate: number | null;
  tags: string[];
  project: string | null;
}

const hhmm = (iso: string | null) => (iso ? format(new Date(iso), 'yyyy-MM-dd HH:mm') : null);

export function brief(t: Task, projectNames: Map<string, string>): TaskBrief {
  return {
    id: t.id,
    title: t.title,
    priority: t.priority,
    status: t.status,
    due: hhmm(t.dueAt),
    start: hhmm(t.scheduledStart),
    end: hhmm(t.scheduledEnd),
    estimate: t.estimateMinutes,
    tags: t.tags,
    project: t.projectId ? (projectNames.get(t.projectId) ?? null) : null,
  };
}

function parseDate(s: unknown): Date {
  if (typeof s !== 'string') throw new Error('date must be a string');
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s)
    ? new Date(`${s}T00:00:00`)
    : new Date(s.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) throw new Error(`invalid date: ${s}`);
  return d;
}

const asPriority = (p: unknown): Priority | undefined =>
  p === 1 || p === 2 || p === 3 || p === 4 ? p : undefined;

export class MulTools {
  constructor(
    private readonly repo: Repo,
    private readonly autopilot: Autopilot,
    private readonly getSettings: () => Promise<Settings>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async projectNames() {
    return new Map((await this.repo.list('project')).map((p) => [p.id, p.title]));
  }

  private async task(id: unknown): Promise<Task> {
    if (typeof id !== 'string') throw new Error('id required');
    const t = await this.repo.get('task', id);
    if (!t || t.deletedAt) throw new Error(`task ${id} not found`);
    return t;
  }

  // ---------- reads ----------

  async getDay(args: { date?: string } = {}) {
    const day = args.date ? parseDate(args.date) : this.now();
    const [tasks, events, names] = await Promise.all([
      this.repo.list('task'),
      this.repo.list('calendarEvent'),
      this.projectNames(),
    ]);
    const isToday = format(day, 'yyyy-MM-dd') === format(this.now(), 'yyyy-MM-dd');
    const g = isToday ? groupToday(tasks, this.now()) : null;
    return {
      date: format(day, 'yyyy-MM-dd'),
      tasks: (g ? [...g.overdue, ...g.scheduled, ...g.anytime] : tasksOnDay(tasks, day)).map((t) =>
        brief(t, names),
      ),
      done: (g?.done ?? tasksOnDay(tasks, day).filter((t) => t.status === 'done')).map(
        (t) => t.title,
      ),
      events: eventsOnDay(events, day).map((e) => ({
        title: e.title,
        start: hhmm(e.start),
        end: hhmm(e.end),
        allDay: e.allDay,
      })),
    };
  }

  async getWeek(args: { date?: string } = {}) {
    const anchor = args.date ? parseDate(args.date) : this.now();
    const [tasks, events, names] = await Promise.all([
      this.repo.list('task'),
      this.repo.list('calendarEvent'),
      this.projectNames(),
    ]);
    return weekDays(anchor).map((d) => ({
      date: format(d, 'yyyy-MM-dd (EEE)'),
      tasks: tasksOnDay(tasks, d).map((t) => brief(t, names)),
      events: eventsOnDay(events, d).map((e) => ({
        title: e.title,
        start: hhmm(e.start),
        end: hhmm(e.end),
      })),
    }));
  }

  async searchTasks(args: { query: string }) {
    const names = await this.projectNames();
    const tasks = await this.repo.list('task');
    const byProject = [...names.entries()].find(
      ([, n]) => n.toLowerCase() === String(args.query).toLowerCase(),
    );
    const hits = byProject
      ? tasks.filter((t) => t.projectId === byProject[0])
      : coreSearch(tasks, String(args.query ?? ''), 30);
    return hits.map((t) => brief(t, names));
  }

  // ---------- writes (all through Autopilot) ----------

  async createTask(args: {
    title: string;
    due?: string;
    priority?: number;
    estimateMinutes?: number;
    tags?: string[];
    project?: string;
    parentTaskId?: string;
  }) {
    if (!args.title?.trim()) throw new Error('title required');
    const projects = await this.repo.list('project');
    const project = args.project
      ? projects.find((p) => p.title.toLowerCase() === args.project!.toLowerCase())
      : undefined;
    const task = makeTask(
      {
        title: args.title.trim(),
        dueAt: args.due ? parseDate(args.due).toISOString() : null,
        priority: asPriority(args.priority) ?? 4,
        estimateMinutes:
          typeof args.estimateMinutes === 'number' ? Math.round(args.estimateMinutes) : null,
        tags: Array.isArray(args.tags) ? args.tags.map(String) : [],
        projectId: project?.id ?? null,
        parentTaskId: args.parentTaskId ?? null,
        source: 'ai',
      },
      this.now(),
    );
    await this.autopilot.apply([
      {
        type: 'createTask',
        description: `Added “${task.title}”`,
        entityType: 'task',
        before: null,
        after: task,
      },
    ]);
    return { id: task.id, title: task.title };
  }

  async updateTask(args: {
    id: string;
    title?: string;
    priority?: number;
    estimateMinutes?: number;
    due?: string | null;
    tags?: string[];
  }) {
    const t = await this.task(args.id);
    const next: Task = { ...t };
    if (typeof args.title === 'string' && args.title.trim()) next.title = args.title.trim();
    if (asPriority(args.priority)) next.priority = asPriority(args.priority)!;
    if (typeof args.estimateMinutes === 'number')
      next.estimateMinutes = Math.round(args.estimateMinutes);
    if (args.due === null) next.dueAt = null;
    else if (typeof args.due === 'string') next.dueAt = parseDate(args.due).toISOString();
    if (Array.isArray(args.tags)) next.tags = args.tags.map(String);
    await this.autopilot.apply([
      {
        type: 'updateTask',
        description: `Updated “${t.title}”`,
        entityType: 'task',
        before: t,
        after: next,
      },
    ]);
    return { ok: true };
  }

  async moveTask(args: { id: string; date: string }) {
    const t = await this.task(args.id);
    const day = parseDate(args.date);
    const next = { ...moveTaskToDay(t, day) };
    if (t.scheduledByMul) {
      next.scheduledStart = null;
      next.scheduledEnd = null;
      next.scheduledByMul = false;
    }
    await this.autopilot.apply([
      {
        type: 'moveTask',
        description: `Moved “${t.title}” to ${format(day, 'EEE d MMM')}`,
        entityType: 'task',
        before: t,
        after: next,
      },
    ]);
    return { ok: true };
  }

  async scheduleBlock(args: { id: string; start: string; end: string }) {
    const t = await this.task(args.id);
    const start = parseDate(args.start);
    const end = parseDate(args.end);
    if (end <= start) throw new Error('end must be after start');
    const next: Task = {
      ...t,
      scheduledStart: start.toISOString(),
      scheduledEnd: end.toISOString(),
      scheduledByMul: true,
    };
    await this.autopilot.apply([
      {
        type: 'scheduleBlock',
        description: `Scheduled “${t.title}” ${format(start, 'HH:mm')}–${format(end, 'HH:mm')}`,
        entityType: 'task',
        before: t,
        after: next,
      },
    ]);
    return { ok: true };
  }

  async splitTask(args: { id: string; steps: { title: string; estimateMinutes?: number }[] }) {
    const parent = await this.task(args.id);
    if (!Array.isArray(args.steps) || args.steps.length === 0) throw new Error('steps required');
    const steps = args.steps.slice(0, 12).filter((s) => s?.title?.trim());
    const now = this.now();
    const changes: Change[] = steps.map((s, i) => {
      const sub = makeTask(
        {
          title: s.title.trim(),
          parentTaskId: parent.id,
          projectId: parent.projectId,
          priority: parent.priority,
          estimateMinutes:
            typeof s.estimateMinutes === 'number' ? Math.round(s.estimateMinutes) : null,
          tags: parent.tags,
          source: 'ai',
          order: now.getTime() + i,
        },
        now,
      );
      return {
        type: 'splitTask' as const,
        description: `Step for “${parent.title}”: ${sub.title}`,
        entityType: 'task' as const,
        before: null,
        after: sub,
      };
    });
    const total = steps.reduce((s, x) => s + (x.estimateMinutes ?? 0), 0);
    if (total && !parent.estimateMinutes) {
      changes.push({
        type: 'updateTask',
        description: `Estimated “${parent.title}” at ${total} min`,
        entityType: 'task',
        before: parent,
        after: { ...parent, estimateMinutes: total },
      });
    }
    await this.autopilot.apply(changes);
    return { created: steps.length };
  }

  async settings() {
    return this.getSettings();
  }

  /** Tool specs for the model (OpenAI function-calling format). */
  static specs(): ToolSpec[] {
    const fn = (
      name: string,
      description: string,
      properties: Record<string, unknown>,
      required: string[] = [],
    ): ToolSpec => ({
      type: 'function',
      function: { name, description, parameters: { type: 'object', properties, required } },
    });
    const str = { type: 'string' };
    return [
      fn('getDay', 'Tasks, done items and calendar events for one day.', {
        date: { ...str, description: 'yyyy-MM-dd, default today' },
      }),
      fn('getWeek', 'Tasks and events for the week containing date.', { date: str }),
      fn('searchTasks', 'Find tasks by words, #tag or project name.', { query: str }, ['query']),
      fn(
        'createTask',
        'Create a task.',
        {
          title: str,
          due: { ...str, description: 'yyyy-MM-dd or yyyy-MM-dd HH:mm' },
          priority: { type: 'integer', enum: [1, 2, 3, 4] },
          estimateMinutes: { type: 'integer' },
          tags: { type: 'array', items: str },
          project: str,
        },
        ['title'],
      ),
      fn(
        'updateTask',
        'Change title, priority, estimate, due date or tags.',
        {
          id: str,
          title: str,
          priority: { type: 'integer' },
          estimateMinutes: { type: 'integer' },
          due: str,
          tags: { type: 'array', items: str },
        },
        ['id'],
      ),
      fn(
        'moveTask',
        'Move a task to another day.',
        { id: str, date: { ...str, description: 'yyyy-MM-dd' } },
        ['id', 'date'],
      ),
      fn(
        'scheduleBlock',
        'Put a task on the timeline.',
        { id: str, start: { ...str, description: 'yyyy-MM-dd HH:mm' }, end: str },
        ['id', 'start', 'end'],
      ),
      fn(
        'splitTask',
        'Break a task into smaller steps (subtasks).',
        {
          id: str,
          steps: {
            type: 'array',
            items: {
              type: 'object',
              properties: { title: str, estimateMinutes: { type: 'integer' } },
              required: ['title'],
            },
          },
        },
        ['id', 'steps'],
      ),
    ];
  }

  async execute(name: string, args: Record<string, unknown>): Promise<unknown> {
    const table: Record<string, (a: never) => Promise<unknown>> = {
      getDay: (a) => this.getDay(a),
      getWeek: (a) => this.getWeek(a),
      searchTasks: (a) => this.searchTasks(a),
      createTask: (a) => this.createTask(a),
      updateTask: (a) => this.updateTask(a),
      moveTask: (a) => this.moveTask(a),
      scheduleBlock: (a) => this.scheduleBlock(a),
      splitTask: (a) => this.splitTask(a),
    };
    const f = table[name];
    if (!f) throw new Error(`unknown tool ${name}`);
    return f(args as never);
  }
}

/**
 * Mul's planning features. The model only *orders* and *estimates*; the deterministic
 * scheduler in @heuleum/core places blocks. Everything works without a model too
 * (default ordering), so autopilot never depends on the model being downloaded.
 */
import {
  eventsOnDay,
  freeBlocks,
  groupToday,
  moveTaskToDay,
  schedule,
  sortForPlanning,
  type Language,
  type Settings,
  type Task,
} from '@heuleum/core';
import type { Repo } from '@heuleum/storage';
import { endOfDay, format, isSameDay, startOfDay } from 'date-fns';
import type { Autopilot, Change } from './autopilot';
import { extractJson, type LlmRuntime } from './runtime';
import { parsePrompt, prioritizePrompt, splitPrompt, summaryPrompt } from './prompts';
import { MulTools } from './tools';

export interface PlanResult {
  scheduled: { taskId: string; title: string; start: string; end: string }[];
  unplaced: { taskId: string; title: string; reason: 'no-time' | 'deadline' }[];
  usedModel: boolean;
  batchId: string;
}

export interface DaySummary {
  taskCount: number;
  doneCount: number;
  meetingCount: number;
  overdueCount: number;
  biggestFree: { start: string; end: string } | null;
  /** Model-written sentence, when a model is available. */
  sentence: string | null;
}

export class Planner {
  constructor(
    private readonly repo: Repo,
    private readonly autopilot: Autopilot,
    private readonly getSettings: () => Promise<Settings>,
    private readonly getRuntime: () => LlmRuntime | null,
    private readonly lang: () => Language,
    private readonly now: () => Date = () => new Date(),
  ) {}

  tools() {
    return new MulTools(this.repo, this.autopilot, this.getSettings, this.now);
  }

  private async runtime(): Promise<LlmRuntime | null> {
    const rt = this.getRuntime();
    if (!rt) return null;
    try {
      return (await rt.available()) ? rt : null;
    } catch {
      return null;
    }
  }

  /** Ask the model for an order + missing estimates. Falls back to deterministic order. */
  async prioritize(
    tasks: Task[],
  ): Promise<{ ordered: Task[]; estimates: Map<string, number>; usedModel: boolean }> {
    const fallback = {
      ordered: sortForPlanning(tasks, this.now()),
      estimates: new Map<string, number>(),
      usedModel: false,
    };
    const rt = await this.runtime();
    if (!rt || tasks.length < 2) return fallback;
    try {
      const list = tasks.map((t) => ({
        id: t.id,
        title: t.title,
        priority: `P${t.priority}`,
        due: t.dueAt ? format(new Date(t.dueAt), 'yyyy-MM-dd HH:mm') : null,
        estimateMinutes: t.estimateMinutes,
      }));
      const res = await rt.chat(
        [
          { role: 'system', content: prioritizePrompt(this.lang()) },
          { role: 'user', content: JSON.stringify(list) },
        ],
        { json: true, temperature: 0.1 },
      );
      const parsed = extractJson<{ order: { id: string; estimateMinutes?: number }[] }>(
        res.content,
      );
      if (!parsed?.order?.length) return fallback;
      const byId = new Map(tasks.map((t) => [t.id, t]));
      const seen = new Set<string>();
      const ordered: Task[] = [];
      const estimates = new Map<string, number>();
      for (const o of parsed.order) {
        const t = byId.get(o.id);
        if (!t || seen.has(o.id)) continue;
        seen.add(o.id);
        ordered.push(t);
        if (!t.estimateMinutes && typeof o.estimateMinutes === 'number') {
          estimates.set(t.id, Math.min(240, Math.max(5, Math.round(o.estimateMinutes))));
        }
      }
      // Anything the model forgot keeps its deterministic position at the end.
      for (const t of fallback.ordered) if (!seen.has(t.id)) ordered.push(t);
      return { ordered, estimates, usedModel: true };
    } catch {
      return fallback;
    }
  }

  /**
   * Fill today's free time. Fixed: calendar events and blocks the user placed. Flexible: Mul's
   * earlier blocks (re-planned) and unscheduled tasks for today.
   */
  async planDay(day: Date = this.now()): Promise<PlanResult> {
    const settings = await this.getSettings();
    const [tasks, events] = await Promise.all([
      this.repo.list('task'),
      this.repo.list('calendarEvent'),
    ]);
    const open = tasks.filter((t) => !t.deletedAt && t.status !== 'done' && !t.parentTaskId);
    const today = isSameDay(day, this.now());

    const userBlocks = open.filter(
      (t) =>
        t.scheduledStart &&
        t.scheduledEnd &&
        !t.scheduledByMul &&
        isSameDay(new Date(t.scheduledStart), day),
    );
    const candidates = today
      ? (() => {
          const g = groupToday(open, this.now());
          return [...g.overdue, ...g.scheduled, ...g.anytime];
        })()
      : open.filter((t) => t.dueAt && isSameDay(new Date(t.dueAt), day));
    const flexible = candidates.filter((t) => !userBlocks.includes(t));

    const busy = [
      ...eventsOnDay(events, day)
        .filter((e) => !e.allDay)
        .map((e) => ({ start: new Date(e.start).getTime(), end: new Date(e.end).getTime() })),
      ...userBlocks.map((t) => ({
        start: new Date(t.scheduledStart!).getTime(),
        end: new Date(t.scheduledEnd!).getTime(),
      })),
    ];

    const { ordered, estimates, usedModel } = await this.prioritize(flexible);
    const eod = endOfDay(day).getTime();
    const result = schedule({
      day,
      now: this.now(),
      workdayStart: settings.workdayStart,
      workdayEnd: settings.workdayEnd,
      busy,
      bufferMinutes: settings.bufferMinutes,
      defaultEstimateMinutes: settings.defaultEstimateMinutes,
      energyWindows: settings.energyWindows,
      tasks: ordered.map((t) => {
        const due = t.dueAt ? new Date(t.dueAt).getTime() : null;
        const hasTime = t.dueAt
          ? new Date(t.dueAt).getHours() + new Date(t.dueAt).getMinutes() > 0
          : false;
        return {
          id: t.id,
          priority: t.priority,
          estimateMinutes: estimates.get(t.id) ?? t.estimateMinutes,
          deadline: due && hasTime && due <= eod && due > this.now().getTime() ? due : null,
        };
      }),
    });

    const byId = new Map(ordered.map((t) => [t.id, t]));
    const changes: Change[] = [];
    for (const p of result.placements) {
      const t = byId.get(p.taskId)!;
      const start = new Date(p.start).toISOString();
      const end = new Date(p.end).toISOString();
      if (t.scheduledStart === start && t.scheduledEnd === end) continue;
      const est = estimates.get(t.id);
      changes.push({
        type: 'scheduleBlock',
        description: `Scheduled “${t.title}” ${format(p.start, 'HH:mm')}–${format(p.end, 'HH:mm')}`,
        entityType: 'task',
        before: t,
        after: {
          ...t,
          scheduledStart: start,
          scheduledEnd: end,
          scheduledByMul: true,
          ...(est ? { estimateMinutes: est } : {}),
        },
      });
    }
    // Mul blocks that no longer fit are cleared (task stays on the list, just unscheduled).
    for (const u of result.unplaced) {
      const t = byId.get(u.taskId)!;
      if (t.scheduledByMul && t.scheduledStart) {
        changes.push({
          type: 'unscheduleBlock',
          description: `Unscheduled “${t.title}” (no room today)`,
          entityType: 'task',
          before: t,
          after: { ...t, scheduledStart: null, scheduledEnd: null, scheduledByMul: false },
        });
      }
    }
    const actions = await this.autopilot.apply(changes);
    return {
      scheduled: result.placements.map((p) => ({
        taskId: p.taskId,
        title: byId.get(p.taskId)!.title,
        start: new Date(p.start).toISOString(),
        end: new Date(p.end).toISOString(),
      })),
      unplaced: result.unplaced.map((u) => ({ ...u, title: byId.get(u.taskId)!.title })),
      usedModel,
      batchId: actions[0]?.batchId ?? '',
    };
  }

  /** Move unfinished tasks from earlier days to today (or `to`). */
  async rolloverOverdue(to: Date = this.now()): Promise<number> {
    const tasks = await this.repo.list('task');
    const g = groupToday(tasks, this.now());
    const changes: Change[] = g.overdue.map((t) => {
      const moved = moveTaskToDay(t, to);
      if (t.scheduledByMul)
        Object.assign(moved, { scheduledStart: null, scheduledEnd: null, scheduledByMul: false });
      return {
        type: 'rollover',
        description: `Rolled “${t.title}” over to ${format(to, 'EEE d MMM')}`,
        entityType: 'task',
        before: t,
        after: moved,
      };
    });
    await this.autopilot.apply(changes);
    return changes.length;
  }

  /** "Split" on a task: model proposes steps, MulTools creates subtasks. */
  async splitTask(taskId: string): Promise<number> {
    const task = await this.repo.get('task', taskId);
    if (!task) throw new Error('not found');
    const rt = await this.runtime();
    if (!rt) throw new Error('MODEL_UNAVAILABLE');
    const res = await rt.chat(
      [
        { role: 'system', content: splitPrompt(this.lang()) },
        {
          role: 'user',
          content: `${task.title}${task.notes ? `\n\nNotes:\n${task.notes.slice(0, 1500)}` : ''}`,
        },
      ],
      { json: true, temperature: 0.4 },
    );
    const parsed = extractJson<{ steps: { title: string; estimateMinutes?: number }[] }>(
      res.content,
    );
    if (!parsed?.steps?.length) throw new Error('MODEL_BAD_REPLY');
    const r = await this.tools().splitTask({ id: taskId, steps: parsed.steps });
    return r.created;
  }

  /** Fallback understanding of free text when the deterministic parser is unsure. */
  async parseWithModel(text: string) {
    const rt = await this.runtime();
    if (!rt) return null;
    const res = await rt.chat(
      [
        {
          role: 'system',
          content: parsePrompt(this.lang(), format(this.now(), 'yyyy-MM-dd (EEEE) HH:mm')),
        },
        { role: 'user', content: text },
      ],
      { json: true, temperature: 0.1 },
    );
    return extractJson<{
      tasks: {
        title: string;
        due?: string | null;
        estimateMinutes?: number | null;
        priority?: number;
        tags?: string[];
      }[];
    }>(res.content);
  }

  async daySummary(day: Date = this.now(), withSentence = false): Promise<DaySummary> {
    const settings = await this.getSettings();
    const [tasks, events] = await Promise.all([
      this.repo.list('task'),
      this.repo.list('calendarEvent'),
    ]);
    const g = groupToday(tasks, day);
    const dayEvents = eventsOnDay(events, day).filter((e) => !e.allDay);
    const busy = [
      ...dayEvents.map((e) => ({
        start: new Date(e.start).getTime(),
        end: new Date(e.end).getTime(),
      })),
      ...g.scheduled
        .filter((t) => t.scheduledStart && t.scheduledEnd)
        .map((t) => ({
          start: new Date(t.scheduledStart!).getTime(),
          end: new Date(t.scheduledEnd!).getTime(),
        })),
    ];
    const free = freeBlocks(day, busy, settings.workdayStart, settings.workdayEnd, 60)
      .filter((b) => b.end > this.now().getTime())
      .sort((a, b) => b.end - b.start - (a.end - a.start))[0];
    const summary: DaySummary = {
      taskCount: g.overdue.length + g.scheduled.length + g.anytime.length,
      doneCount: g.done.length,
      meetingCount: dayEvents.length,
      overdueCount: g.overdue.length,
      biggestFree: free
        ? { start: format(free.start, 'HH:mm'), end: format(free.end, 'HH:mm') }
        : null,
      sentence: null,
    };
    if (withSentence) {
      const rt = await this.runtime();
      if (rt) {
        try {
          const top = [...g.overdue, ...g.scheduled, ...g.anytime].slice(0, 3).map((t) => t.title);
          const res = await rt.chat(
            [
              { role: 'system', content: summaryPrompt(this.lang()) },
              { role: 'user', content: JSON.stringify({ ...summary, topTasks: top }) },
            ],
            { temperature: 0.6 },
          );
          summary.sentence = res.content.trim().split('\n')[0]?.slice(0, 200) || null;
        } catch {
          /* deterministic summary is enough */
        }
      }
    }
    return summary;
  }

  // ---------- Rituals ----------

  async morningPlan() {
    const rolled = await this.rolloverOverdue();
    const settings = await this.getSettings();
    const plan = settings.timeBlocking ? await this.planDay() : null;
    return { rolled, plan, summary: await this.daySummary(this.now(), true) };
  }

  async eveningReview() {
    const tasks = await this.repo.list('task');
    const g = groupToday(tasks, this.now());
    return {
      done: g.done.map((t) => t.title),
      leftover: [...g.overdue, ...g.scheduled].map((t) => ({ id: t.id, title: t.title })),
      journalPrompt: this.journalPrompt(),
    };
  }

  async weeklyReview() {
    const tasks = await this.repo.list('task');
    const weekAgo = startOfDay(new Date(this.now().getTime() - 7 * 86_400_000)).toISOString();
    const wins = tasks
      .filter((t) => t.status === 'done' && (t.completedAt ?? '') >= weekAgo)
      .map((t) => t.title);
    const slipped = tasks
      .filter(
        (t) =>
          !t.deletedAt &&
          t.status !== 'done' &&
          t.dueAt &&
          t.dueAt < startOfDay(this.now()).toISOString(),
      )
      .map((t) => ({ id: t.id, title: t.title }));
    return { wins, slipped };
  }

  journalPrompt(): string {
    const prompts: Record<Language, string[]> = {
      en: [
        'What flowed well today?',
        'What would make tomorrow lighter?',
        'One small thing you’re glad you did?',
      ],
      ru: [
        'Что сегодня шло легко?',
        'Что сделает завтра легче?',
        'Какая мелочь сегодня порадовала?',
      ],
      ko: [
        '오늘 무엇이 잘 흘러갔나요?',
        '내일을 가볍게 만들 한 가지는?',
        '오늘 해서 다행인 작은 일은?',
      ],
    };
    const list = prompts[this.lang()];
    return list[this.now().getDate() % list.length]!;
  }
}

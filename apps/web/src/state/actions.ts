/** User-facing operations. Views call these; they handle toasts, sounds and undo. */
import {
  baseFields,
  completeTask as coreComplete,
  makeGoal,
  makeHabit,
  makeProject,
  makeTask,
  moveTaskToDay,
  parseCapture,
  reopenTask,
  SETTINGS_ID,
  type Habit,
  type JournalEntry,
  type MulAction,
  type Settings,
  type Task,
} from '@heuleum/core';
import { i18next } from '@heuleum/i18n';
import { playDrop, toast } from '@heuleum/ui';
import { addDays, format, startOfDay } from 'date-fns';
import { getServices } from './services';
import { useApp } from './store';

const t = (k: string, o: Record<string, unknown> = {}) => i18next.t(k, o) as string;

// ---------- Settings ----------
export async function updateSettings(patch: Partial<Settings>) {
  await getServices().repo.update('settings', SETTINGS_ID, patch);
}

// ---------- Capture ----------
export interface CaptureResult {
  task: Task;
  usedMul: boolean;
}

/** Parse + save. Projects are matched by name; unknown @Project names are created. */
export async function captureTask(
  input: string,
  ignore: string[] = [],
  extra: Partial<Task> = {},
): Promise<CaptureResult | null> {
  const text = input.trim();
  if (!text) return null;
  const { repo } = getServices();
  const parsed = parseCapture(text, { ignore });
  let projectId: string | null = extra.projectId ?? null;
  if (parsed.project) {
    const projects = useApp.getState().projects;
    const found = projects.find((p) => p.title.toLowerCase() === parsed.project!.toLowerCase());
    projectId = found?.id ?? (await repo.put('project', makeProject({ title: parsed.project }))).id;
  }
  const task = await repo.put(
    'task',
    makeTask({
      title: parsed.title,
      dueAt: parsed.dueAt,
      scheduledStart: parsed.scheduledStart,
      scheduledEnd: parsed.scheduledEnd,
      estimateMinutes: parsed.estimateMinutes,
      priority: parsed.priority ?? 4,
      tags: parsed.tags,
      recurrenceRule: parsed.recurrenceRule,
      projectId,
      order: -Date.now(),
      ...extra,
      // A date typed in the text wins over the context's default (e.g. the week column).
      ...(parsed.dueAt ? { dueAt: parsed.dueAt } : {}),
    }),
  );
  toast({ message: t('capture.saved', { title: task.title }), tone: 'success' });

  // Low confidence → let Mul refine in the background (only when a model is ready).
  let usedMul = false;
  if (parsed.confidence < 0.7 && getServices().runtime()) {
    void refineWithMul(task, text);
    usedMul = true;
  }
  return { task, usedMul };
}

async function refineWithMul(task: Task, text: string) {
  try {
    const res = await getServices().planner.parseWithModel(text);
    const first = res?.tasks?.[0];
    if (!first) return;
    const { autopilot } = getServices();
    const after: Task = {
      ...task,
      title: first.title || task.title,
      dueAt: first.due ? new Date(first.due.replace(' ', 'T')).toISOString() : task.dueAt,
      estimateMinutes: first.estimateMinutes ?? task.estimateMinutes,
    };
    if (JSON.stringify(after) !== JSON.stringify(task)) {
      await autopilot.apply([
        {
          type: 'updateTask',
          description: `Understood “${after.title}”`,
          entityType: 'task',
          before: task,
          after,
        },
      ]);
    }
  } catch {
    /* parser result stands */
  }
}

// ---------- Tasks ----------
export async function toggleComplete(id: string) {
  const { repo } = getServices();
  const task = await repo.get('task', id);
  if (!task) return;
  if (task.status === 'done') {
    await repo.put('task', reopenTask(task));
    return;
  }
  const { updated, next } = coreComplete(task);
  await repo.put('task', updated);
  if (next) await repo.put('task', next);
  if (useApp.getState().settings.sounds) playDrop();
  toast({
    message: t('task.completed'),
    tone: 'success',
    action: {
      label: t('common.undo'),
      onClick: async () => {
        await repo.put('task', reopenTask(updated));
        if (next) await repo.remove('task', next.id);
      },
    },
  });
}

export async function updateTask(id: string, patch: Partial<Task>) {
  await getServices().repo.update('task', id, patch);
}

export async function deleteTasks(ids: string[]) {
  const { repo } = getServices();
  for (const id of ids) await repo.remove('task', id);
  useApp.getState().set({ selected: [], detailTaskId: null });
  toast({
    message: t('task.deleted'),
    action: {
      label: t('common.undo'),
      onClick: () => ids.forEach((id) => void repo.restore('task', id)),
    },
  });
}

export async function moveTasksToDay(ids: string[], day: Date) {
  const { repo } = getServices();
  for (const id of ids) {
    const task = await repo.get('task', id);
    if (task) await repo.put('task', { ...moveTaskToDay(task, day), scheduledByMul: false });
  }
}

export const moveToToday = (ids: string[]) => moveTasksToDay(ids, startOfDay(new Date()));
export const moveToTomorrow = (ids: string[]) =>
  moveTasksToDay(ids, addDays(startOfDay(new Date()), 1));

export async function addSubtask(parent: Task, title: string) {
  if (!title.trim()) return;
  await getServices().repo.put(
    'task',
    makeTask({
      title: title.trim(),
      parentTaskId: parent.id,
      projectId: parent.projectId,
      priority: parent.priority,
    }),
  );
}

export async function reorderTasks(orderedIds: string[]) {
  const { repo } = getServices();
  const tasks = useApp.getState().tasks;
  const base = Math.min(...tasks.map((x) => x.order), 0) - orderedIds.length - 1;
  await repo.putMany(
    'task',
    orderedIds
      .map((id, i) => {
        const task = tasks.find((x) => x.id === id);
        return task && task.order !== base + i ? { ...task, order: base + i } : null;
      })
      .filter((x): x is Task => !!x),
  );
}

export async function scheduleTask(id: string, start: Date, end: Date) {
  await updateTask(id, {
    scheduledStart: start.toISOString(),
    scheduledEnd: end.toISOString(),
    scheduledByMul: false,
    dueAt: start.toISOString(),
  });
}

export async function unscheduleTask(id: string) {
  await updateTask(id, { scheduledStart: null, scheduledEnd: null, scheduledByMul: false });
}

// ---------- Projects & goals ----------
export async function createProject(title: string, goalId: string | null = null) {
  if (!title.trim()) return null;
  return getServices().repo.put(
    'project',
    makeProject({ title: title.trim(), goalId, color: pickColor() }),
  );
}

export async function createGoal(title: string) {
  if (!title.trim()) return null;
  return getServices().repo.put('goal', makeGoal({ title: title.trim() }));
}

const PALETTE = ['#FF0257', '#3ED6A8', '#7C6CFF', '#FFB020', '#2EB8FF', '#FF7AB6', '#9BE15D'];
const pickColor = () => PALETTE[Math.floor(Math.random() * PALETTE.length)]!;

// ---------- Habits & journal ----------
export async function createHabit(title: string) {
  if (!title.trim()) return;
  await getServices().repo.put('habit', makeHabit({ title: title.trim() }));
}

export async function toggleHabit(habit: Habit, date = new Date()) {
  const d = format(date, 'yyyy-MM-dd');
  const log = habit.log.includes(d) ? habit.log.filter((x) => x !== d) : [...habit.log, d];
  await getServices().repo.update('habit', habit.id, { log });
  if (!habit.log.includes(d) && useApp.getState().settings.sounds) playDrop(0.15);
}

export async function saveJournal(date: string, patch: Partial<JournalEntry>) {
  const { repo } = getServices();
  const existing = useApp.getState().journal.find((j) => j.date === date);
  if (existing) await repo.update('journal', existing.id, patch);
  else await repo.put('journal', { ...baseFields(), date, body: '', mood: null, ...patch });
}

// ---------- Mul ----------
export async function planDay() {
  const { planner, autopilot } = getServices();
  const plan = await planner.planDay();
  if (autopilot.level === 'off') return plan;
  const n = plan.scheduled.length;
  toast({
    tone: 'mul',
    message: [
      t('today.planned', { count: n }),
      plan.unplaced.length ? t('today.unplaced', { count: plan.unplaced.length }) : '',
    ]
      .filter(Boolean)
      .join(' · '),
    action: plan.batchId
      ? { label: t('common.undo'), onClick: () => void autopilot.undoBatch(plan.batchId) }
      : undefined,
  });
  return plan;
}

export async function splitWithMul(taskId: string) {
  const { planner } = getServices();
  const id = toast({ tone: 'mul', message: t('task.splitting'), duration: 0 });
  try {
    const n = await planner.splitTask(taskId);
    toast({ tone: 'mul', message: t('task.splitDone', { count: n }) });
  } catch (e) {
    const msg =
      e instanceof Error && e.message === 'MODEL_UNAVAILABLE' ? t('mul.noModel') : t('mul.error');
    toast({ tone: 'error', message: msg });
  } finally {
    const { dismissToast } = await import('@heuleum/ui');
    dismissToast(id);
  }
}

export async function rolloverOverdue() {
  const n = await getServices().planner.rolloverOverdue();
  if (n) toast({ tone: 'mul', message: t('mul.rolled', { count: n }) });
  return n;
}

export async function undoMulAction(a: MulAction) {
  await getServices().autopilot.undo(a.id);
}

export async function undoAllMulToday() {
  const n = await getServices().autopilot.undoAllToday();
  toast({ tone: 'mul', message: t('mul.undoneCount', { count: n }) });
}

/** One toast per autopilot batch, with Undo. */
export function bindMulToasts() {
  const { autopilot } = getServices();
  const shown = new Set<string>();
  return autopilot.onAction((a) => {
    if (shown.has(a.batchId)) return;
    shown.add(a.batchId);
    // planDay / rollover show their own summary toasts
    if (a.type === 'scheduleBlock' || a.type === 'unscheduleBlock' || a.type === 'rollover') return;
    setTimeout(() => {
      toast({
        tone: 'mul',
        message: a.description,
        action: { label: t('common.undo'), onClick: () => void autopilot.undoBatch(a.batchId) },
      });
    }, 0);
  });
}

// ---------- Export ----------
export async function exportJson() {
  const s = useApp.getState();
  const data = {
    exportedAt: new Date().toISOString(),
    tasks: s.tasks,
    projects: s.projects,
    goals: s.goals,
    tags: s.tags,
    habits: s.habits,
    journal: s.journal,
    focusSessions: s.focusSessions,
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `heuleum-export-${format(new Date(), 'yyyy-MM-dd')}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export async function seedSamples() {
  const { repo } = getServices();
  const today = startOfDay(new Date());
  await repo.putMany('task', [
    makeTask({
      title: t('onboarding.sample1'),
      priority: 2,
      dueAt: today.toISOString(),
      order: -3,
    }),
    makeTask({
      title: t('onboarding.sample2'),
      priority: 3,
      dueAt: today.toISOString(),
      order: -2,
    }),
    makeTask({ title: t('onboarding.sample3'), priority: 4, order: -1 }),
  ]);
}

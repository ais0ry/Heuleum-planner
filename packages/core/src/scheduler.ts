/**
 * Deterministic scheduler. Mul decides *what matters and in which order*; this module decides
 * *where it fits*. Pure functions, no I/O, fully unit-tested.
 */
import type { Priority, Task } from './model';

export interface Interval {
  start: number; // epoch ms
  end: number;
}

export interface SchedulerTask {
  id: string;
  estimateMinutes: number | null;
  priority: Priority;
  /** Latest allowed end (epoch ms), e.g. a deadline today. */
  deadline?: number | null;
}

export interface ScheduleInput {
  /** Any moment of the day to plan, local time. */
  day: Date;
  /** Current time; nothing is placed before it. */
  now: Date;
  workdayStart: string; // "HH:mm"
  workdayEnd: string;
  /** Fixed commitments: calendar events and blocks the user placed manually. */
  busy: Interval[];
  /** Tasks in the order they should be considered (most important first). */
  tasks: SchedulerTask[];
  bufferMinutes: number;
  defaultEstimateMinutes: number;
  /** High-priority tasks (P1/P2) try these windows first. */
  energyWindows?: { start: string; end: string }[];
  /** Round block starts up to this many minutes (default 5). */
  granularityMinutes?: number;
}

export interface Placement {
  taskId: string;
  start: number;
  end: number;
}

export interface Unplaced {
  taskId: string;
  reason: 'no-time' | 'deadline';
}

export interface ScheduleResult {
  placements: Placement[];
  unplaced: Unplaced[];
  /** Free intervals left after placement. */
  free: Interval[];
}

const MIN = 60_000;

export function atTime(day: Date, hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(day);
  d.setHours(h ?? 0, m ?? 0, 0, 0);
  return d.getTime();
}

/** Merge overlapping/adjacent intervals. */
export function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = list.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const i of sorted) {
    const last = out[out.length - 1];
    if (last && i.start <= last.end) last.end = Math.max(last.end, i.end);
    else out.push({ ...i });
  }
  return out;
}

/** window minus busy → free intervals */
export function subtractIntervals(window: Interval, busy: Interval[]): Interval[] {
  const free: Interval[] = [];
  let cursor = window.start;
  for (const b of mergeIntervals(busy)) {
    if (b.end <= cursor) continue;
    if (b.start >= window.end) break;
    if (b.start > cursor) free.push({ start: cursor, end: Math.min(b.start, window.end) });
    cursor = Math.max(cursor, b.end);
    if (cursor >= window.end) break;
  }
  if (cursor < window.end) free.push({ start: cursor, end: window.end });
  return free;
}

function roundUp(ms: number, minutes: number): number {
  const step = minutes * MIN;
  return Math.ceil(ms / step) * step;
}

function findSlot(
  free: Interval[],
  durationMs: number,
  granularity: number,
  within?: Interval[],
  deadline?: number | null,
): Interval | null {
  const candidates = within
    ? free.flatMap((f) =>
        within
          .map((w) => ({ start: Math.max(f.start, w.start), end: Math.min(f.end, w.end) }))
          .filter((i) => i.end > i.start),
      )
    : free;
  for (const f of candidates.sort((a, b) => a.start - b.start)) {
    const start = roundUp(f.start, granularity);
    const end = start + durationMs;
    if (end <= f.end && (deadline == null || end <= deadline)) return { start, end };
  }
  return null;
}

export function schedule(input: ScheduleInput): ScheduleResult {
  const granularity = input.granularityMinutes ?? 5;
  const buffer = input.bufferMinutes * MIN;
  const dayStart = atTime(input.day, input.workdayStart);
  const dayEnd = atTime(input.day, input.workdayEnd);
  const window: Interval = { start: Math.max(dayStart, input.now.getTime()), end: dayEnd };

  const padded = input.busy.map((b) => ({ start: b.start - buffer, end: b.end + buffer }));
  let free = window.end > window.start ? subtractIntervals(window, padded) : [];
  const energy = (input.energyWindows ?? []).map((w) => ({
    start: atTime(input.day, w.start),
    end: atTime(input.day, w.end),
  }));

  const placements: Placement[] = [];
  const unplaced: Unplaced[] = [];

  for (const t of input.tasks) {
    const duration = Math.max(5, t.estimateMinutes ?? input.defaultEstimateMinutes) * MIN;
    let slot: Interval | null = null;
    if (t.priority <= 2 && energy.length)
      slot = findSlot(free, duration, granularity, energy, t.deadline);
    slot ??= findSlot(free, duration, granularity, undefined, t.deadline);

    if (!slot) {
      const fitsIgnoringDeadline = t.deadline != null && findSlot(free, duration, granularity);
      unplaced.push({ taskId: t.id, reason: fitsIgnoringDeadline ? 'deadline' : 'no-time' });
      continue;
    }
    placements.push({ taskId: t.id, start: slot.start, end: slot.end });
    free = subtractIntervals(window, [
      ...padded,
      ...placements.map((p) => ({ start: p.start, end: p.end + buffer })),
    ]);
  }

  return { placements, unplaced, free };
}

/** Default "what matters first" ordering, used when Mul is off or unsure. */
export function sortForPlanning(tasks: Task[], now: Date): Task[] {
  const nowMs = now.getTime();
  const score = (t: Task) => {
    const due = t.dueAt ? new Date(t.dueAt).getTime() : Infinity;
    const overdue = due < nowMs ? 0 : 1;
    return [overdue, t.priority, due, t.order] as const;
  };
  return [...tasks].sort((a, b) => {
    const sa = score(a);
    const sb = score(b);
    for (let i = 0; i < sa.length; i++) {
      if (sa[i]! !== sb[i]!) return (sa[i]! as number) - (sb[i]! as number);
    }
    return 0;
  });
}

export interface DayLoad {
  plannedMinutes: number;
  capacityMinutes: number;
  ratio: number;
}

/** Estimated hours of tasks vs. free hours (workday minus events). Used by the Week view. */
export function dayLoad(
  day: Date,
  tasks: Pick<Task, 'estimateMinutes' | 'status'>[],
  events: Interval[],
  workdayStart: string,
  workdayEnd: string,
  defaultEstimate: number,
): DayLoad {
  const window = { start: atTime(day, workdayStart), end: atTime(day, workdayEnd) };
  const free = subtractIntervals(window, events);
  const capacityMinutes = Math.round(free.reduce((s, i) => s + (i.end - i.start), 0) / MIN);
  const plannedMinutes = tasks
    .filter((t) => t.status !== 'done')
    .reduce((s, t) => s + (t.estimateMinutes ?? defaultEstimate), 0);
  return {
    plannedMinutes,
    capacityMinutes,
    ratio: capacityMinutes ? plannedMinutes / capacityMinutes : plannedMinutes ? 2 : 0,
  };
}

/** Free blocks of at least `minMinutes` — used by Mul's day summary ("free 14:00–16:00"). */
export function freeBlocks(
  day: Date,
  busy: Interval[],
  workdayStart: string,
  workdayEnd: string,
  minMinutes = 60,
): Interval[] {
  const window = { start: atTime(day, workdayStart), end: atTime(day, workdayEnd) };
  return subtractIntervals(window, busy).filter((i) => i.end - i.start >= minMinutes * MIN);
}

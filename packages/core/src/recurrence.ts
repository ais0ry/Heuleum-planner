import * as rrulePkg from 'rrule';
import type { RRule as RRuleClass } from 'rrule';
import type { Task } from './model';
import { baseFields } from './model';
import { AFTER_COMPLETION } from './parser/recurrence-phrases';

// rrule ships CJS + ESM with differing shapes (Node vs bundler); normalise.
type RRuleCtor = typeof RRuleClass;
const rruleMod = rrulePkg as unknown as { RRule?: RRuleCtor; default?: { RRule: RRuleCtor } };
const RRule = (rruleMod.RRule ?? rruleMod.default?.RRule) as RRuleCtor;

/**
 * rrule.js computes in UTC. We want "every Monday at 19:00 local", so we shift local wall-clock
 * time into a fake-UTC date, compute, and shift back.
 */
const toFakeUtc = (d: Date) =>
  new Date(
    Date.UTC(
      d.getFullYear(),
      d.getMonth(),
      d.getDate(),
      d.getHours(),
      d.getMinutes(),
      d.getSeconds(),
    ),
  );
const fromFakeUtc = (d: Date) =>
  new Date(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds(),
  );

export function isAfterCompletion(rule: string): boolean {
  return rule.includes(AFTER_COMPLETION);
}

function cleanRule(rule: string): string {
  return rule
    .replace(/^RRULE:/i, '')
    .split(';')
    .filter((p) => p && !p.startsWith('X-'))
    .join(';');
}

/** Next occurrence strictly after `after`, anchored at `dtstart`. */
export function nextOccurrence(rule: string, after: Date, dtstart: Date): Date | null {
  const options = RRule.parseString(cleanRule(rule));
  const r = new RRule({ ...options, dtstart: toFakeUtc(dtstart) });
  const next = r.after(toFakeUtc(after), false);
  return next ? fromFakeUtc(next) : null;
}

/** Human-friendly description in English (UI localises the common cases itself). */
export function describeRule(rule: string): string {
  try {
    const text = RRule.fromString(cleanRule(rule)).toText();
    return isAfterCompletion(rule) ? `${text} after completion` : text;
  } catch {
    return rule;
  }
}

/**
 * When a recurring task is completed, produce the next instance (a fresh task, status todo).
 * - Normal rules advance from the previous due date (so a missed weekly task stays on Mondays).
 * - "after completion" rules advance from the completion moment.
 */
export function nextRecurringInstance(task: Task, completedAt: Date): Task | null {
  if (!task.recurrenceRule) return null;
  const anchor = task.dueAt ? new Date(task.dueAt) : completedAt;
  let next: Date | null;
  if (isAfterCompletion(task.recurrenceRule)) {
    // Keep the original time of day, move the date forward by the interval.
    const opts = RRule.parseString(cleanRule(task.recurrenceRule));
    const interval = opts.interval ?? 1;
    const d = new Date(completedAt);
    d.setHours(anchor.getHours(), anchor.getMinutes(), 0, 0);
    if (opts.freq === RRule.DAILY) d.setDate(d.getDate() + interval);
    else if (opts.freq === RRule.WEEKLY) d.setDate(d.getDate() + 7 * interval);
    else if (opts.freq === RRule.MONTHLY) d.setMonth(d.getMonth() + interval);
    else d.setFullYear(d.getFullYear() + interval);
    next = d;
  } else {
    const after = completedAt > anchor ? completedAt : anchor;
    next = nextOccurrence(task.recurrenceRule, after, anchor);
  }
  if (!next) return null;

  const shift = next.getTime() - anchor.getTime();
  const moveIso = (iso: string | null) =>
    iso ? new Date(new Date(iso).getTime() + shift).toISOString() : null;
  return {
    ...task,
    ...baseFields(completedAt),
    status: 'todo',
    completedAt: null,
    dueAt: next.toISOString(),
    scheduledStart: moveIso(task.scheduledStart),
    scheduledEnd: moveIso(task.scheduledEnd),
    checklist: task.checklist.map((c) => ({ ...c, done: false })),
  };
}

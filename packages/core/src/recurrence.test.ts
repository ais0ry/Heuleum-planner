import { describe, expect, it } from 'vitest';
import { makeTask } from './model';
import { nextOccurrence, nextRecurringInstance } from './recurrence';
import { completeTask } from './tasks';

describe('recurrence', () => {
  it('finds the next weekly occurrence in local time', () => {
    const start = new Date(2026, 11, 14, 19, 0); // Monday 19:00
    const next = nextOccurrence('FREQ=WEEKLY;BYDAY=MO', new Date(2026, 11, 19, 10), start)!;
    expect([next.getDate(), next.getHours(), next.getDay()]).toEqual([21, 19, 1]);
  });

  it('advances from due date for normal rules', () => {
    const due = new Date(2026, 11, 14, 8, 0);
    const t = makeTask({
      title: 'Stand-up',
      dueAt: due.toISOString(),
      recurrenceRule: 'FREQ=DAILY',
    });
    const next = nextRecurringInstance(t, new Date(2026, 11, 14, 9))!;
    expect(new Date(next.dueAt!).getDate()).toBe(15);
    expect(next.status).toBe('todo');
    expect(next.id).not.toBe(t.id);
  });

  it('advances from completion for "after completion" rules', () => {
    const due = new Date(2026, 11, 10, 18, 0);
    const t = makeTask({
      title: 'Clean desk',
      dueAt: due.toISOString(),
      recurrenceRule: 'FREQ=DAILY;INTERVAL=3;X-HEULEUM-FROM=COMPLETION',
      checklist: [{ id: 'a', text: 'wipe', done: true }],
    });
    const { updated, next } = completeTask(t, new Date(2026, 11, 19, 12));
    expect(updated.status).toBe('done');
    const d = new Date(next!.dueAt!);
    expect([d.getDate(), d.getHours()]).toEqual([22, 18]);
    expect(next!.checklist[0]!.done).toBe(false);
  });

  it('returns no next instance for one-off tasks', () => {
    expect(completeTask(makeTask({ title: 'once' })).next).toBeNull();
  });
});

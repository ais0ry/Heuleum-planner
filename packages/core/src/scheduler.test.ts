import { describe, expect, it } from 'vitest';
import {
  dayLoad,
  freeBlocks,
  mergeIntervals,
  schedule,
  sortForPlanning,
  subtractIntervals,
} from './scheduler';
import { makeTask } from './model';

const day = new Date(2026, 11, 21); // Monday
const at = (h: number, m = 0) => new Date(2026, 11, 21, h, m).getTime();
const hm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const base = {
  day,
  now: new Date(2026, 11, 21, 8, 0),
  workdayStart: '09:00',
  workdayEnd: '18:00',
  bufferMinutes: 0,
  defaultEstimateMinutes: 30,
};

describe('interval math', () => {
  it('merges overlaps', () => {
    expect(
      mergeIntervals([
        { start: 1, end: 5 },
        { start: 3, end: 8 },
        { start: 10, end: 12 },
      ]),
    ).toEqual([
      { start: 1, end: 8 },
      { start: 10, end: 12 },
    ]);
  });
  it('subtracts busy time', () => {
    expect(
      subtractIntervals({ start: 0, end: 10 }, [
        { start: 2, end: 4 },
        { start: 8, end: 12 },
      ]),
    ).toEqual([
      { start: 0, end: 2 },
      { start: 4, end: 8 },
    ]);
  });
});

describe('schedule', () => {
  it('fills free time around fixed events in order', () => {
    const r = schedule({
      ...base,
      busy: [
        { start: at(9), end: at(10) },
        { start: at(11), end: at(12) },
      ],
      tasks: [
        { id: 'a', estimateMinutes: 60, priority: 3 },
        { id: 'b', estimateMinutes: 90, priority: 3 },
        { id: 'c', estimateMinutes: 30, priority: 3 },
      ],
    });
    expect(r.placements.map((p) => [p.taskId, hm(p.start), hm(p.end)])).toEqual([
      ['a', '10:00', '11:00'],
      ['b', '12:00', '13:30'],
      ['c', '13:30', '14:00'],
    ]);
    expect(r.unplaced).toEqual([]);
  });

  it('respects buffers', () => {
    const r = schedule({
      ...base,
      bufferMinutes: 10,
      busy: [{ start: at(9), end: at(10) }],
      tasks: [
        { id: 'a', estimateMinutes: 30, priority: 3 },
        { id: 'b', estimateMinutes: 30, priority: 3 },
      ],
    });
    expect(r.placements.map((p) => hm(p.start))).toEqual(['10:10', '10:50']);
  });

  it('never schedules in the past', () => {
    const r = schedule({
      ...base,
      now: new Date(2026, 11, 21, 13, 7),
      busy: [],
      tasks: [{ id: 'a', estimateMinutes: 30, priority: 3 }],
    });
    expect(hm(r.placements[0]!.start)).toBe('13:10');
  });

  it('puts high-priority work into energy windows', () => {
    const r = schedule({
      ...base,
      busy: [],
      energyWindows: [{ start: '15:00', end: '17:00' }],
      tasks: [
        { id: 'low', estimateMinutes: 60, priority: 4 },
        { id: 'high', estimateMinutes: 60, priority: 1 },
      ],
    });
    const byId = Object.fromEntries(r.placements.map((p) => [p.taskId, hm(p.start)]));
    expect(byId).toEqual({ low: '09:00', high: '15:00' });
  });

  it('reports tasks that do not fit and deadline misses', () => {
    const r = schedule({
      ...base,
      workdayEnd: '10:00',
      busy: [],
      tasks: [
        { id: 'fits', estimateMinutes: 30, priority: 3 },
        { id: 'deadline', estimateMinutes: 30, priority: 3, deadline: at(9, 15) },
        { id: 'huge', estimateMinutes: 120, priority: 3 },
      ],
    });
    expect(r.placements.map((p) => p.taskId)).toEqual(['fits']);
    expect(r.unplaced).toEqual([
      { taskId: 'deadline', reason: 'deadline' },
      { taskId: 'huge', reason: 'no-time' },
    ]);
  });
});

describe('helpers', () => {
  it('computes day load', () => {
    const load = dayLoad(
      day,
      [
        { estimateMinutes: 120, status: 'todo' },
        { estimateMinutes: null, status: 'todo' },
        { estimateMinutes: 60, status: 'done' },
      ],
      [{ start: at(9), end: at(12) }],
      '09:00',
      '18:00',
      30,
    );
    expect(load).toEqual({ plannedMinutes: 150, capacityMinutes: 360, ratio: 150 / 360 });
  });
  it('finds free blocks of at least an hour', () => {
    const blocks = freeBlocks(
      day,
      [
        { start: at(9), end: at(14) },
        { start: at(16), end: at(16, 30) },
        { start: at(17), end: at(18) },
      ],
      '09:00',
      '18:00',
    );
    expect(blocks.map((b) => [hm(b.start), hm(b.end)])).toEqual([['14:00', '16:00']]);
  });
  it('sorts overdue first, then priority', () => {
    const now = new Date(2026, 11, 21, 9);
    const a = makeTask({ title: 'a', priority: 1 });
    const b = makeTask({ title: 'b', priority: 3, dueAt: new Date(2026, 11, 20).toISOString() });
    const c = makeTask({ title: 'c', priority: 2 });
    expect(sortForPlanning([a, c, b], now).map((t) => t.title)).toEqual(['b', 'a', 'c']);
  });
});

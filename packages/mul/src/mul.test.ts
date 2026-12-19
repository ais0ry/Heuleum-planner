import { describe, expect, it } from 'vitest';
import {
  baseFields,
  defaultSettings,
  makeTask,
  type CalendarEvent,
  type Task,
} from '@heuleum/core';
import { MemoryStorage, Repo } from '@heuleum/storage';
import { Autopilot, MulGuardError } from './autopilot';
import { Planner } from './planner';
import { runAgent } from './agent';
import { extractJson, OpenAiCompatRuntime, type ChatResult, type LlmRuntime } from './runtime';
import { MulTools } from './tools';

const NOW = new Date(2026, 11, 21, 8, 30); // Monday 08:30

class FakeRuntime implements LlmRuntime {
  id = 'fake';
  calls: unknown[] = [];
  constructor(private replies: ChatResult[]) {}
  async available() {
    return true;
  }
  async chat(messages: unknown) {
    this.calls.push(messages);
    return this.replies.shift() ?? { content: '', toolCalls: [] };
  }
}

function setup(runtime: LlmRuntime | null = null, level: 'full' | 'suggest' | 'off' = 'full') {
  const repo = new Repo(new MemoryStorage(), 'dev', () => NOW);
  const settings = {
    ...defaultSettings(NOW),
    timeBlocking: true,
    bufferMinutes: 0,
    energyWindows: [],
  };
  const autopilot = new Autopilot(repo, level, () => NOW);
  const planner = new Planner(
    repo,
    autopilot,
    async () => settings,
    () => runtime,
    () => 'en',
    () => NOW,
  );
  return { repo, autopilot, planner, settings };
}

const event = (title: string, h1: number, h2: number, createdByHeuleum = false): CalendarEvent => ({
  ...baseFields(NOW),
  accountId: 'a',
  provider: 'google',
  externalId: title,
  calendarId: 'c',
  title,
  start: new Date(2026, 11, 21, h1).toISOString(),
  end: new Date(2026, 11, 21, h2).toISOString(),
  allDay: false,
  readOnly: false,
  createdByHeuleum,
});

describe('Planner.planDay', () => {
  it('fills free time around events, logs every change and can undo the batch', async () => {
    const { repo, planner, autopilot } = setup();
    await repo.put('calendarEvent', event('Lecture', 9, 11));
    const a = await repo.put(
      'task',
      makeTask(
        {
          title: 'Essay',
          priority: 1,
          estimateMinutes: 60,
          dueAt: new Date(2026, 11, 21).toISOString(),
        },
        NOW,
      ),
    );
    const b = await repo.put(
      'task',
      makeTask({ title: 'Email', priority: 3, estimateMinutes: 15 }, NOW),
    );

    const plan = await planner.planDay();
    expect(plan.usedModel).toBe(false);
    const ta = (await repo.get('task', a.id)) as Task;
    const tb = (await repo.get('task', b.id)) as Task;
    expect(new Date(ta.scheduledStart!).getHours()).toBe(11);
    expect(new Date(tb.scheduledStart!).getHours()).toBe(12);
    expect(ta.scheduledByMul).toBe(true);

    const log = await autopilot.activity();
    expect(log).toHaveLength(2);
    expect(log.every((x) => x.batchId === plan.batchId)).toBe(true);

    await autopilot.undoBatch(plan.batchId);
    expect((await repo.get('task', a.id))!.scheduledStart).toBeNull();
    expect((await autopilot.activity()).every((x) => x.undone)).toBe(true);
  });

  it('keeps blocks the user placed and uses the model order + estimates when available', async () => {
    const rt = new FakeRuntime([]);
    const { repo, planner } = setup(rt);
    const fixed = await repo.put(
      'task',
      makeTask(
        {
          title: 'Gym',
          scheduledStart: new Date(2026, 11, 21, 9).toISOString(),
          scheduledEnd: new Date(2026, 11, 21, 10).toISOString(),
        },
        NOW,
      ),
    );
    const x = await repo.put('task', makeTask({ title: 'X', priority: 1 }, NOW));
    const y = await repo.put('task', makeTask({ title: 'Y', priority: 4 }, NOW));
    rt['replies'].push({
      content: JSON.stringify({ order: [{ id: y.id, estimateMinutes: 45 }, { id: x.id }] }),
      toolCalls: [],
    });

    const plan = await planner.planDay();
    expect(plan.usedModel).toBe(true);
    expect(plan.scheduled.map((s) => s.title)).toEqual(['Y', 'X']);
    const ty = (await repo.get('task', y.id)) as Task;
    expect(ty.estimateMinutes).toBe(45);
    expect(new Date(ty.scheduledStart!).getHours()).toBe(10);
    expect((await repo.get('task', fixed.id))!.scheduledByMul).toBeFalsy();
  });

  it('suggest mode proposes instead of applying', async () => {
    const { repo, planner, autopilot } = setup(null, 'suggest');
    const t = await repo.put('task', makeTask({ title: 'T' }, NOW));
    await planner.planDay();
    expect((await repo.get('task', t.id))!.scheduledStart).toBeNull();
    expect(autopilot.proposals).toHaveLength(1);
    await autopilot.accept(autopilot.proposals[0]!.id);
    expect((await repo.get('task', t.id))!.scheduledStart).not.toBeNull();
  });
});

describe('Autopilot guards and undo', () => {
  it('refuses deletes and edits to calendar events it did not create', async () => {
    const { repo, autopilot } = setup();
    const t = await repo.put('task', makeTask({ title: 'T' }, NOW));
    await expect(
      autopilot.apply([
        {
          type: 'updateTask',
          description: 'x',
          entityType: 'task',
          before: t,
          after: { ...t, deletedAt: NOW.toISOString() },
        },
      ]),
    ).rejects.toBeInstanceOf(MulGuardError);
    const ev = await repo.put('calendarEvent', event('Meeting', 13, 14));
    await expect(
      autopilot.apply([
        {
          type: 'updateTask',
          description: 'x',
          entityType: 'calendarEvent',
          before: ev,
          after: { ...ev, title: 'moved' },
        },
      ]),
    ).rejects.toBeInstanceOf(MulGuardError);
    const own = await repo.put('calendarEvent', event('Block', 15, 16, true));
    await expect(
      autopilot.apply([
        {
          type: 'scheduleBlock',
          description: 'x',
          entityType: 'calendarEvent',
          before: own,
          after: { ...own, title: 'ok' },
        },
      ]),
    ).resolves.toHaveLength(1);
  });

  it('undo keeps edits the user made after Mul', async () => {
    const { repo, autopilot } = setup();
    const t = await repo.put('task', makeTask({ title: 'T', priority: 4 }, NOW));
    const [action] = await autopilot.apply([
      {
        type: 'updateTask',
        description: 'x',
        entityType: 'task',
        before: t,
        after: { ...t, priority: 1, estimateMinutes: 30 },
      },
    ]);
    await repo.update('task', t.id, { estimateMinutes: 50 });
    await autopilot.undo(action!.id);
    const now = (await repo.get('task', t.id))!;
    expect(now.priority).toBe(4);
    expect(now.estimateMinutes).toBe(50);
  });

  it('rolls overdue tasks over to today, undoable all at once', async () => {
    const { repo, planner, autopilot } = setup();
    const t = await repo.put(
      'task',
      makeTask({ title: 'Old', dueAt: new Date(2026, 11, 18).toISOString() }, NOW),
    );
    expect(await planner.rolloverOverdue()).toBe(1);
    expect(new Date((await repo.get('task', t.id))!.dueAt!).getDate()).toBe(21);
    expect(await autopilot.undoAllToday()).toBe(1);
    expect(new Date((await repo.get('task', t.id))!.dueAt!).getDate()).toBe(18);
  });
});

describe('split, summary and agent', () => {
  it('splits a task into subtasks via the model', async () => {
    const rt = new FakeRuntime([
      {
        content:
          '```json\n{"steps":[{"title":"Outline","estimateMinutes":20},{"title":"Draft intro","estimateMinutes":40}]}\n```',
        toolCalls: [],
      },
    ]);
    const { repo, planner } = setup(rt);
    const t = await repo.put('task', makeTask({ title: 'Write essay' }, NOW));
    expect(await planner.splitTask(t.id)).toBe(2);
    const subs = (await repo.list('task')).filter((x) => x.parentTaskId === t.id);
    expect(subs.map((s) => s.title)).toEqual(['Outline', 'Draft intro']);
    expect((await repo.get('task', t.id))!.estimateMinutes).toBe(60);
  });

  it('summarises the day deterministically', async () => {
    const { repo, planner } = setup();
    await repo.put('calendarEvent', event('Standup', 9, 10));
    await repo.put('calendarEvent', event('Lunch', 12, 13));
    await repo.put('task', makeTask({ title: 'A' }, NOW));
    const s = await planner.daySummary();
    expect(s).toMatchObject({
      taskCount: 1,
      meetingCount: 2,
      biggestFree: { start: '13:00', end: '18:00' },
    });
  });

  it('runs a tool-calling loop', async () => {
    const rt = new FakeRuntime([
      {
        content: '',
        toolCalls: [
          {
            id: '1',
            type: 'function',
            function: {
              name: 'createTask',
              arguments: '{"title":"Buy flowers","due":"2026-12-22"}',
            },
          },
        ],
      },
      { content: 'Added “Buy flowers” for tomorrow.', toolCalls: [] },
    ]);
    const { repo, autopilot, settings } = setup(rt);
    const tools = new MulTools(
      repo,
      autopilot,
      async () => settings,
      () => NOW,
    );
    const events: string[] = [];
    const { reply } = await runAgent({
      runtime: rt,
      tools,
      lang: 'en',
      history: [],
      input: 'remind me to buy flowers tomorrow',
      now: NOW,
      onEvent: (e) => events.push(e.kind),
    });
    expect(reply).toContain('Buy flowers');
    expect((await repo.list('task'))[0]!.source).toBe('ai');
    expect(events).toEqual(['tool', 'token', 'done']);
  });
});

describe('runtime helpers', () => {
  it('extracts JSON from chatty replies', () => {
    expect(extractJson<{ a: number }>('Sure! {"a": 1} hope that helps')).toEqual({ a: 1 });
    expect(extractJson('nothing here')).toBeNull();
  });
  it('refuses non-local model endpoints', () => {
    expect(() => new OpenAiCompatRuntime('x', 'https://api.example.com/v1', 'm')).toThrow();
    expect(() => new OpenAiCompatRuntime('x', 'http://127.0.0.1:11434/v1', 'm')).not.toThrow();
  });
});

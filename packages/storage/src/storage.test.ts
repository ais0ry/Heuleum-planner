import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { makeTask } from '@heuleum/core';
import { IndexedDbStorage } from './indexeddb';
import { MemoryStorage } from './memory';
import { Repo } from './repo';
import type { Storage } from './types';

const adapters: [string, () => Storage][] = [
  ['memory', () => new MemoryStorage()],
  ['indexeddb', () => new IndexedDbStorage(`test-${Math.random()}`)],
];

describe.each(adapters)('%s storage', (_name, make) => {
  it('stores, lists and hides tombstones', async () => {
    const s = make();
    await s.init();
    const a = makeTask({ title: 'a' });
    const b = makeTask({ title: 'b', deletedAt: new Date().toISOString() });
    await s.bulkPut('task', [a, b]);
    expect((await s.list('task')).map((t) => t.title)).toEqual(['a']);
    expect(await s.list('task', { includeDeleted: true })).toHaveLength(2);
    expect((await s.get('task', a.id))?.title).toBe('a');
    expect(await s.list('project')).toEqual([]);
  });

  it('acks outbox entries only when the hlc matches', async () => {
    const s = make();
    await s.init();
    await s.putOutbox([{ key: 'task:1', type: 'task', id: '1', hlc: 'a' }]);
    const sent = await s.listOutbox();
    await s.putOutbox([{ key: 'task:1', type: 'task', id: '1', hlc: 'b' }]); // newer write meanwhile
    await s.ackOutbox(sent);
    expect((await s.listOutbox()).map((i) => i.hlc)).toEqual(['b']);
  });

  it('keeps meta and clocks', async () => {
    const s = make();
    await s.init();
    await s.setMeta('x', { y: 1 });
    await s.putClocks([{ key: 'task:1', clocks: { title: 'h1' } }]);
    expect(await s.getMeta('x')).toEqual({ y: 1 });
    expect(await s.getClocks(['task:1', 'task:2'])).toEqual([
      { key: 'task:1', clocks: { title: 'h1' } },
    ]);
  });
});

describe('Repo', () => {
  it('versions writes, stamps field clocks, queues outbox and emits changes', async () => {
    const s = new MemoryStorage();
    let t = 1_700_000_000_000;
    const repo = new Repo(s, 'dev1', () => new Date(t));
    const changes: string[] = [];
    repo.subscribe((c) => changes.push(`${c.type}:${c.origin}`));

    const task = await repo.put('task', makeTask({ title: 'Write essay' }));
    expect(task.version).toBe(1);
    t += 1000;
    const updated = await repo.update('task', task.id, { title: 'Write the essay' });
    expect(updated.version).toBe(2);

    const [clocks] = await s.getClocks([`task:${task.id}`]);
    expect(clocks!.clocks.title! > clocks!.clocks.notes!).toBe(true);
    expect(await s.listOutbox()).toHaveLength(1);
    expect(changes).toEqual(['task:local', 'task:local']);
  });

  it('skips no-op writes', async () => {
    const repo = new Repo(new MemoryStorage(), 'dev1');
    const task = await repo.put('task', makeTask({ title: 'x' }));
    const again = await repo.update('task', task.id, { title: 'x' });
    expect(again.version).toBe(1);
  });

  it('soft-deletes and restores', async () => {
    const repo = new Repo(new MemoryStorage(), 'dev1');
    const task = await repo.put('task', makeTask({ title: 'x' }));
    await repo.remove('task', task.id);
    expect(await repo.list('task')).toHaveLength(0);
    await repo.restore('task', task.id);
    expect(await repo.list('task')).toHaveLength(1);
  });

  it('never queues local-only records for sync', async () => {
    const s = new MemoryStorage();
    const repo = new Repo(s, 'dev1');
    await repo.put('calendarAccount', {
      id: 'acc',
      createdAt: '',
      updatedAt: '',
      deletedAt: null,
      version: 0,
      provider: 'google',
      label: 'me',
      credentialRef: 'kc:1',
      writeCalendarId: null,
    });
    expect(await s.listOutbox()).toHaveLength(0);
  });
});

import { describe, expect, it } from 'vitest';
import { makeTask, type Task } from '@heuleum/core';
import { MemoryStorage, Repo } from '@heuleum/storage';
import {
  createKeys,
  decryptJson,
  encryptJson,
  parseRecoveryKey,
  formatRecoveryKey,
  rewrapPassphrase,
  unlockWithPassphrase,
  unlockWithRecoveryKey,
} from './crypto';
import { SyncEngine } from './engine';
import { mergeRecords } from './merge';
import { MemoryTransport } from './transports';

// Fast KDF for tests only.
const FAST = { opslimit: 1, memlimit: 8192 * 1024 };

describe('crypto', () => {
  it('unlocks with passphrase and recovery key, rejects wrong ones', async () => {
    const { dataKey, envelope, recoveryKey } = await createKeys('correct horse', FAST);
    expect(await unlockWithPassphrase(envelope, 'correct horse')).toEqual(dataKey);
    expect(await unlockWithRecoveryKey(envelope, recoveryKey.toLowerCase())).toEqual(dataKey);
    await expect(unlockWithPassphrase(envelope, 'wrong')).rejects.toThrow('WRONG_KEY');
    expect(JSON.stringify(envelope)).not.toContain('correct horse');
  });

  it('re-wraps the passphrase without changing the data key', async () => {
    const { dataKey, envelope } = await createKeys('old', FAST);
    const next = await rewrapPassphrase(envelope, dataKey, 'new');
    expect(await unlockWithPassphrase(next, 'new')).toEqual(dataKey);
    await expect(unlockWithPassphrase(next, 'old')).rejects.toThrow();
  });

  it('round-trips recovery key formatting', () => {
    const bytes = new Uint8Array(32).map((_, i) => (i * 37) & 255);
    expect(parseRecoveryKey(formatRecoveryKey(bytes))).toEqual(bytes);
  });

  it('binds associated data so blobs cannot be swapped', async () => {
    const { dataKey } = await createKeys('x', FAST);
    const blob = await encryptJson(dataKey, { a: 1 }, 'task:1');
    expect(await decryptJson(dataKey, blob, 'task:1')).toEqual({ a: 1 });
    await expect(decryptJson(dataKey, blob, 'task:2')).rejects.toThrow();
  });
});

describe('mergeRecords', () => {
  it('takes the newer value per field', () => {
    const m = mergeRecords(
      {
        record: { id: '1', title: 'A', notes: 'local', version: 2 },
        clocks: { title: 'b', notes: 'd' },
      },
      {
        record: { id: '1', title: 'B', notes: 'remote', version: 3 },
        clocks: { title: 'c', notes: 'a' },
      },
    );
    expect(m.record.title).toBe('B');
    expect(m.record.notes).toBe('local');
    expect(m.localWon).toBe(true);
  });
});

async function device(name: string, server: MemoryTransport, key: Uint8Array, start: number) {
  let t = start;
  const repo = new Repo(new MemoryStorage(), name, () => new Date(t));
  const engine = new SyncEngine(repo, server, key);
  return { repo, engine, tick: (ms = 1000) => (t += ms) };
}

describe('SyncEngine across two devices', () => {
  it('syncs, merges concurrent field edits and propagates tombstones; server holds only ciphertext', async () => {
    const server = new MemoryTransport();
    const { dataKey } = await createKeys('pass', FAST);
    const a = await device('laptop', server, dataKey, 1_700_000_000_000);
    const b = await device('desktop', server, dataKey, 1_700_000_000_500);

    const task = await a.repo.put(
      'task',
      makeTask({ title: 'Essay outline', notes: 'secret plan' }),
    );
    await a.engine.sync();
    await b.engine.sync();
    expect((await b.repo.get('task', task.id))?.title).toBe('Essay outline');

    // Server never sees plaintext.
    const raw = JSON.stringify([...server.rows.values()]);
    expect(raw).not.toContain('Essay');
    expect(raw).not.toContain('secret plan');

    // Concurrent edits to different fields both survive.
    a.tick();
    b.tick(2000);
    await a.repo.update('task', task.id, { title: 'Essay outline v2' });
    await b.repo.update('task', task.id, { priority: 1 });
    await a.engine.sync();
    await b.engine.sync();
    await a.engine.sync();
    const ta = (await a.repo.get('task', task.id)) as Task;
    const tb = (await b.repo.get('task', task.id)) as Task;
    expect([ta.title, ta.priority]).toEqual(['Essay outline v2', 1]);
    expect([tb.title, tb.priority]).toEqual(['Essay outline v2', 1]);

    // Same field: the later write wins on both devices.
    a.tick(5000);
    b.tick(9000);
    await a.repo.update('task', task.id, { title: 'from laptop' });
    await b.repo.update('task', task.id, { title: 'from desktop' });
    await a.engine.sync();
    await b.engine.sync();
    await a.engine.sync();
    expect((await a.repo.get('task', task.id))?.title).toBe('from desktop');
    expect((await b.repo.get('task', task.id))?.title).toBe('from desktop');

    // Tombstones.
    b.tick(20000);
    await b.repo.remove('task', task.id);
    await b.engine.sync();
    await a.engine.sync();
    expect(await a.repo.list('task')).toHaveLength(0);
  });

  it('emits remote changes for the UI', async () => {
    const server = new MemoryTransport();
    const { dataKey } = await createKeys('pass', FAST);
    const a = await device('a', server, dataKey, 1_700_000_000_000);
    const b = await device('b', server, dataKey, 1_700_000_000_000);
    const seen: string[] = [];
    b.repo.subscribe((c) => seen.push(`${c.type}:${c.origin}`));
    await a.repo.put('task', makeTask({ title: 'x' }));
    await a.engine.sync();
    await b.engine.sync();
    expect(seen).toEqual(['task:remote']);
  });

  it('a device with the wrong key ignores blobs instead of crashing', async () => {
    const server = new MemoryTransport();
    const k1 = (await createKeys('a', FAST)).dataKey;
    const k2 = (await createKeys('b', FAST)).dataKey;
    const a = await device('a', server, k1, 1_700_000_000_000);
    const b = await device('b', server, k2, 1_700_000_000_000);
    await a.repo.put('task', makeTask({ title: 'x' }));
    await a.engine.sync();
    await expect(b.engine.sync()).resolves.toBeDefined();
    expect(await b.repo.list('task')).toHaveLength(0);
  });
});

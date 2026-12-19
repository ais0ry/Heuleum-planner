import type { EntityType } from '@heuleum/core';
import { recordKey, type FieldClocks, type Repo } from '@heuleum/storage';
import { decryptJson, encryptJson } from './crypto';
import { maxClock, mergeRecords } from './merge';

/** Exactly what the server stores. No plaintext, ever. */
export interface RemoteRow {
  id: string;
  entityType: EntityType;
  version: number;
  updatedAt: string;
  ciphertext: string;
  nonce: string;
}

export interface PulledRow extends RemoteRow {
  /** Server-assigned monotonic sequence, used as the pull cursor. */
  seq: number;
}

export interface SyncTransport {
  push(rows: RemoteRow[]): Promise<void>;
  pull(afterSeq: number, limit: number): Promise<PulledRow[]>;
  /** Optional realtime hint: called when another device pushed. */
  onRemoteChange?(cb: () => void): () => void;
}

interface Payload {
  record: Record<string, unknown>;
  clocks: FieldClocks;
}

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error';

const CURSOR_KEY = 'sync.cursor';
const BATCH = 200;

export class SyncEngine {
  private statusListeners = new Set<(s: SyncStatus, err?: unknown) => void>();
  private running: Promise<{ pushed: number; pulled: number }> | null = null;
  private again = false;
  status: SyncStatus = 'idle';
  lastSyncedAt: Date | null = null;

  constructor(
    private readonly repo: Repo,
    private readonly transport: SyncTransport,
    private readonly dataKey: Uint8Array,
  ) {}

  onStatus(fn: (s: SyncStatus, err?: unknown) => void) {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  private setStatus(s: SyncStatus, err?: unknown) {
    this.status = s;
    for (const l of this.statusListeners) l(s, err);
  }

  async push(): Promise<number> {
    const storage = this.repo.storage;
    let total = 0;
    for (;;) {
      const items = await storage.listOutbox(BATCH);
      if (!items.length) return total;
      const clocks = new Map(
        (await storage.getClocks(items.map((i) => i.key))).map((c) => [c.key, c.clocks]),
      );
      const rows: RemoteRow[] = [];
      for (const item of items) {
        const record = (await storage.get(item.type, item.id)) as unknown as
          Record<string, unknown> | undefined;
        if (!record) continue;
        const payload: Payload = { record, clocks: clocks.get(item.key) ?? {} };
        const blob = await encryptJson(this.dataKey, payload, item.key);
        rows.push({
          id: item.id,
          entityType: item.type,
          version: Number(record.version ?? 1),
          updatedAt: String(record.updatedAt),
          ...blob,
        });
      }
      if (rows.length) await this.transport.push(rows);
      await storage.ackOutbox(items);
      total += rows.length;
      if (items.length < BATCH) return total;
    }
  }

  async pull(): Promise<number> {
    const storage = this.repo.storage;
    let cursor = (await storage.getMeta<number>(CURSOR_KEY)) ?? 0;
    let total = 0;
    for (;;) {
      const rows = await this.transport.pull(cursor, BATCH);
      if (!rows.length) break;
      const changedByType = new Map<EntityType, string[]>();

      for (const row of rows) {
        const key = recordKey(row.entityType, row.id);
        let remote: Payload;
        try {
          remote = await decryptJson<Payload>(this.dataKey, row, key);
        } catch {
          continue; // tampered or foreign blob: ignore, never crash sync
        }
        const localRecord = (await storage.get(row.entityType, row.id)) as unknown as
          Record<string, unknown> | undefined;
        const [localClocks] = await storage.getClocks([key]);
        const merged = mergeRecords(
          localRecord ? { record: localRecord, clocks: localClocks?.clocks ?? {} } : null,
          remote,
        );
        this.repo.clock.receive(maxClock(remote.clocks));

        const changed = JSON.stringify(merged.record) !== JSON.stringify(localRecord);
        if (changed) {
          await storage.bulkPut(row.entityType, [merged.record as never]);
          await storage.putClocks([{ key, clocks: merged.clocks }]);
          const list = changedByType.get(row.entityType) ?? [];
          list.push(row.id);
          changedByType.set(row.entityType, list);
        }
        if (merged.localWon) {
          // Our newer fields must reach the other devices too.
          await storage.putOutbox([
            { key, type: row.entityType, id: row.id, hlc: this.repo.clock.tick() },
          ]);
        }
      }

      cursor = rows[rows.length - 1]!.seq;
      await storage.setMeta(CURSOR_KEY, cursor);
      total += rows.length;
      for (const [type, ids] of changedByType) this.repo.emit({ type, ids, origin: 'remote' });
      if (rows.length < BATCH) break;
    }
    return total;
  }

  /** Pull then push. Concurrent calls coalesce into one extra run. */
  sync(): Promise<{ pushed: number; pulled: number }> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      this.setStatus('syncing');
      try {
        let pulled = 0;
        let pushed = 0;
        do {
          this.again = false;
          pulled += await this.pull();
          pushed += await this.push();
        } while (this.again);
        this.lastSyncedAt = new Date();
        this.setStatus('idle');
        return { pushed, pulled };
      } catch (err) {
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        this.setStatus(offline ? 'offline' : 'error', err);
        throw err;
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  /** Background loop: on local writes (debounced), realtime hints, reconnect and an interval. */
  start(intervalMs = 60_000): () => void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const soon = (ms = 1500) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void this.sync().catch(() => {}), ms);
    };
    const unsubRepo = this.repo.subscribe((c) => c.origin !== 'remote' && soon());
    const unsubRemote = this.transport.onRemoteChange?.(() => soon(200)) ?? (() => {});
    const interval = setInterval(() => soon(0), intervalMs);
    const online = () => soon(0);
    if (typeof window !== 'undefined') window.addEventListener('online', online);
    soon(0);
    return () => {
      if (timer) clearTimeout(timer);
      clearInterval(interval);
      unsubRepo();
      unsubRemote();
      if (typeof window !== 'undefined') window.removeEventListener('online', online);
    };
  }
}

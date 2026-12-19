import type { EntityMap, EntityType } from '@heuleum/core';
import type { ClockRecord, OutboxItem, Storage } from './types';

const clone = <T>(v: T): T => structuredClone(v);

export class MemoryStorage implements Storage {
  readonly kind = 'memory' as const;
  private tables = new Map<EntityType, Map<string, unknown>>();
  private clocks = new Map<string, ClockRecord>();
  private outbox = new Map<string, OutboxItem>();
  private meta = new Map<string, unknown>();

  async init(): Promise<void> {}

  private table(type: EntityType) {
    let t = this.tables.get(type);
    if (!t) this.tables.set(type, (t = new Map()));
    return t;
  }

  async get<T extends EntityType>(type: T, id: string) {
    const v = this.table(type).get(id);
    return v ? (clone(v) as EntityMap[T]) : undefined;
  }

  async list<T extends EntityType>(type: T, opts?: { includeDeleted?: boolean }) {
    const all = [...this.table(type).values()].map((v) => clone(v) as EntityMap[T]);
    return opts?.includeDeleted ? all : all.filter((r) => !r.deletedAt);
  }

  async bulkPut<T extends EntityType>(type: T, records: EntityMap[T][]) {
    const t = this.table(type);
    for (const r of records) t.set(r.id, clone(r));
  }

  async purge(type: EntityType, ids: string[]) {
    const t = this.table(type);
    for (const id of ids) t.delete(id);
  }

  async getClocks(keys: string[]) {
    return keys
      .map((k) => this.clocks.get(k))
      .filter((x): x is ClockRecord => !!x)
      .map(clone);
  }

  async putClocks(records: ClockRecord[]) {
    for (const r of records) this.clocks.set(r.key, clone(r));
  }

  async putOutbox(items: OutboxItem[]) {
    for (const i of items) this.outbox.set(i.key, { ...i });
  }

  async listOutbox(limit = 500) {
    return [...this.outbox.values()].sort((a, b) => a.hlc.localeCompare(b.hlc)).slice(0, limit);
  }

  async ackOutbox(items: OutboxItem[]) {
    for (const i of items) if (this.outbox.get(i.key)?.hlc === i.hlc) this.outbox.delete(i.key);
  }

  async getMeta<V>(key: string) {
    return this.meta.has(key) ? clone(this.meta.get(key) as V) : undefined;
  }

  async setMeta(key: string, value: unknown) {
    this.meta.set(key, clone(value));
  }

  async clear() {
    this.tables.clear();
    this.clocks.clear();
    this.outbox.clear();
    this.meta.clear();
  }
}

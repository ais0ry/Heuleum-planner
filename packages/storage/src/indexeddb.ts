import Dexie, { type Table } from 'dexie';
import type { EntityMap, EntityType } from '@heuleum/core';
import type { ClockRecord, OutboxItem, Storage } from './types';

interface Row {
  id: string;
  deleted: 0 | 1;
  data: unknown;
}

class HeuleumDb extends Dexie {
  records!: Table<Row & { type: EntityType; pk: string }, string>;
  clocks!: Table<ClockRecord, string>;
  outbox!: Table<OutboxItem, string>;
  meta!: Table<{ key: string; value: unknown }, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      // pk = `${type}:${id}`; compound index lets us list one type's live rows quickly.
      records: 'pk, [type+deleted], type',
      clocks: 'key',
      outbox: 'key, hlc',
      meta: 'key',
    });
  }
}

/** Web storage (IndexedDB via Dexie). */
export class IndexedDbStorage implements Storage {
  readonly kind = 'indexeddb' as const;
  private db: HeuleumDb;

  constructor(name = 'heuleum') {
    this.db = new HeuleumDb(name);
  }

  async init() {
    await this.db.open();
  }

  async get<T extends EntityType>(type: T, id: string) {
    const row = await this.db.records.get(`${type}:${id}`);
    return row?.data as EntityMap[T] | undefined;
  }

  async list<T extends EntityType>(type: T, opts?: { includeDeleted?: boolean }) {
    const rows = opts?.includeDeleted
      ? await this.db.records.where('type').equals(type).toArray()
      : await this.db.records.where('[type+deleted]').equals([type, 0]).toArray();
    return rows.map((r) => r.data as EntityMap[T]);
  }

  async bulkPut<T extends EntityType>(type: T, records: EntityMap[T][]) {
    await this.db.records.bulkPut(
      records.map((r) => ({
        pk: `${type}:${r.id}`,
        type,
        id: r.id,
        deleted: r.deletedAt ? 1 : 0,
        data: r,
      })),
    );
  }

  async purge(type: EntityType, ids: string[]) {
    await this.db.records.bulkDelete(ids.map((id) => `${type}:${id}`));
  }

  async getClocks(keys: string[]) {
    return (await this.db.clocks.bulkGet(keys)).filter((x): x is ClockRecord => !!x);
  }

  async putClocks(records: ClockRecord[]) {
    await this.db.clocks.bulkPut(records);
  }

  async putOutbox(items: OutboxItem[]) {
    await this.db.outbox.bulkPut(items);
  }

  async listOutbox(limit = 500) {
    return this.db.outbox.orderBy('hlc').limit(limit).toArray();
  }

  async ackOutbox(items: OutboxItem[]) {
    await this.db.transaction('rw', this.db.outbox, async () => {
      for (const i of items) {
        const cur = await this.db.outbox.get(i.key);
        if (cur?.hlc === i.hlc) await this.db.outbox.delete(i.key);
      }
    });
  }

  async getMeta<V>(key: string) {
    return (await this.db.meta.get(key))?.value as V | undefined;
  }

  async setMeta(key: string, value: unknown) {
    await this.db.meta.put({ key, value });
  }

  async clear() {
    await Promise.all([
      this.db.records.clear(),
      this.db.clocks.clear(),
      this.db.outbox.clear(),
      this.db.meta.clear(),
    ]);
  }
}

import type { EntityMap, EntityType } from '@heuleum/core';
import type { ClockRecord, OutboxItem, Storage } from './types';

/** The subset of @tauri-apps/plugin-sql's `Database` we use (keeps this file testable). */
export interface SqlDatabase {
  execute(query: string, bind?: unknown[]): Promise<unknown>;
  select<T>(query: string, bind?: unknown[]): Promise<T>;
}

const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS records (
     type TEXT NOT NULL,
     id TEXT NOT NULL,
     deleted INTEGER NOT NULL DEFAULT 0,
     updated_at TEXT NOT NULL,
     data TEXT NOT NULL,
     PRIMARY KEY (type, id)
   )`,
  `CREATE INDEX IF NOT EXISTS records_type_deleted ON records(type, deleted)`,
  `CREATE TABLE IF NOT EXISTS clocks (key TEXT PRIMARY KEY, clocks TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS outbox (key TEXT PRIMARY KEY, type TEXT NOT NULL, id TEXT NOT NULL, hlc TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS outbox_hlc ON outbox(hlc)`,
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
];

const placeholders = (n: number) => Array.from({ length: n }, (_, i) => `$${i + 1}`).join(',');

/** Desktop storage: SQLite through the Tauri sql plugin. */
export class SqliteStorage implements Storage {
  readonly kind = 'sqlite' as const;

  constructor(private readonly open: () => Promise<SqlDatabase>) {}

  private db!: SqlDatabase;

  /** Convenience for the desktop app: `SqliteStorage.tauri()` loads `sqlite:heuleum.db`. */
  static tauri(path = 'sqlite:heuleum.db') {
    return new SqliteStorage(async () => {
      const { default: Database } = await import('@tauri-apps/plugin-sql');
      return (await Database.load(path)) as unknown as SqlDatabase;
    });
  }

  async init() {
    this.db = await this.open();
    await this.db.execute('PRAGMA journal_mode=WAL');
    for (const m of MIGRATIONS) await this.db.execute(m);
  }

  async get<T extends EntityType>(type: T, id: string) {
    const rows = await this.db.select<{ data: string }[]>(
      'SELECT data FROM records WHERE type=$1 AND id=$2',
      [type, id],
    );
    return rows[0] ? (JSON.parse(rows[0].data) as EntityMap[T]) : undefined;
  }

  async list<T extends EntityType>(type: T, opts?: { includeDeleted?: boolean }) {
    const rows = opts?.includeDeleted
      ? await this.db.select<{ data: string }[]>('SELECT data FROM records WHERE type=$1', [type])
      : await this.db.select<{ data: string }[]>(
          'SELECT data FROM records WHERE type=$1 AND deleted=0',
          [type],
        );
    return rows.map((r) => JSON.parse(r.data) as EntityMap[T]);
  }

  async bulkPut<T extends EntityType>(type: T, records: EntityMap[T][]) {
    if (!records.length) return;
    await this.db.execute('BEGIN');
    try {
      for (const r of records) {
        await this.db.execute(
          `INSERT INTO records (type, id, deleted, updated_at, data) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT(type, id) DO UPDATE SET deleted=excluded.deleted, updated_at=excluded.updated_at, data=excluded.data`,
          [type, r.id, r.deletedAt ? 1 : 0, r.updatedAt, JSON.stringify(r)],
        );
      }
      await this.db.execute('COMMIT');
    } catch (e) {
      await this.db.execute('ROLLBACK');
      throw e;
    }
  }

  async purge(type: EntityType, ids: string[]) {
    if (!ids.length) return;
    await this.db.execute(
      `DELETE FROM records WHERE type=$1 AND id IN (${ids.map((_, i) => `$${i + 2}`).join(',')})`,
      [type, ...ids],
    );
  }

  async getClocks(keys: string[]) {
    if (!keys.length) return [];
    const rows = await this.db.select<{ key: string; clocks: string }[]>(
      `SELECT key, clocks FROM clocks WHERE key IN (${placeholders(keys.length)})`,
      keys,
    );
    return rows.map((r) => ({ key: r.key, clocks: JSON.parse(r.clocks) }));
  }

  async putClocks(records: ClockRecord[]) {
    for (const r of records) {
      await this.db.execute(
        'INSERT INTO clocks (key, clocks) VALUES ($1,$2) ON CONFLICT(key) DO UPDATE SET clocks=excluded.clocks',
        [r.key, JSON.stringify(r.clocks)],
      );
    }
  }

  async putOutbox(items: OutboxItem[]) {
    for (const i of items) {
      await this.db.execute(
        'INSERT INTO outbox (key, type, id, hlc) VALUES ($1,$2,$3,$4) ON CONFLICT(key) DO UPDATE SET hlc=excluded.hlc',
        [i.key, i.type, i.id, i.hlc],
      );
    }
  }

  async listOutbox(limit = 500) {
    return this.db.select<OutboxItem[]>(
      'SELECT key, type, id, hlc FROM outbox ORDER BY hlc LIMIT $1',
      [limit],
    );
  }

  async ackOutbox(items: OutboxItem[]) {
    for (const i of items)
      await this.db.execute('DELETE FROM outbox WHERE key=$1 AND hlc=$2', [i.key, i.hlc]);
  }

  async getMeta<V>(key: string) {
    const rows = await this.db.select<{ value: string }[]>('SELECT value FROM meta WHERE key=$1', [
      key,
    ]);
    return rows[0] ? (JSON.parse(rows[0].value) as V) : undefined;
  }

  async setMeta(key: string, value: unknown) {
    await this.db.execute(
      'INSERT INTO meta (key, value) VALUES ($1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
      [key, JSON.stringify(value)],
    );
  }

  async clear() {
    for (const t of ['records', 'clocks', 'outbox', 'meta'])
      await this.db.execute(`DELETE FROM ${t}`);
  }
}

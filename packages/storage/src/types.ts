import type { EntityMap, EntityType } from '@heuleum/core';

/** Per-field HLC timestamps for one record (used by last-writer-wins sync). */
export type FieldClocks = Record<string, string>;

export interface ClockRecord {
  key: string; // `${type}:${id}`
  clocks: FieldClocks;
}

/** A record that changed locally and still has to be pushed. One entry per record (latest wins). */
export interface OutboxItem {
  key: string; // `${type}:${id}`
  type: EntityType;
  id: string;
  hlc: string;
}

export type ChangeOrigin = 'local' | 'remote' | 'mul';

export interface Change {
  type: EntityType;
  ids: string[];
  origin: ChangeOrigin;
}

export type ChangeListener = (change: Change) => void;

/**
 * Platform storage. SQLite on desktop, IndexedDB on web, memory in tests.
 * Adapters store whole records; versioning, clocks and outbox are handled by `Repo`.
 */
export interface Storage {
  readonly kind: 'memory' | 'indexeddb' | 'sqlite';
  init(): Promise<void>;
  get<T extends EntityType>(type: T, id: string): Promise<EntityMap[T] | undefined>;
  /** Live (non-deleted) records unless `includeDeleted`. */
  list<T extends EntityType>(type: T, opts?: { includeDeleted?: boolean }): Promise<EntityMap[T][]>;
  bulkPut<T extends EntityType>(type: T, records: EntityMap[T][]): Promise<void>;
  /** Hard delete — only for purging tombstones / local-only cache, never for user actions. */
  purge(type: EntityType, ids: string[]): Promise<void>;

  getClocks(keys: string[]): Promise<ClockRecord[]>;
  putClocks(records: ClockRecord[]): Promise<void>;

  putOutbox(items: OutboxItem[]): Promise<void>;
  listOutbox(limit?: number): Promise<OutboxItem[]>;
  /** Removes items only if their hlc still matches (a newer local write keeps its entry). */
  ackOutbox(items: OutboxItem[]): Promise<void>;

  getMeta<V = unknown>(key: string): Promise<V | undefined>;
  setMeta(key: string, value: unknown): Promise<void>;

  /** Wipe everything (sign-out / reset). */
  clear(): Promise<void>;
}

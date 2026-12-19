import { Hlc, LOCAL_ONLY_TYPES, newId, type EntityMap, type EntityType } from '@heuleum/core';
import type { Change, ChangeListener, ChangeOrigin, FieldClocks, Storage } from './types';

const META_FIELDS = new Set(['id', 'createdAt', 'updatedAt', 'version']);

export const recordKey = (type: EntityType, id: string) => `${type}:${id}`;

function changedFields(
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown>,
): string[] {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after)]);
  return [...keys].filter(
    (k) => !META_FIELDS.has(k) && JSON.stringify(before?.[k]) !== JSON.stringify(after[k]),
  );
}

/**
 * The only write path for features (UI and Mul alike). Every write:
 * bumps `version` and `updatedAt`, stamps changed fields with an HLC timestamp,
 * queues the record in the sync outbox, and notifies listeners.
 */
export class Repo {
  readonly clock: Hlc;
  private listeners = new Set<ChangeListener>();

  constructor(
    readonly storage: Storage,
    deviceId: string = newId().slice(-12),
    private readonly now: () => Date = () => new Date(),
  ) {
    this.clock = new Hlc(deviceId, () => this.now().getTime());
  }

  subscribe(fn: ChangeListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(change: Change) {
    for (const l of this.listeners) l(change);
  }

  get<T extends EntityType>(type: T, id: string) {
    return this.storage.get(type, id);
  }

  list<T extends EntityType>(type: T, opts?: { includeDeleted?: boolean }) {
    return this.storage.list(type, opts);
  }

  /** Insert or replace whole records. */
  async putMany<T extends EntityType>(
    type: T,
    records: EntityMap[T][],
    origin: ChangeOrigin = 'local',
  ) {
    if (!records.length) return [];
    const nowIso = this.now().toISOString();
    const existing = new Map(
      (await Promise.all(records.map((r) => this.storage.get(type, r.id))))
        .filter(Boolean)
        .map((r) => [r!.id, r!]),
    );
    const keys = records.map((r) => recordKey(type, r.id));
    const clockMap = new Map((await this.storage.getClocks(keys)).map((c) => [c.key, c.clocks]));

    const out: EntityMap[T][] = [];
    const clockRecords: { key: string; clocks: FieldClocks }[] = [];
    const outbox = [];
    for (const r of records) {
      const before = existing.get(r.id) as Record<string, unknown> | undefined;
      const fields = changedFields(before, r as unknown as Record<string, unknown>);
      if (before && fields.length === 0) {
        out.push(before as unknown as EntityMap[T]);
        continue;
      }
      const next = {
        ...r,
        createdAt: (before?.createdAt as string | undefined) ?? r.createdAt ?? nowIso,
        updatedAt: nowIso,
        version: ((before?.version as number | undefined) ?? 0) + 1,
      } as EntityMap[T];
      const hlc = this.clock.tick();
      const key = recordKey(type, r.id);
      const clocks = { ...(clockMap.get(key) ?? {}) };
      for (const f of fields) clocks[f] = hlc;
      clockRecords.push({ key, clocks });
      if (!LOCAL_ONLY_TYPES.includes(type)) outbox.push({ key, type, id: r.id, hlc });
      out.push(next);
    }
    const written = out.filter((r, i) => r !== (existing.get(records[i]!.id) as unknown));
    await this.storage.bulkPut(type, written);
    await this.storage.putClocks(clockRecords);
    await this.storage.putOutbox(outbox);
    if (written.length) this.emit({ type, ids: written.map((r) => r.id), origin });
    return out;
  }

  async put<T extends EntityType>(type: T, record: EntityMap[T], origin: ChangeOrigin = 'local') {
    return (await this.putMany(type, [record], origin))[0]!;
  }

  async update<T extends EntityType>(
    type: T,
    id: string,
    patch: Partial<EntityMap[T]>,
    origin: ChangeOrigin = 'local',
  ): Promise<EntityMap[T]> {
    const cur = await this.storage.get(type, id);
    if (!cur) throw new Error(`${type} ${id} not found`);
    return this.put(type, { ...cur, ...patch, id } as EntityMap[T], origin);
  }

  /** Soft delete: a tombstone that syncs. */
  async remove(type: EntityType, id: string, origin: ChangeOrigin = 'local') {
    return this.update(type, id, { deletedAt: this.now().toISOString() } as never, origin);
  }

  async restore(type: EntityType, id: string, origin: ChangeOrigin = 'local') {
    return this.update(type, id, { deletedAt: null } as never, origin);
  }
}

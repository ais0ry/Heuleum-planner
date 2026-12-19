import { Hlc } from '@heuleum/core';
import type { FieldClocks } from '@heuleum/storage';

const META = new Set(['id', 'createdAt', 'updatedAt', 'version']);

export interface Versioned {
  record: Record<string, unknown>;
  clocks: FieldClocks;
}

/**
 * Per-field last-writer-wins. For each field, the side with the greater HLC timestamp wins.
 * A field with no clock on one side loses to the side that has one. Tombstones are just the
 * `deletedAt` field, so a delete wins over older edits and loses to newer ones (undo/restore).
 */
export function mergeRecords(
  local: Versioned | null,
  remote: Versioned,
): Versioned & { localWon: boolean } {
  if (!local) return { ...remote, localWon: false };
  const record: Record<string, unknown> = { ...local.record };
  const clocks: FieldClocks = { ...local.clocks };
  let localWon = false;

  const fields = new Set([...Object.keys(local.record), ...Object.keys(remote.record)]);
  for (const f of fields) {
    if (META.has(f)) continue;
    const lc = local.clocks[f] ?? '';
    const rc = remote.clocks[f] ?? '';
    if (Hlc.compare(rc, lc) > 0) {
      record[f] = remote.record[f];
      clocks[f] = rc;
    } else if (Hlc.compare(lc, rc) > 0) {
      localWon = true;
    }
  }
  record.createdAt = [local.record.createdAt, remote.record.createdAt].filter(Boolean).sort()[0];
  record.updatedAt = [local.record.updatedAt, remote.record.updatedAt].sort().reverse()[0];
  record.version =
    Math.max(Number(local.record.version ?? 0), Number(remote.record.version ?? 0)) +
    (localWon ? 1 : 0);
  return { record, clocks, localWon };
}

export function maxClock(clocks: FieldClocks): string {
  return Object.values(clocks).sort().reverse()[0] ?? '';
}

/**
 * Autopilot: the only way Mul changes data.
 *  - Every change is logged as a MulAction with a full before/after snapshot.
 *  - Guards: Mul never deletes anything and never edits calendar events it didn't create.
 *  - Level "suggest" turns writes into proposals the user can accept; "off" blocks writes.
 */
import {
  baseFields,
  newId,
  type AutopilotLevel,
  type EntityMap,
  type EntityType,
  type MulAction,
  type MulActionType,
} from '@heuleum/core';
import type { Repo } from '@heuleum/storage';
import { startOfDay } from 'date-fns';

export class MulGuardError extends Error {}

export interface Proposal {
  id: string;
  type: MulActionType;
  description: string;
  entityType: EntityType;
  before: unknown;
  after: unknown;
}

export interface Change<T extends EntityType = EntityType> {
  type: MulActionType;
  description: string;
  entityType: T;
  /** null = create */
  before: EntityMap[T] | null;
  after: EntityMap[T];
}

export type ActionListener = (action: MulAction) => void;

export class Autopilot {
  private listeners = new Set<ActionListener>();
  readonly proposals: Proposal[] = [];

  constructor(
    private readonly repo: Repo,
    public level: AutopilotLevel = 'full',
    private readonly now: () => Date = () => new Date(),
  ) {}

  onAction(fn: ActionListener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private guard(change: Change) {
    const after = change.after as { deletedAt?: string | null };
    const before = change.before as { deletedAt?: string | null } | null;
    if (after.deletedAt && !before?.deletedAt) throw new MulGuardError('Mul never deletes.');
    if (change.entityType === 'calendarEvent') {
      const ev = (change.before ?? change.after) as EntityMap['calendarEvent'];
      if (change.before && !ev.createdByHeuleum)
        throw new MulGuardError('Mul only edits events it created.');
    }
    if (
      change.entityType === 'mulAction' ||
      change.entityType === 'settings' ||
      change.entityType === 'calendarAccount'
    ) {
      throw new MulGuardError(`Mul cannot change ${change.entityType}.`);
    }
  }

  /** Apply (or propose) a batch of changes as one undoable unit. Returns applied actions. */
  async apply(changes: Change[], batchId = newId()): Promise<MulAction[]> {
    for (const c of changes) this.guard(c);
    if (this.level === 'off') return [];
    if (this.level === 'suggest') {
      for (const c of changes) {
        this.proposals.push({
          id: newId(),
          type: c.type,
          description: c.description,
          entityType: c.entityType,
          before: c.before,
          after: c.after,
        });
      }
      return [];
    }
    return this.commit(changes, batchId);
  }

  private async commit(changes: Change[], batchId: string) {
    const actions: MulAction[] = [];
    for (const c of changes) {
      const after = await this.repo.put(c.entityType, c.after as never, 'mul');
      const action: MulAction = {
        ...baseFields(this.now()),
        timestamp: this.now().toISOString(),
        type: c.type,
        description: c.description,
        entityType: c.entityType,
        entityId: c.after.id,
        before: c.before,
        after,
        undone: false,
        batchId,
      };
      await this.repo.put('mulAction', action, 'mul');
      actions.push(action);
      for (const l of this.listeners) l(action);
    }
    return actions;
  }

  /** Accept a pending proposal (suggest mode). */
  async accept(proposalId: string) {
    const i = this.proposals.findIndex((p) => p.id === proposalId);
    if (i < 0) return [];
    const [p] = this.proposals.splice(i, 1);
    return this.commit(
      [
        {
          type: p!.type,
          description: p!.description,
          entityType: p!.entityType,
          before: p!.before as never,
          after: p!.after as never,
        },
      ],
      newId(),
    );
  }

  dismiss(proposalId: string) {
    const i = this.proposals.findIndex((p) => p.id === proposalId);
    if (i >= 0) this.proposals.splice(i, 1);
  }

  /**
   * Undo one action: restore the "before" snapshot. Undoing a creation hides the record
   * (soft delete) — that's the user's decision, not Mul's, so the guard doesn't apply.
   * If the user edited the record after Mul, only the fields Mul changed are reverted.
   */
  async undo(actionId: string) {
    const action = await this.repo.get('mulAction', actionId);
    if (!action || action.undone) return;
    const current = await this.repo.get(action.entityType, action.entityId);
    if (current) {
      if (action.before === null) {
        await this.repo.remove(action.entityType, action.entityId, 'local');
      } else {
        const before = action.before as Record<string, unknown>;
        const after = action.after as Record<string, unknown>;
        const patch: Record<string, unknown> = {};
        for (const k of Object.keys({ ...before, ...after })) {
          if (['updatedAt', 'version', 'createdAt'].includes(k)) continue;
          const mulChanged = JSON.stringify(before[k]) !== JSON.stringify(after[k]);
          const userKept =
            JSON.stringify((current as unknown as Record<string, unknown>)[k]) ===
            JSON.stringify(after[k]);
          if (mulChanged && userKept) patch[k] = before[k];
        }
        if (Object.keys(patch).length)
          await this.repo.update(action.entityType, action.entityId, patch as never, 'local');
      }
    }
    await this.repo.update('mulAction', actionId, { undone: true }, 'local');
  }

  async undoBatch(batchId: string) {
    const actions = (await this.repo.list('mulAction')).filter(
      (a) => a.batchId === batchId && !a.undone,
    );
    for (const a of actions.sort((x, y) => y.timestamp.localeCompare(x.timestamp)))
      await this.undo(a.id);
  }

  async undoAllToday() {
    const sod = startOfDay(this.now()).toISOString();
    const actions = (await this.repo.list('mulAction')).filter(
      (a) => a.timestamp >= sod && !a.undone,
    );
    for (const a of actions.sort((x, y) => y.timestamp.localeCompare(x.timestamp)))
      await this.undo(a.id);
    return actions.length;
  }

  async activity(limit = 200) {
    return (await this.repo.list('mulAction'))
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, limit);
  }
}

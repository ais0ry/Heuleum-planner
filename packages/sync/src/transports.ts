import type { SupabaseClient } from '@supabase/supabase-js';
import type { KeyEnvelope } from './crypto';
import type { PulledRow, RemoteRow, SyncTransport } from './engine';

/** In-memory "server" for tests and local demos. Mirrors the Supabase table exactly. */
export class MemoryTransport implements SyncTransport {
  rows = new Map<string, PulledRow>();
  envelope: KeyEnvelope | null = null;
  private seq = 0;
  private listeners = new Set<() => void>();

  async push(rows: RemoteRow[]) {
    for (const r of rows) this.rows.set(r.id, { ...r, seq: ++this.seq });
    for (const l of this.listeners) l();
  }

  async pull(afterSeq: number, limit: number) {
    return [...this.rows.values()]
      .filter((r) => r.seq > afterSeq)
      .sort((a, b) => a.seq - b.seq)
      .slice(0, limit);
  }

  onRemoteChange(cb: () => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}

/**
 * Supabase transport. Tables (see supabase/migrations): `sync_records` and `sync_keys`.
 * RLS restricts every row to `auth.uid()`; the server never sees plaintext.
 */
export class SupabaseTransport implements SyncTransport {
  constructor(private readonly client: SupabaseClient) {}

  async push(rows: RemoteRow[]) {
    const { error } = await this.client.from('sync_records').upsert(
      rows.map((r) => ({
        id: r.id,
        entity_type: r.entityType,
        version: r.version,
        updated_at: r.updatedAt,
        ciphertext: r.ciphertext,
        nonce: r.nonce,
      })),
      { onConflict: 'user_id,id' },
    );
    if (error) throw error;
  }

  async pull(afterSeq: number, limit: number): Promise<PulledRow[]> {
    const { data, error } = await this.client
      .from('sync_records')
      .select('id, entity_type, version, updated_at, ciphertext, nonce, seq')
      .gt('seq', afterSeq)
      .order('seq', { ascending: true })
      .limit(limit);
    if (error) throw error;
    return (data ?? []).map((r) => ({
      id: r.id,
      entityType: r.entity_type,
      version: r.version,
      updatedAt: r.updated_at,
      ciphertext: r.ciphertext,
      nonce: r.nonce,
      seq: Number(r.seq),
    }));
  }

  onRemoteChange(cb: () => void) {
    const channel = this.client
      .channel('sync_records')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sync_records' }, () => cb())
      .subscribe();
    return () => void this.client.removeChannel(channel);
  }

  async getEnvelope(): Promise<KeyEnvelope | null> {
    const { data, error } = await this.client.from('sync_keys').select('envelope').maybeSingle();
    if (error) throw error;
    return (data?.envelope as KeyEnvelope | undefined) ?? null;
  }

  async putEnvelope(envelope: KeyEnvelope) {
    const { error } = await this.client
      .from('sync_keys')
      .upsert({ envelope }, { onConflict: 'user_id' });
    if (error) throw error;
  }
}

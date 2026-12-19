/**
 * Optional account + end-to-end encrypted sync.
 * Supabase only ever receives ciphertext rows and the wrapped key envelope.
 * The unwrapped data key is kept in the device secret store, never in the database.
 */
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import type { KeyEnvelope, SupabaseTransport, SyncEngine } from '@heuleum/sync';

// libsodium is large: load the sync package only once the user turns sync on.
const syncPkg = () => import('@heuleum/sync');
import { getServices } from '../state/services';
import { useApp } from '../state/store';
import { isTauri, platform, secrets } from '../platform';

const SB_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const KEY_SECRET = 'sync.dataKey';

let client: SupabaseClient | null = null;
let engine: SyncEngine | null = null;
let stopEngine: (() => void) | null = null;

export const syncConfigured = () => Boolean(SB_URL && ANON);

export function supabase(): SupabaseClient | null {
  if (!syncConfigured()) return null;
  client ??= createClient(SB_URL!, ANON!, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: !isTauri,
      flowType: 'pkce',
    },
  });
  return client;
}

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function getSession(): Promise<Session | null> {
  const sb = supabase();
  if (!sb) return null;
  return (await sb.auth.getSession()).data.session;
}

export function onAuthChange(fn: (s: Session | null) => void) {
  const sb = supabase();
  if (!sb) return () => {};
  const { data } = sb.auth.onAuthStateChange((_e, s) => fn(s));
  return () => data.subscription.unsubscribe();
}

const redirectTo = () => (isTauri ? 'heuleum://auth' : `${location.origin}${location.pathname}`);

export async function signInWithOAuth(provider: 'google' | 'apple') {
  const sb = supabase();
  if (!sb) throw new Error('sync not configured');
  const { data, error } = await sb.auth.signInWithOAuth({
    provider,
    options: { redirectTo: redirectTo(), skipBrowserRedirect: isTauri },
  });
  if (error) throw error;
  if (isTauri && data.url) await platform.openExternal(data.url);
}

export async function signInWithMagicLink(email: string) {
  const sb = supabase();
  if (!sb) throw new Error('sync not configured');
  const { error } = await sb.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: redirectTo() },
  });
  if (error) throw error;
}

export async function signInWithPassword(email: string, password: string) {
  const sb = supabase();
  if (!sb) throw new Error('sync not configured');
  const res = await sb.auth.signInWithPassword({ email, password });
  if (res.error?.message.toLowerCase().includes('invalid')) {
    const up = await sb.auth.signUp({ email, password });
    if (up.error) throw up.error;
    return;
  }
  if (res.error) throw res.error;
}

/** Desktop deep link: heuleum://auth?code=… */
export async function completeAuthDeepLink(url: string) {
  const sb = supabase();
  const code = new URL(url).searchParams.get('code');
  if (sb && code) await sb.auth.exchangeCodeForSession(code);
}

export async function signOut() {
  stopSync();
  await secrets.set(KEY_SECRET, null);
  await supabase()?.auth.signOut();
  useApp.getState().set({ syncStatus: 'off' });
}

async function transport(): Promise<SupabaseTransport> {
  const sb = supabase();
  if (!sb) throw new Error('sync not configured');
  return new (await syncPkg()).SupabaseTransport(sb);
}

/** Does this account already have an encryption envelope (i.e. another device set up sync)? */
export async function remoteEnvelope(): Promise<KeyEnvelope | null> {
  return (await transport()).getEnvelope();
}

/** First device: creates keys, uploads the wrapped envelope, returns the recovery key to show once. */
export async function setupSync(passphrase: string): Promise<string> {
  const t = await transport();
  const { dataKey, envelope, recoveryKey } = await (await syncPkg()).createKeys(passphrase);
  await t.putEnvelope(envelope);
  await secrets.set(KEY_SECRET, b64(dataKey));
  await startSync(dataKey);
  return recoveryKey;
}

export async function unlockSync(
  secret: { passphrase: string } | { recoveryKey: string; newPassphrase?: string },
) {
  const t = await transport();
  const { unlockWithPassphrase, unlockWithRecoveryKey, rewrapPassphrase } = await syncPkg();
  const envelope = await t.getEnvelope();
  if (!envelope) throw new Error('no-envelope');
  let dataKey: Uint8Array;
  if ('passphrase' in secret) {
    dataKey = await unlockWithPassphrase(envelope, secret.passphrase);
  } else {
    dataKey = await unlockWithRecoveryKey(envelope, secret.recoveryKey);
    if (secret.newPassphrase)
      await t.putEnvelope(await rewrapPassphrase(envelope, dataKey, secret.newPassphrase));
  }
  await secrets.set(KEY_SECRET, b64(dataKey));
  await startSync(dataKey);
}

async function startSync(dataKey: Uint8Array) {
  stopSync();
  const { SyncEngine: Engine } = await syncPkg();
  engine = new Engine(getServices().repo, await transport(), dataKey);
  engine.onStatus((s) => useApp.getState().set({ syncStatus: s }));
  stopEngine = engine.start();
  void engine.sync().catch(() => {});
}

export function stopSync() {
  stopEngine?.();
  stopEngine = null;
  engine = null;
}

export const syncNow = () => engine?.sync();

/** On launch: resume sync if we're signed in and the key is on this device. */
export async function resumeSync() {
  if (!syncConfigured()) return;
  const session = await getSession();
  if (!session) return;
  const key = await secrets.get(KEY_SECRET);
  if (key) await startSync(unb64(key));
}

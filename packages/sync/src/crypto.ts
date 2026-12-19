/**
 * End-to-end encryption.
 *
 * - A random 256-bit **data key** encrypts every record (XChaCha20-Poly1305, AEAD).
 * - The data key is stored on the server only *wrapped*:
 *     1. by a key derived from the sync passphrase (Argon2id), and
 *     2. by the recovery key (random 256-bit, shown to the user once).
 * - Changing the passphrase re-wraps the data key; records are not re-encrypted.
 * - The record's `type:id` is bound as associated data, so the server can't swap blobs.
 */
import sodiumModule from 'libsodium-wrappers-sumo';

type Sodium = typeof sodiumModule;
let ready: Promise<Sodium> | null = null;

export function sodium(): Promise<Sodium> {
  ready ??= sodiumModule.ready.then(() => sodiumModule);
  return ready;
}

export interface KdfParams {
  salt: string; // base64
  opslimit: number;
  memlimit: number;
}

/** Stored server-side; contains no secret material in the clear. */
export interface KeyEnvelope {
  kdf: KdfParams;
  wrappedByPassphrase: { nonce: string; ciphertext: string };
  wrappedByRecovery: { nonce: string; ciphertext: string };
  /** Hash of the data key id, lets a device detect a key rotation. */
  keyId: string;
  version: 1;
}

export interface EncryptedBlob {
  nonce: string;
  ciphertext: string;
}

const B64 = () => sodiumModule.base64_variants.URLSAFE_NO_PADDING;

async function b64(bytes: Uint8Array) {
  const s = await sodium();
  return s.to_base64(bytes, B64());
}
async function unb64(str: string) {
  const s = await sodium();
  return s.from_base64(str, B64());
}

// ---- Recovery key formatting: 52 base32 chars in groups of 4, e.g. "HEUL-7Q2M-…" ----
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I

export function formatRecoveryKey(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out.match(/.{1,4}/g)!.join('-');
}

export function parseRecoveryKey(text: string): Uint8Array {
  const clean = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error('Invalid recovery key');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  if (bytes.length < 32) throw new Error('Invalid recovery key');
  return new Uint8Array(bytes.slice(0, 32));
}

export interface KdfStrength {
  opslimit: number;
  memlimit: number;
}

/** INTERACTIVE limits (64 MiB, 2 passes): safe on low-end laptops and in a browser tab. */
export async function defaultKdfStrength(): Promise<KdfStrength> {
  const s = await sodium();
  return {
    opslimit: s.crypto_pwhash_OPSLIMIT_INTERACTIVE,
    memlimit: s.crypto_pwhash_MEMLIMIT_INTERACTIVE,
  };
}

async function deriveKek(passphrase: string, kdf: KdfParams): Promise<Uint8Array> {
  const s = await sodium();
  return s.crypto_pwhash(
    s.crypto_aead_xchacha20poly1305_ietf_KEYBYTES,
    passphrase.normalize('NFKC'),
    await unb64(kdf.salt),
    kdf.opslimit,
    kdf.memlimit,
    s.crypto_pwhash_ALG_ARGON2ID13,
  );
}

async function wrap(key: Uint8Array, kek: Uint8Array, ad: string) {
  const s = await sodium();
  const nonce = s.randombytes_buf(s.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const ct = s.crypto_aead_xchacha20poly1305_ietf_encrypt(key, ad, null, nonce, kek);
  return { nonce: await b64(nonce), ciphertext: await b64(ct) };
}

async function unwrap(w: { nonce: string; ciphertext: string }, kek: Uint8Array, ad: string) {
  const s = await sodium();
  try {
    return s.crypto_aead_xchacha20poly1305_ietf_decrypt(
      null,
      await unb64(w.ciphertext),
      ad,
      await unb64(w.nonce),
      kek,
    );
  } catch {
    throw new Error('WRONG_KEY');
  }
}

async function keyIdOf(dataKey: Uint8Array) {
  const s = await sodium();
  return b64(s.crypto_generichash(16, dataKey, 'heuleum-key-id'));
}

/** First-time sync setup. Returns the data key, the envelope to upload, and the recovery key to show once. */
export async function createKeys(passphrase: string, strength?: KdfStrength) {
  const s = await sodium();
  const { opslimit, memlimit } = strength ?? (await defaultKdfStrength());
  const dataKey = s.crypto_aead_xchacha20poly1305_ietf_keygen();
  const recovery = s.randombytes_buf(32);
  const kdf: KdfParams = {
    salt: await b64(s.randombytes_buf(s.crypto_pwhash_SALTBYTES)),
    opslimit,
    memlimit,
  };
  const envelope: KeyEnvelope = {
    kdf,
    wrappedByPassphrase: await wrap(dataKey, await deriveKek(passphrase, kdf), 'pass'),
    wrappedByRecovery: await wrap(dataKey, recovery, 'recovery'),
    keyId: await keyIdOf(dataKey),
    version: 1,
  };
  return { dataKey, envelope, recoveryKey: formatRecoveryKey(recovery) };
}

export async function unlockWithPassphrase(envelope: KeyEnvelope, passphrase: string) {
  return unwrap(envelope.wrappedByPassphrase, await deriveKek(passphrase, envelope.kdf), 'pass');
}

export async function unlockWithRecoveryKey(envelope: KeyEnvelope, recoveryKey: string) {
  return unwrap(envelope.wrappedByRecovery, parseRecoveryKey(recoveryKey), 'recovery');
}

/** New passphrase, same data key (e.g. after recovery). */
export async function rewrapPassphrase(
  envelope: KeyEnvelope,
  dataKey: Uint8Array,
  newPassphrase: string,
): Promise<KeyEnvelope> {
  const s = await sodium();
  const kdf = { ...envelope.kdf, salt: await b64(s.randombytes_buf(s.crypto_pwhash_SALTBYTES)) };
  return {
    ...envelope,
    kdf,
    wrappedByPassphrase: await wrap(dataKey, await deriveKek(newPassphrase, kdf), 'pass'),
  };
}

export async function encryptJson(
  dataKey: Uint8Array,
  value: unknown,
  ad: string,
): Promise<EncryptedBlob> {
  const s = await sodium();
  const nonce = s.randombytes_buf(s.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const ct = s.crypto_aead_xchacha20poly1305_ietf_encrypt(
    JSON.stringify(value),
    ad,
    null,
    nonce,
    dataKey,
  );
  return { nonce: await b64(nonce), ciphertext: await b64(ct) };
}

export async function decryptJson<T>(
  dataKey: Uint8Array,
  blob: EncryptedBlob,
  ad: string,
): Promise<T> {
  const s = await sodium();
  const plain = s.crypto_aead_xchacha20poly1305_ietf_decrypt(
    null,
    await unb64(blob.ciphertext),
    ad,
    await unb64(blob.nonce),
    dataKey,
  );
  return JSON.parse(s.to_string(plain)) as T;
}

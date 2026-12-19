/**
 * Platform layer: everything that differs between the browser and the Tauri desktop shell.
 * Features call `platform.*` and never check the platform themselves.
 */
import { IndexedDbStorage, SqliteStorage, type Storage } from '@heuleum/storage';
import { llamaCppRuntime, ollamaRuntime, WebLlmRuntime, type LlmRuntime } from '@heuleum/mul';
import type { MulModelSize } from '@heuleum/core';

export type WindowView =
  | 'main'
  | 'island'
  | 'capture'
  | 'tray'
  | 'timer'
  | 'widget-today'
  | 'widget-next'
  | 'widget-habits';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export type Os = 'macos' | 'windows' | 'linux' | 'web';
function detectOs(): Os {
  if (!isTauri) return 'web';
  const ua = navigator.userAgent;
  if (/Mac/i.test(ua)) return 'macos';
  if (/Win/i.test(ua)) return 'windows';
  return 'linux';
}
export const os: Os = detectOs();
export const isMac = os === 'macos' || (os === 'web' && /Mac|iPhone|iPad/.test(navigator.platform));
export const modKey = isMac ? '⌘' : 'Ctrl';
/** Shortcut label: ⌘K on macOS, Ctrl+K elsewhere. */
export const keyLabel = (key: string) => (isMac ? `⌘${key}` : `Ctrl+${key}`);

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

// ---------- Cross-window / cross-tab bus ----------
type BusHandler = (payload: unknown) => void;
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('heuleum') : null;
const localHandlers = new Map<string, Set<BusHandler>>();
channel?.addEventListener('message', (e: MessageEvent<{ event: string; payload: unknown }>) => {
  localHandlers.get(e.data.event)?.forEach((h) => h(e.data.payload));
});

export const bus = {
  async emit(event: string, payload?: unknown) {
    if (isTauri) {
      const { emit } = await import('@tauri-apps/api/event');
      await emit(`heuleum:${event}`, payload);
    } else {
      channel?.postMessage({ event, payload });
    }
  },
  on(event: string, handler: BusHandler): () => void {
    if (isTauri) {
      let off: (() => void) | null = null;
      let cancelled = false;
      void import('@tauri-apps/api/event').then(({ listen }) =>
        listen(`heuleum:${event}`, (e) => handler(e.payload)).then((u) =>
          cancelled ? u() : (off = u),
        ),
      );
      return () => {
        cancelled = true;
        off?.();
      };
    }
    let set = localHandlers.get(event);
    if (!set) localHandlers.set(event, (set = new Set()));
    set.add(handler);
    return () => set!.delete(handler);
  },
};

// ---------- Secrets (calendar tokens etc.) ----------
const SECRET_DB = 'heuleum-secrets';
async function webSecretKey(): Promise<CryptoKey> {
  // A non-extractable AES key kept in IndexedDB: JS can use it, but can't read or export it.
  const db = await openSecretDb();
  const existing = await idbGet<CryptoKey>(db, 'key');
  if (existing) return existing;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  await idbPut(db, 'key', key);
  return key;
}
function openSecretDb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(SECRET_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function idbGet<T>(db: IDBDatabase, k: string): Promise<T | undefined> {
  return new Promise((res, rej) => {
    const r = db.transaction('kv').objectStore('kv').get(k);
    r.onsuccess = () => res(r.result as T | undefined);
    r.onerror = () => rej(r.error);
  });
}
function idbPut(db: IDBDatabase, k: string, v: unknown): Promise<void> {
  return new Promise((res, rej) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(v, k);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

export const secrets = {
  async get(name: string): Promise<string | null> {
    if (isTauri) return invoke<string | null>('secret_get', { name });
    const db = await openSecretDb();
    const blob = await idbGet<{ iv: Uint8Array; data: ArrayBuffer }>(db, `s:${name}`);
    if (!blob) return null;
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: blob.iv as BufferSource },
      await webSecretKey(),
      blob.data,
    );
    return new TextDecoder().decode(plain);
  },
  async set(name: string, value: string | null): Promise<void> {
    if (isTauri) return invoke('secret_set', { name, value });
    const db = await openSecretDb();
    if (value === null) return idbPut(db, `s:${name}`, undefined);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      await webSecretKey(),
      new TextEncoder().encode(value),
    );
    await idbPut(db, `s:${name}`, { iv, data });
  },
};

// ---------- Platform API ----------
export const platform = {
  createStorage(): Storage {
    return isTauri ? SqliteStorage.tauri('sqlite:heuleum.db') : new IndexedDbStorage('heuleum');
  },

  /** Global capture hotkey (desktop). On the web we fall back to in-app shortcuts. */
  async registerGlobalShortcut(accelerator: string, onPress: () => void): Promise<() => void> {
    if (!isTauri) return () => {};
    const gs = await import('@tauri-apps/plugin-global-shortcut');
    const accel = accelerator.replace('Option', 'Alt');
    try {
      if (await gs.isRegistered(accel)) await gs.unregister(accel);
      await gs.register(accel, (e) => e.state === 'Pressed' && onPress());
    } catch (e) {
      console.warn('Global shortcut failed', e);
    }
    return () => void gs.unregister(accel).catch(() => {});
  },

  async notify(title: string, body: string) {
    if (isTauri) {
      const n = await import('@tauri-apps/plugin-notification');
      let ok = await n.isPermissionGranted();
      if (!ok) ok = (await n.requestPermission()) === 'granted';
      if (ok) n.sendNotification({ title, body });
      return;
    }
    if (typeof Notification === 'undefined') return;
    if (Notification.permission === 'default') await Notification.requestPermission();
    if (Notification.permission === 'granted')
      new Notification(title, { body, icon: '/icons/icon-192.png' });
  },

  async setAutostart(on: boolean) {
    if (!isTauri) return;
    const a = await import('@tauri-apps/plugin-autostart');
    if (on && !(await a.isEnabled())) await a.enable();
    if (!on && (await a.isEnabled())) await a.disable();
  },

  /** Text next to the tray icon (macOS) / tooltip (Windows). */
  async setTrayStatus(text: string | null) {
    if (isTauri) await invoke('tray_set_status', { text }).catch(() => {});
    else document.title = text ? `${text} · Heuleum` : 'Heuleum';
  },

  async showWindow(view: WindowView, show = true) {
    if (isTauri) await invoke('window_show', { label: view, show });
  },

  async setIsland(enabled: boolean) {
    if (isTauri) await invoke('window_show', { label: 'island', show: enabled });
  },

  async resizeWindow(width: number, height: number) {
    if (!isTauri) return;
    const { getCurrentWindow, LogicalSize } = await import('@tauri-apps/api/window');
    await getCurrentWindow().setSize(new LogicalSize(width, height));
  },

  async hideCurrentWindow() {
    if (!isTauri) return;
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().hide();
  },

  // ---- Focus blocking (desktop) ----
  canBlock: isTauri,
  async blockSites(domains: string[]) {
    if (isTauri) await invoke('focus_block_sites', { domains });
  },
  async unblockSites() {
    if (isTauri) await invoke('focus_unblock_sites');
  },
  async watchApps(apps: string[], task: string) {
    if (isTauri) await invoke('focus_watch_apps', { apps, task });
  },
  async unwatchApps() {
    if (isTauri) await invoke('focus_unwatch_apps');
  },

  // ---- Local AI runtime ----
  /** Desktop: bundled llama.cpp sidecar, or Ollama if installed. Web: WebLLM. */
  async localRuntime(size: MulModelSize): Promise<LlmRuntime | null> {
    if (isTauri) {
      const ollama = ollamaRuntime(size);
      if (await ollama.available()) return ollama;
      const status = await invoke<{ port: number | null; downloaded: boolean }>('mul_status', {
        size,
      }).catch(() => null);
      if (status?.port) return llamaCppRuntime(status.port, size);
      return null;
    }
    return new WebLlmRuntime(size);
  },

  /** Desktop model download (llama.cpp GGUF) with progress events `heuleum:mul-progress`. */
  async downloadModel(size: MulModelSize): Promise<void> {
    if (isTauri) await invoke('mul_download', { size });
  },
  async pauseModelDownload() {
    if (isTauri) await invoke('mul_pause');
  },
  async startModel(size: MulModelSize): Promise<number | null> {
    if (!isTauri) return null;
    return invoke<number>('mul_start', { size });
  },

  /** Desktop: local whisper.cpp sidecar transcription of a recorded WAV. */
  async transcribe(wav: Uint8Array, lang: string): Promise<string | null> {
    if (!isTauri) return null;
    return invoke<string>('whisper_transcribe', { wav: Array.from(wav), lang }).catch(() => null);
  },

  async openExternal(url: string) {
    if (isTauri) {
      const { open } = await import('@tauri-apps/plugin-shell');
      await open(url);
    } else {
      window.open(url, '_blank', 'noopener');
    }
  },
};

export function currentView(): WindowView {
  const v = new URLSearchParams(location.search).get('view');
  return (v as WindowView | null) ?? 'main';
}

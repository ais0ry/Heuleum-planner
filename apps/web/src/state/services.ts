/** App-wide singletons: storage, repo, Mul. Created once at boot. */
import {
  defaultSettings,
  SETTINGS_ID,
  type Language,
  type MulModelSize,
  type Settings,
} from '@heuleum/core';
import { Repo, type Storage } from '@heuleum/storage';
import { Autopilot, Planner, type MulTools, type LlmRuntime } from '@heuleum/mul';
import { resolveLanguage } from '@heuleum/i18n';
import { bus, platform } from '../platform';

export interface Services {
  storage: Storage;
  repo: Repo;
  autopilot: Autopilot;
  planner: Planner;
  tools: MulTools;
  runtime: () => LlmRuntime | null;
  setRuntime: (rt: LlmRuntime | null) => void;
  settings: () => Promise<Settings>;
}

let services: Services | null = null;

export function getServices(): Services {
  if (!services) throw new Error('services not initialised');
  return services;
}

async function deviceId(storage: Storage) {
  let id = await storage.getMeta<string>('deviceId');
  if (!id) {
    id = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    await storage.setMeta('deviceId', id);
  }
  return id;
}

export async function initServices(storage: Storage = platform.createStorage()): Promise<Services> {
  if (services) return services;
  await storage.init();
  const repo = new Repo(storage, await deviceId(storage));

  let settings = await repo.get('settings', SETTINGS_ID);
  if (!settings) settings = await repo.put('settings', defaultSettings());

  const getSettings = async () => (await repo.get('settings', SETTINGS_ID)) ?? defaultSettings();
  let runtime: LlmRuntime | null = null;
  let lang: Language = resolveLanguage(settings.language);
  const autopilot = new Autopilot(repo, settings.autopilot);
  const planner = new Planner(
    repo,
    autopilot,
    getSettings,
    () => runtime,
    () => lang,
  );

  // Keep autopilot level / language in step with settings.
  repo.subscribe(async (c) => {
    if (c.type === 'settings') {
      const s = await getSettings();
      autopilot.level = s.autopilot;
      lang = resolveLanguage(s.language);
    }
    // Tell other windows (island, tray, other tabs) to refresh.
    void bus.emit('changed', { type: c.type });
  });

  services = {
    storage,
    repo,
    autopilot,
    planner,
    tools: planner.tools(),
    runtime: () => runtime,
    setRuntime: (rt) => (runtime = rt),
    settings: getSettings,
  };
  return services;
}

/** Connect Mul to a local runtime if one is ready (doesn't download anything). */
export async function connectRuntime(size: MulModelSize): Promise<LlmRuntime | null> {
  const s = getServices();
  const rt = await platform.localRuntime(size);
  if (rt && (await rt.available())) {
    s.setRuntime(rt);
    return rt;
  }
  s.setRuntime(rt && 'load' in rt ? rt : null);
  return null;
}

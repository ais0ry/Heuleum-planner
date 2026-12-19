/** Focus sessions: timer state machine, logging, blocking, ambient sound. */
import { baseFields } from '@heuleum/core';
import { AmbientMixer, playChime, toast } from '@heuleum/ui';
import { i18next } from '@heuleum/i18n';
import { getServices } from '../state/services';
import { useApp, type FocusState } from '../state/store';
import { bus, platform } from '../platform';

export const ambient = new AmbientMixer();

function setFocus(f: FocusState | null) {
  useApp.getState().set({ focus: f });
  void bus.emit('focus', f);
}

export async function startFocus(opts: {
  taskId?: string | null;
  minutes?: number;
  breakMinutes?: number;
  blockSites?: boolean;
  fullscreen?: boolean;
}) {
  const s = useApp.getState();
  if (s.focus) await stopFocus(false);
  const minutes = opts.minutes ?? 25;
  const session = await getServices().repo.put('focusSession', {
    ...baseFields(),
    taskId: opts.taskId ?? null,
    start: new Date().toISOString(),
    end: null,
    plannedMinutes: minutes,
    sound: ambient.active()[0] ?? null,
    blockedSitesUsed: Boolean(opts.blockSites && platform.canBlock),
  });
  const task = opts.taskId ? s.tasks.find((t) => t.id === opts.taskId) : null;
  if (task && task.status === 'todo')
    await getServices().repo.update('task', task.id, { status: 'doing' });
  if (opts.blockSites && platform.canBlock) {
    await platform
      .blockSites(s.settings.blockedSites)
      .catch(() => toast({ tone: 'error', message: i18next.t('focus.blockPermission') }));
    if (s.settings.blockedApps.length)
      await platform.watchApps(s.settings.blockedApps, task?.title ?? i18next.t('focus.noTask'));
  }
  setFocus({
    sessionId: session.id,
    taskId: opts.taskId ?? null,
    phase: 'work',
    plannedMinutes: minutes,
    breakMinutes: opts.breakMinutes ?? (minutes >= 50 ? 10 : 5),
    endsAt: Date.now() + minutes * 60_000,
    remaining: null,
    blockSites: Boolean(opts.blockSites),
    fullscreen: opts.fullscreen ?? true,
  });
  useApp.getState().set({ tab: 'focus' });
}

export function pauseFocus() {
  const f = useApp.getState().focus;
  if (!f || f.endsAt === null) return;
  setFocus({ ...f, remaining: f.endsAt - Date.now(), endsAt: null });
}

export function resumeFocus() {
  const f = useApp.getState().focus;
  if (!f || f.remaining === null) return;
  setFocus({ ...f, endsAt: Date.now() + f.remaining, remaining: null });
}

export async function stopFocus(log = true) {
  const f = useApp.getState().focus;
  if (!f) return;
  if (log)
    await getServices().repo.update('focusSession', f.sessionId, { end: new Date().toISOString() });
  if (f.blockSites) {
    await platform.unblockSites().catch(() => {});
    await platform.unwatchApps().catch(() => {});
  }
  ambient.stopAll();
  setFocus(null);
  void platform.setTrayStatus(null);
}

/** Called every second by the app shell. Handles phase transitions. */
export async function tickFocus() {
  const f = useApp.getState().focus;
  if (!f || f.endsAt === null) return;
  const left = f.endsAt - Date.now();
  if (left > 0) return;
  if (useApp.getState().settings.sounds) playChime();
  if (f.phase === 'work') {
    await getServices().repo.update('focusSession', f.sessionId, { end: new Date().toISOString() });
    if (f.blockSites) await platform.unblockSites().catch(() => {});
    void platform.notify('Heuleum', i18next.t('focus.sessionDone'));
    toast({ tone: 'success', message: i18next.t('focus.sessionDone') });
    setFocus({
      ...f,
      phase: 'break',
      endsAt: Date.now() + f.breakMinutes * 60_000,
      remaining: null,
      blockSites: false,
    });
  } else {
    void platform.notify('Heuleum', i18next.t('focus.breakDone'));
    toast({ tone: 'info', message: i18next.t('focus.breakDone') });
    ambient.stopAll();
    setFocus(null);
  }
}

export function focusRemaining(f: FocusState): number {
  return f.endsAt !== null ? Math.max(0, f.endsAt - Date.now()) : (f.remaining ?? 0);
}

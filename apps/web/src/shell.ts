/** Side effects of the main window: timers, theme attributes, global hotkey, tray, rituals. */
import { useEffect, useState } from 'react';
import { i18next, resolveLanguage } from '@heuleum/i18n';
import { format } from 'date-fns';
import { useApp } from './state/store';
import { bindMulToasts } from './state/actions';
import { toast } from '@heuleum/ui';
import { bus, platform } from './platform';
import { focusRemaining, tickFocus } from './lib/focus';
import { checkNotifications } from './lib/notifications';
import { syncCalendars } from './lib/calendar';
import { clock } from './lib/format';
import { completeAuthDeepLink } from './lib/sync';

/** Applies theme / accent / transparency / motion to <html>; works in every window. */
export function useThemeAttributes() {
  const s = useApp((x) => x.settings);
  useEffect(() => {
    const root = document.documentElement;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = s.theme === 'dark' || (s.theme !== 'light' && mq.matches);
      root.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    root.style.setProperty('--heu-accent', s.accent);
    root.style.setProperty('--heu-glass-strength', String(s.glassIntensity));
    const osReduced = matchMedia('(prefers-reduced-transparency: reduce)').matches;
    root.dataset.transparency = s.reduceTransparency || osReduced ? 'reduced' : 'normal';
    root.dataset.motion = matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'reduced'
      : s.motion;
    root.lang = resolveLanguage(s.language);
    if (i18next.language !== root.lang) void i18next.changeLanguage(root.lang);
    localStorage.setItem('heuleum.boot', JSON.stringify({ theme: s.theme, accent: s.accent }));
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [s.theme, s.accent, s.glassIntensity, s.reduceTransparency, s.motion, s.language]);
}

interface BatteryManager extends EventTarget {
  charging: boolean;
  level: number;
}

/** True when on battery and low: the flowing background pauses to save power. */
export function useBatterySaver() {
  const [saver, setSaver] = useState(false);
  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManager> };
    if (!nav.getBattery) return;
    let battery: BatteryManager | null = null;
    const update = () => battery && setSaver(!battery.charging && battery.level < 0.2);
    void nav.getBattery().then((b) => {
      battery = b;
      update();
      b.addEventListener('chargingchange', update);
      b.addEventListener('levelchange', update);
    });
    return () => {
      battery?.removeEventListener('chargingchange', update);
      battery?.removeEventListener('levelchange', update);
    };
  }, []);
  return saver;
}

const RITUAL_KEY = 'heuleum.ritualShown';

export function useShellEffects() {
  const hotkey = useApp((s) => s.settings.captureHotkey);
  const onboarded = useApp((s) => s.settings.onboarded);
  const calendars = useApp((s) => s.calendarAccounts.length);

  // Focus timer tick + tray countdown.
  useEffect(() => {
    const i = setInterval(() => {
      void tickFocus();
      const f = useApp.getState().focus;
      void platform.setTrayStatus(f ? clock(focusRemaining(f)) : null);
    }, 1000);
    return () => clearInterval(i);
  }, []);

  // Notifications: once a minute.
  useEffect(() => {
    void checkNotifications();
    const i = setInterval(() => void checkNotifications(), 60_000);
    return () => clearInterval(i);
  }, []);

  // Calendar sync: on start and every 10 minutes while open.
  useEffect(() => {
    if (!calendars) return;
    void syncCalendars().catch(() => {});
    const i = setInterval(() => void syncCalendars().catch(() => {}), 10 * 60_000);
    return () => clearInterval(i);
  }, [calendars]);

  // Desktop: sign-in links (heuleum://auth?code=…) and the focus app reminder.
  useEffect(() => {
    const offLink = bus.on(
      'deep-link',
      (url) => void completeAuthDeepLink(String(url)).catch(() => {}),
    );
    const offApp = bus.on('focus-blocked-app', (p) => {
      const { task } = p as { task: string };
      toast({ tone: 'mul', message: i18next.t('focus.overlay', { task }) });
    });
    return () => {
      offLink();
      offApp();
    };
  }, []);

  // Mul activity toasts (autopilot changes made from anywhere).
  useEffect(() => {
    const off = bindMulToasts();
    return () => void off();
  }, []);

  // Global capture hotkey (desktop): show the capture window.
  useEffect(() => {
    let off: (() => void) | null = null;
    void platform
      .registerGlobalShortcut(hotkey, () => void platform.showWindow('capture'))
      .then((u) => (off = u));
    return () => off?.();
  }, [hotkey]);

  // Morning ritual: offered once per day when the app is first opened in the morning.
  useEffect(() => {
    if (!onboarded) return;
    const s = useApp.getState().settings;
    const now = new Date();
    const day = format(now, 'yyyy-MM-dd');
    if (localStorage.getItem(RITUAL_KEY) === day) return;
    const [h, m] = s.morningRitualTime.split(':').map(Number);
    const cur = now.getHours() * 60 + now.getMinutes();
    if (cur >= (h ?? 8) * 60 + (m ?? 0) && now.getHours() < 12) {
      localStorage.setItem(RITUAL_KEY, day);
      useApp.getState().set({ ritual: now.getDay() === s.weeklyReviewDay ? 'weekly' : 'morning' });
    }
  }, [onboarded]);
}

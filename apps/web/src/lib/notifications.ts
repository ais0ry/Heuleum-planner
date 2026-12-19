/**
 * Local notifications, checked once a minute by the shell (main window only).
 *  - Due-time and block-start alerts (once per task per time).
 *  - Smart nudges: at most one every 30 minutes, never during quiet hours.
 *  - Morning plan / evening review digests at the ritual times (once per day).
 */
import {
  dayLoad,
  eventsOnDay,
  groupToday,
  type CalendarEvent,
  type Settings,
  type Task,
} from '@heuleum/core';
import { i18next } from '@heuleum/i18n';
import { format } from 'date-fns';
import { useApp } from '../state/store';
import { platform } from '../platform';

const SENT_KEY = 'heuleum.notified';
const NUDGE_GAP = 30 * 60_000;

function loadSent(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

function saveSent(sent: Record<string, number>) {
  const cutoff = Date.now() - 3 * 86_400_000;
  for (const k of Object.keys(sent)) if (sent[k]! < cutoff) delete sent[k];
  localStorage.setItem(SENT_KEY, JSON.stringify(sent));
}

const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export function inQuietHours(
  s: Pick<Settings, 'quietHoursStart' | 'quietHoursEnd'>,
  now = new Date(),
) {
  const cur = now.getHours() * 60 + now.getMinutes();
  const a = minutesOf(s.quietHoursStart);
  const b = minutesOf(s.quietHoursEnd);
  return a <= b ? cur >= a && cur < b : cur >= a || cur < b;
}

/** Pure decision function, exported for tests. Returns the notifications to send now. */
export function dueNotifications(
  tasks: Task[],
  settings: Settings,
  sent: Record<string, number>,
  now = new Date(),
  focusing = false,
  events: CalendarEvent[] = [],
): { key: string; title: string; body: string; nudge?: boolean }[] {
  const out: { key: string; title: string; body: string; nudge?: boolean }[] = [];
  const t = i18next.t.bind(i18next);
  const ms = now.getTime();
  const quiet = inQuietHours(settings, now);
  const window = (iso: string | null) =>
    iso !== null && ms >= new Date(iso).getTime() && ms - new Date(iso).getTime() < 5 * 60_000;

  for (const task of tasks) {
    if (task.deletedAt || task.status === 'done') continue;
    if (task.scheduledStart && window(task.scheduledStart)) {
      const key = `block:${task.id}:${task.scheduledStart}`;
      if (!sent[key])
        out.push({ key, title: 'Heuleum', body: t('notify.blockStart', { title: task.title }) });
    } else if (
      task.dueAt &&
      !task.scheduledStart &&
      window(task.dueAt) &&
      new Date(task.dueAt).getHours() + new Date(task.dueAt).getMinutes() > 0
    ) {
      const key = `due:${task.id}:${task.dueAt}`;
      if (!sent[key])
        out.push({ key, title: 'Heuleum', body: t('notify.due', { title: task.title }) });
    }
  }

  const day = format(now, 'yyyy-MM-dd');
  const cur = now.getHours() * 60 + now.getMinutes();
  const ritual = (time: string, key: string, body: string) => {
    const at = minutesOf(time);
    if (cur >= at && cur < at + 30 && !sent[`${key}:${day}`])
      out.push({ key: `${key}:${day}`, title: 'Heuleum', body });
  };
  if (!quiet) {
    ritual(settings.morningRitualTime, 'morning', t('notify.morning'));
    ritual(settings.eveningRitualTime, 'evening', t('notify.evening'));
  }

  const lastNudge = Math.max(
    0,
    ...Object.entries(sent)
      .filter(([k]) => k.startsWith('nudge:'))
      .map(([, v]) => v),
  );
  if (settings.nudges && !quiet && !focusing && ms - lastNudge >= NUDGE_GAP) {
    const idle = tasks.find(
      (x) =>
        !x.deletedAt &&
        x.status === 'todo' &&
        x.scheduledStart &&
        ms - new Date(x.scheduledStart).getTime() >= 10 * 60_000 &&
        ms < new Date(x.scheduledEnd ?? x.scheduledStart).getTime(),
    );
    if (idle && !sent[`nudge:idle:${idle.id}`]) {
      out.push({
        key: `nudge:idle:${idle.id}`,
        title: 'Mul',
        body: t('notify.nudgeIdle', { title: idle.title }),
        nudge: true,
      });
    } else if (cur < minutesOf(settings.workdayEnd) && !sent[`nudge:over:${day}`]) {
      const g = groupToday(tasks, now);
      const busy = eventsOnDay(events, now).map((e) => ({
        start: new Date(e.start).getTime(),
        end: new Date(e.end).getTime(),
      }));
      const load = dayLoad(
        now,
        [...g.overdue, ...g.scheduled, ...g.anytime],
        busy,
        settings.workdayStart,
        settings.workdayEnd,
        settings.defaultEstimateMinutes,
      );
      if (load.ratio > 1.15)
        out.push({
          key: `nudge:over:${day}`,
          title: 'Mul',
          body: t('notify.nudgeOver'),
          nudge: true,
        });
    }
  }
  // Only one nudge per run, and it obeys the 30-minute gap.
  let nudged = false;
  return out.filter((n) => !n.nudge || (!nudged && (nudged = true)));
}

export async function checkNotifications(now = new Date()) {
  const s = useApp.getState();
  if (!s.loaded) return;
  const sent = loadSent();
  const list = dueNotifications(s.tasks, s.settings, sent, now, Boolean(s.focus), s.events);
  for (const n of list) {
    sent[n.key] = now.getTime();
    await platform.notify(n.title, n.body).catch(() => {});
  }
  if (list.length) saveSent(sent);
}

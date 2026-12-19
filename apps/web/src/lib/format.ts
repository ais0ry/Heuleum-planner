import { dateLocales, i18next, type Lang } from '@heuleum/i18n';
import type { Task } from '@heuleum/core';
import { differenceInCalendarDays, format, isSameDay } from 'date-fns';

export const lang = () => (i18next.language as Lang) || 'en';
export const locale = () => dateLocales[lang()] ?? dateLocales.en;

export function fmt(d: Date | string | number, pattern: string) {
  return format(typeof d === 'string' ? new Date(d) : d, pattern, { locale: locale() });
}

export const hhmm = (d: Date | string | number) => fmt(d, 'HH:mm');

/** "Today", "Tomorrow", "Fri", "12 Jan" — short relative label. */
export function dayLabel(d: Date | string, now = new Date()): string {
  const date = typeof d === 'string' ? new Date(d) : d;
  const diff = differenceInCalendarDays(date, now);
  if (diff === 0) return i18next.t('common.today');
  if (diff === 1) return i18next.t('common.tomorrow');
  if (diff === -1) return i18next.t('common.yesterday');
  if (diff > 1 && diff < 7) return fmt(date, 'EEE');
  return fmt(date, lang() === 'ko' ? 'M월 d일' : 'd MMM');
}

export function taskWhen(t: Task, now = new Date()): string | null {
  if (t.scheduledStart) {
    const s = new Date(t.scheduledStart);
    const time = hhmm(s) + (t.scheduledEnd ? `–${hhmm(t.scheduledEnd)}` : '');
    return isSameDay(s, now) ? time : `${dayLabel(s, now)} ${time}`;
  }
  if (t.dueAt) {
    const d = new Date(t.dueAt);
    const hasTime = d.getHours() !== 0 || d.getMinutes() !== 0;
    return hasTime ? `${dayLabel(d, now)} ${hhmm(d)}` : dayLabel(d, now);
  }
  return null;
}

export function minutesLabel(min: number): string {
  if (min < 60) return i18next.t('common.minutes', { count: min });
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m
    ? `${i18next.t('common.hours', { count: h })} ${i18next.t('common.minutes', { count: m })}`
    : i18next.t('common.hours', { count: h });
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function describeRepeat(rule: string | null): string | null {
  if (!rule) return null;
  const r = rule.replace(/;X-[^;]+/g, '');
  const map: Record<string, string> = {
    'FREQ=DAILY': 'task.repeatOptions.daily',
    'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR': 'task.repeatOptions.weekdays',
    'FREQ=WEEKLY': 'task.repeatOptions.weekly',
    'FREQ=MONTHLY': 'task.repeatOptions.monthly',
  };
  if (map[r]) return i18next.t(map[r]!);
  const byday = /FREQ=WEEKLY;BYDAY=([A-Z,]+)/.exec(r)?.[1];
  if (byday) {
    const idx = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
    return byday
      .split(',')
      .map((d) => fmt(new Date(2026, 0, 4 + idx.indexOf(d)), 'EEE'))
      .join(', ');
  }
  const interval = /FREQ=(DAILY|WEEKLY|MONTHLY);INTERVAL=(\d+)/.exec(r);
  if (interval) return `×${interval[2]} ${interval[1]!.toLowerCase()}`;
  return r;
}

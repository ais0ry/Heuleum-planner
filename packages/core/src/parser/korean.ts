/**
 * Minimal Korean date/time grammar (chrono-node has no `ko` locale).
 * Handles: 오늘/내일/모레/글피, N일 후, (다음주|이번주)? X요일, M월 D일,
 * (오전|오후|아침|저녁|밤|새벽|낮)? N시 (M분|반)?, HH:MM.
 */
import { addDays, setHours, setMinutes, startOfDay } from 'date-fns';

export interface KoDateMatch {
  index: number;
  end: number;
  text: string;
  date: Date;
  hasTime: boolean;
}

const WEEKDAYS: Record<string, number> = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };

const RELATIVE_DAYS: Record<string, number> = {
  오늘: 0,
  금일: 0,
  내일: 1,
  낼: 1,
  모레: 2,
  글피: 3,
};

interface Part {
  index: number;
  end: number;
  apply: (d: Date) => Date;
  kind: 'day' | 'time';
}

function collectParts(text: string, now: Date): Part[] {
  const parts: Part[] = [];
  const push = (m: RegExpExecArray, kind: Part['kind'], apply: Part['apply']) =>
    parts.push({ index: m.index, end: m.index + m[0].length, kind, apply });

  let m: RegExpExecArray | null;

  const rel = /(오늘|금일|내일|낼|모레|글피)/g;
  while ((m = rel.exec(text))) {
    const n = RELATIVE_DAYS[m[1]!] ?? 0;
    push(m, 'day', () => addDays(startOfDay(now), n));
  }

  const after = /(\d{1,3})\s*일\s*(?:후|뒤)/g;
  while ((m = after.exec(text))) {
    const n = Number(m[1]);
    push(m, 'day', () => addDays(startOfDay(now), n));
  }

  const weekday = /(다음\s*주|담주|이번\s*주)?\s*([월화수목금토일])요일/g;
  while ((m = weekday.exec(text))) {
    const target = WEEKDAYS[m[2]!]!;
    const which = m[1]?.replace(/\s/g, '');
    const today = now.getDay();
    let delta: number;
    if (which === '다음주' || which === '담주') {
      // Monday-based weeks, as Korean calendars use.
      const mondayOffset = (today + 6) % 7;
      const nextMonday = 7 - mondayOffset;
      delta = nextMonday + ((target + 6) % 7);
    } else if (which === '이번주') {
      const mondayOffset = (today + 6) % 7;
      delta = ((target + 6) % 7) - mondayOffset;
    } else {
      delta = (target - today + 7) % 7;
      if (delta === 0) delta = 7;
    }
    const start = m[1] ? m.index : m.index + (m[0].length - m[0].trimStart().length);
    parts.push({
      index: start,
      end: m.index + m[0].length,
      kind: 'day',
      apply: () => addDays(startOfDay(now), delta),
    });
  }

  const monthDay = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/g;
  while ((m = monthDay.exec(text))) {
    const month = Number(m[1]) - 1;
    const day = Number(m[2]);
    push(m, 'day', () => {
      let d = new Date(now.getFullYear(), month, day);
      if (d < startOfDay(now)) d = new Date(now.getFullYear() + 1, month, day);
      return d;
    });
  }

  const time =
    /(오전|오후|아침|저녁|밤|새벽|낮|정오)?\s*(\d{1,2})\s*시(?!간)\s*(?:(\d{1,2})\s*분(?!\s*동안)|(반))?/g;
  while ((m = time.exec(text))) {
    const period = m[1];
    let hour = Number(m[2]);
    const minute = m[4] ? 30 : m[3] ? Number(m[3]) : 0;
    if (period === '오후' || period === '저녁' || period === '밤') {
      if (hour < 12) hour += 12;
    } else if (period === '낮' || period === '정오') {
      if (hour <= 6) hour += 12;
    } else if (period === '오전' || period === '아침' || period === '새벽') {
      if (hour === 12) hour = 0;
    } else if (hour >= 1 && hour <= 7) {
      hour += 12; // bare "3시" for a task almost always means afternoon
    }
    const start = period ? m.index : m.index + (m[0].length - m[0].trimStart().length);
    parts.push({
      index: start,
      end: m.index + m[0].length,
      kind: 'time',
      apply: (d) => setMinutes(setHours(d, hour % 24), minute),
    });
  }

  const clock = /(?<!\d)(\d{1,2}):(\d{2})(?!\d)/g;
  while ((m = clock.exec(text))) {
    const hour = Number(m[1]);
    const minute = Number(m[2]);
    if (hour > 23 || minute > 59) continue;
    push(m, 'time', (d) => setMinutes(setHours(d, hour), minute));
  }

  return parts.sort((a, b) => a.index - b.index);
}

/** Returns at most one combined match (day part + time part when adjacent). */
export function parseKoreanDate(text: string, now: Date): KoDateMatch | null {
  const parts = collectParts(text, now);
  if (parts.length === 0) return null;

  // Group parts that are only separated by whitespace (e.g. "내일 저녁 7시").
  const groups: Part[][] = [];
  for (const p of parts) {
    const last = groups[groups.length - 1];
    const prev = last?.[last.length - 1];
    if (last && prev && p.index >= prev.end && /^\s*$/.test(text.slice(prev.end, p.index)))
      last.push(p);
    else if (last && prev && p.index < prev.end)
      continue; // overlapping, keep first
    else groups.push([p]);
  }
  const best = groups.sort((a, b) => b.length - a.length)[0]!;

  const dayPart = best.find((p) => p.kind === 'day');
  const timePart = best.find((p) => p.kind === 'time');
  let date = dayPart ? dayPart.apply(now) : startOfDay(now);
  if (timePart) {
    date = timePart.apply(date);
    if (!dayPart && date < now) date = addDays(date, 1);
  }
  const index = best[0]!.index;
  const end = best[best.length - 1]!.end;
  return { index, end, text: text.slice(index, end), date, hasTime: Boolean(timePart) };
}

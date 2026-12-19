/** Minimal iCalendar (RFC 5545) reader/writer for VEVENT and VTODO. */

export interface IcsComponent {
  type: 'VEVENT' | 'VTODO';
  uid: string;
  summary: string;
  description: string;
  start: Date | null;
  end: Date | null;
  due: Date | null;
  allDay: boolean;
  completed: boolean;
  rrule: string | null;
  priority: number | null;
  categories: string[];
  /** VTODO list name when exported by Reminders (X-WR-CALNAME of the file). */
  list: string | null;
}

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

function unfold(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n')
    .filter(Boolean);
}

function parseLine(line: string): Prop {
  // NAME;PARAM=a;PARAM2="b:c":VALUE — colon inside quotes doesn't end params.
  let i = 0;
  let inQuote = false;
  for (; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuote = !inQuote;
    if (ch === ':' && !inQuote) break;
  }
  const head = line.slice(0, i);
  const value = line.slice(i + 1);
  const [name, ...rawParams] = head.split(';');
  const params: Record<string, string> = {};
  for (const p of rawParams) {
    const [k, v] = p.split('=');
    if (k) params[k.toUpperCase()] = (v ?? '').replace(/^"|"$/g, '');
  }
  return { name: name!.toUpperCase(), params, value };
}

const unescape = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
const escape = (s: string) =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/([,;])/g, '\\$1');

/** Offset (ms) of `tz` at the given UTC instant, via Intl. */
function tzOffset(utc: Date, tz: string): number {
  try {
    const f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts = Object.fromEntries(f.formatToParts(utc).map((p) => [p.type, p.value]));
    const asUtc = Date.UTC(
      +parts.year!,
      +parts.month! - 1,
      +parts.day!,
      +parts.hour!,
      +parts.minute!,
      +parts.second!,
    );
    return asUtc - utc.getTime();
  } catch {
    return -utc.getTimezoneOffset() * 60_000;
  }
}

export function parseIcsDate(prop: Prop): { date: Date; allDay: boolean } | null {
  const v = prop.value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (!h || prop.params.VALUE === 'DATE')
    return { date: new Date(+y!, +mo! - 1, +d!), allDay: true };
  if (z)
    return { date: new Date(Date.UTC(+y!, +mo! - 1, +d!, +h, +mi!, +(s ?? 0))), allDay: false };
  const tz = prop.params.TZID;
  if (!tz) return { date: new Date(+y!, +mo! - 1, +d!, +h, +mi!, +(s ?? 0)), allDay: false };
  // Wall time in `tz` → UTC (two passes handle DST edges).
  const guess = Date.UTC(+y!, +mo! - 1, +d!, +h, +mi!, +(s ?? 0));
  let utc = guess - tzOffset(new Date(guess), tz);
  utc = guess - tzOffset(new Date(utc), tz);
  return { date: new Date(utc), allDay: false };
}

function parseDuration(v: string): number {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v);
  if (!m) return 0;
  const [, sign, w, d, h, mi, s] = m;
  const ms =
    (((+(w ?? 0) * 7 + +(d ?? 0)) * 24 + +(h ?? 0)) * 60 + +(mi ?? 0)) * 60_000 + +(s ?? 0) * 1000;
  return sign === '-' ? -ms : ms;
}

export function parseIcs(text: string): IcsComponent[] {
  const lines = unfold(text);
  const out: IcsComponent[] = [];
  let cur: IcsComponent | null = null;
  let duration = 0;
  let calName: string | null = null;
  let depth = 0;
  for (const line of lines) {
    const p = parseLine(line);
    if (p.name === 'X-WR-CALNAME') calName = unescape(p.value);
    if (p.name === 'BEGIN' && (p.value === 'VEVENT' || p.value === 'VTODO') && depth === 0) {
      cur = {
        type: p.value,
        uid: '',
        summary: '',
        description: '',
        start: null,
        end: null,
        due: null,
        allDay: false,
        completed: false,
        rrule: null,
        priority: null,
        categories: [],
        list: calName,
      };
      duration = 0;
      continue;
    }
    if (!cur) continue;
    if (p.name === 'BEGIN') depth++;
    if (p.name === 'END' && depth > 0) {
      depth--;
      continue;
    }
    if (depth > 0) continue; // skip VALARM etc.
    if (p.name === 'END' && (p.value === 'VEVENT' || p.value === 'VTODO')) {
      if (!cur.end && cur.start)
        cur.end = new Date(cur.start.getTime() + (duration || (cur.allDay ? 86_400_000 : 0)));
      out.push(cur);
      cur = null;
      continue;
    }
    switch (p.name) {
      case 'UID':
        cur.uid = p.value;
        break;
      case 'SUMMARY':
        cur.summary = unescape(p.value);
        break;
      case 'DESCRIPTION':
        cur.description = unescape(p.value);
        break;
      case 'DTSTART': {
        const d = parseIcsDate(p);
        if (d) {
          cur.start = d.date;
          cur.allDay = d.allDay;
        }
        break;
      }
      case 'DTEND':
        cur.end = parseIcsDate(p)?.date ?? null;
        break;
      case 'DUE':
        cur.due = parseIcsDate(p)?.date ?? null;
        break;
      case 'DURATION':
        duration = parseDuration(p.value);
        break;
      case 'STATUS':
        if (p.value === 'COMPLETED') cur.completed = true;
        break;
      case 'COMPLETED':
        cur.completed = true;
        break;
      case 'RRULE':
        cur.rrule = p.value;
        break;
      case 'PRIORITY':
        cur.priority = Number(p.value) || null;
        break;
      case 'CATEGORIES':
        cur.categories.push(
          ...p.value
            .split(',')
            .map((x) => unescape(x).trim())
            .filter(Boolean),
        );
        break;
    }
  }
  return out;
}

const icsUtc = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

export function buildIcsEvent(e: {
  uid: string;
  summary: string;
  start: Date;
  end: Date;
  description?: string;
}): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Heuleum//Planner//EN',
    'BEGIN:VEVENT',
    `UID:${e.uid}`,
    `DTSTAMP:${icsUtc(new Date())}`,
    `DTSTART:${icsUtc(e.start)}`,
    `DTEND:${icsUtc(e.end)}`,
    `SUMMARY:${escape(e.summary)}`,
    e.description ? `DESCRIPTION:${escape(e.description)}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n');
}

/** iCalendar PRIORITY (1 high … 9 low) → P1–P4. */
export function icsPriority(p: number | null): 1 | 2 | 3 | 4 {
  if (!p) return 4;
  if (p <= 2) return 1;
  if (p <= 4) return 2;
  if (p <= 6) return 3;
  return 4;
}

/** Recurrence phrases → RRULE (RFC 5545) in EN / RU / KO. */

const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

const EN_DAYS: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};
// Russian weekday stems (accusative/nominative/plural forms all share them).
const RU_DAYS: [RegExp, number][] = [
  [/^воскресен/, 0],
  [/^понедельн/, 1],
  [/^вторн/, 2],
  [/^сред/, 3],
  [/^четверг/, 4],
  [/^пятниц/, 5],
  [/^суббот/, 6],
];
const KO_DAYS: Record<string, number> = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };

export const AFTER_COMPLETION = 'X-HEULEUM-FROM=COMPLETION';

export interface RecurrenceSpan {
  start: number;
  end: number;
  value: string;
}

const L = '\\p{L}\\p{N}_';
const ws = `(?<![${L}])`;
const we = `(?![${L}])`;

function ruDay(word: string): number | null {
  const w = word.toLowerCase();
  for (const [re, d] of RU_DAYS) if (re.test(w)) return d;
  return null;
}

export function matchRecurrence(s: string): RecurrenceSpan[] {
  const out: RecurrenceSpan[] = [];
  const add = (m: RegExpExecArray, value: string) =>
    out.push({ start: m.index, end: m.index + m[0].length, value });
  let m: RegExpExecArray | null;

  // ---- English ----
  const enEveryN = new RegExp(
    `${ws}every\\s+(\\d+)\\s+(day|week|month)s?(\\s+after\\s+(?:completion|done|completing))?${we}`,
    'giu',
  );
  while ((m = enEveryN.exec(s))) {
    const freq = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY' }[m[2]!.toLowerCase() as 'day'];
    add(m, `FREQ=${freq};INTERVAL=${m[1]}${m[3] ? `;${AFTER_COMPLETION}` : ''}`);
  }
  const enDays = Object.keys(EN_DAYS).join('|');
  const enEveryDays = new RegExp(
    `${ws}every\\s+((?:${enDays})(?:\\s*(?:,|and|&)\\s*(?:${enDays}))*)${we}`,
    'giu',
  );
  while ((m = enEveryDays.exec(s))) {
    const days = m[1]!
      .toLowerCase()
      .split(/\s*(?:,|and|&)\s*/)
      .map((d) => EN_DAYS[d.trim()])
      .filter((d): d is number => d !== undefined);
    add(m, `FREQ=WEEKLY;BYDAY=${days.map((d) => BYDAY[d]).join(',')}`);
  }
  const enSimple: [RegExp, string][] = [
    [new RegExp(`${ws}(?:every\\s*day|daily)${we}`, 'giu'), 'FREQ=DAILY'],
    [
      new RegExp(`${ws}(?:every\\s+weekday|weekdays)${we}`, 'giu'),
      'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
    ],
    [new RegExp(`${ws}(?:every\\s+week|weekly)${we}`, 'giu'), 'FREQ=WEEKLY'],
    [new RegExp(`${ws}(?:every\\s+month|monthly)${we}`, 'giu'), 'FREQ=MONTHLY'],
    [new RegExp(`${ws}(?:every\\s+year|yearly|annually)${we}`, 'giu'), 'FREQ=YEARLY'],
  ];
  for (const [re, rule] of enSimple) while ((m = re.exec(s))) add(m, rule);

  // ---- Russian ----
  const ruEveryN = new RegExp(
    `${ws}кажды[ея]\\s+(\\d+)\\s+(дн[яей]|день|недел[иью]|месяц[аев]*)${we}`,
    'giu',
  );
  while ((m = ruEveryN.exec(s))) {
    const u = m[2]!.toLowerCase();
    const freq = u.startsWith('д') ? 'DAILY' : u.startsWith('н') ? 'WEEKLY' : 'MONTHLY';
    add(m, `FREQ=${freq};INTERVAL=${m[1]}`);
  }
  const ruEveryDay = new RegExp(
    `${ws}(?:по\\s+([\\p{L}]+)|кажд(?:ый|ую|ое|ые)\\s+([\\p{L}]+))${we}`,
    'giu',
  );
  while ((m = ruEveryDay.exec(s))) {
    const word = (m[1] ?? m[2])!;
    const d = ruDay(word);
    if (d !== null) add(m, `FREQ=WEEKLY;BYDAY=${BYDAY[d]}`);
    else if (/^(день|утро|вечер)$/i.test(word)) add(m, 'FREQ=DAILY');
    else if (/^недел/i.test(word)) add(m, 'FREQ=WEEKLY');
    else if (/^месяц/i.test(word)) add(m, 'FREQ=MONTHLY');
    else if (/^(будн|рабоч)/i.test(word)) add(m, 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR');
  }
  const ruSimple: [RegExp, string][] = [
    [new RegExp(`${ws}ежедневно${we}`, 'giu'), 'FREQ=DAILY'],
    [new RegExp(`${ws}еженедельно${we}`, 'giu'), 'FREQ=WEEKLY'],
    [new RegExp(`${ws}ежемесячно${we}`, 'giu'), 'FREQ=MONTHLY'],
    [new RegExp(`${ws}по\\s+будням${we}`, 'giu'), 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'],
  ];
  for (const [re, rule] of ruSimple) while ((m = re.exec(s))) add(m, rule);

  // ---- Korean ----
  const koEveryN = /(\d+)\s*(일|주|개월)\s*마다/gu;
  while ((m = koEveryN.exec(s))) {
    const freq = { 일: 'DAILY', 주: 'WEEKLY', 개월: 'MONTHLY' }[m[2] as '일'];
    add(m, `FREQ=${freq};INTERVAL=${m[1]}`);
  }
  const koWeekly = /매주\s*((?:[월화수목금토일](?:요일)?\s*[,·]?\s*)+)/gu;
  while ((m = koWeekly.exec(s))) {
    const days = [...m[1]!.replace(/요일/g, '').matchAll(/[월화수목금토일]/gu)].map(
      (x) => KO_DAYS[x[0]]!,
    );
    const text = m[0].trimEnd();
    out.push({
      start: m.index,
      end: m.index + text.length,
      value: `FREQ=WEEKLY;BYDAY=${days.map((d) => BYDAY[d]).join(',')}`,
    });
  }
  const koSimple: [RegExp, string][] = [
    [/매일/gu, 'FREQ=DAILY'],
    [/평일마다|주중\s*매일/gu, 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'],
    [/매주(?!\s*[월화수목금토일])/gu, 'FREQ=WEEKLY'],
    [/매달|매월/gu, 'FREQ=MONTHLY'],
    [/매년/gu, 'FREQ=YEARLY'],
  ];
  for (const [re, rule] of koSimple) while ((m = re.exec(s))) add(m, rule);

  return out;
}

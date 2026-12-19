/**
 * Deterministic natural-language capture parser (EN / RU / KO).
 *
 * "gym tmrw 7pm for 1h #health !2 @Fitness every monday"
 *  → title "gym", start tomorrow 19:00, 60 min, tag health, P2, project Fitness, weekly on Monday.
 *
 * Every extracted piece is returned as a `chip` with its character range in the original
 * input, so the UI can show it live and let the user click it away (`ignore`).
 */
import * as chrono from 'chrono-node';
import { addMinutes } from 'date-fns';
import type { Priority } from '../model';
import { parseKoreanDate } from './korean';
import { matchRecurrence } from './recurrence-phrases';
import { nextOccurrence } from '../recurrence';

export type ChipKind = 'date' | 'duration' | 'priority' | 'tag' | 'project' | 'recurrence';

export interface Chip {
  kind: ChipKind;
  /** Stable key used for `ignore`: `${kind}:${start}` */
  key: string;
  start: number;
  end: number;
  text: string;
  /** Normalised value: ISO date, minutes, priority number, tag/project name, RRULE. */
  value: string | number;
}

export interface ParsedCapture {
  title: string;
  dueAt: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  hasTime: boolean;
  estimateMinutes: number | null;
  priority: Priority | null;
  tags: string[];
  project: string | null;
  recurrenceRule: string | null;
  chips: Chip[];
  /** 0..1 — how sure the parser is that it understood the whole input. Mul takes over when low. */
  confidence: number;
}

export interface ParseOptions {
  now?: Date;
  /** Chip keys the user removed; their text stays in the title. */
  ignore?: Iterable<string>;
}

const L = '\\p{L}\\p{N}_';
const wordStart = `(?<![${L}])`;
const wordEnd = `(?![${L}])`;

interface Span {
  kind: ChipKind;
  start: number;
  end: number;
  value: string | number;
}

function* matchAll(re: RegExp, s: string) {
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    yield m;
    if (m[0].length === 0) re.lastIndex++;
  }
}

function unitToMinutes(n: number, unit: string): number {
  const u = unit.toLowerCase();
  if (/^(h|hr|hrs|hour|hours|ч|час|часа|часов|시간)$/.test(u)) return Math.round(n * 60);
  return Math.round(n);
}

function findSimpleSpans(s: string): Span[] {
  const spans: Span[] = [];

  // Priority: !1 … !4, p1 … p4
  for (const m of matchAll(new RegExp(`${wordStart}(?:!([1-4])|[pP]([1-4]))${wordEnd}`, 'gu'), s)) {
    spans.push({
      kind: 'priority',
      start: m.index,
      end: m.index + m[0].length,
      value: Number(m[1] ?? m[2]),
    });
  }
  // Tags: #word (any script)
  for (const m of matchAll(new RegExp(`(?<![${L}])#([${L}\\-]+)`, 'gu'), s)) {
    spans.push({
      kind: 'tag',
      start: m.index,
      end: m.index + m[0].length,
      value: m[1]!.toLowerCase(),
    });
  }
  // Project: @Name or /Name at a word start
  for (const m of matchAll(new RegExp(`(?:^|(?<=\\s))[@/]([${L}\\-]+)`, 'gu'), s)) {
    spans.push({ kind: 'project', start: m.index, end: m.index + m[0].length, value: m[1]! });
  }

  // Durations
  const durationPatterns: RegExp[] = [
    // en: "for 1h", "for 90 min", "for 1.5 hours", "for 1h30"
    new RegExp(
      `${wordStart}for\\s+(\\d+(?:[.,]\\d+)?)\\s*(h|hr|hrs|hours?|m|mins?|minutes?)(?:\\s*(\\d+)\\s*(?:m|mins?)?)?${wordEnd}`,
      'giu',
    ),
    // compact: "1h30m", "45m", "90min", "2h"
    new RegExp(`${wordStart}(\\d+(?:[.,]\\d+)?)(h|m|min|mins)(?:(\\d+)m?)?${wordEnd}`, 'giu'),
    // ru: "на 2 часа", "на 30 минут", "1 ч"
    new RegExp(
      `${wordStart}(?:на\\s+)?(\\d+(?:[.,]\\d+)?)\\s*(ч|час|часа|часов|мин|минут|минуты|минуту)${wordEnd}`,
      'giu',
    ),
    // ko: "2시간", "1시간 30분", "30분 동안"
    /(\d+(?:\.\d+)?)\s*(시간)(?:\s*(\d+)\s*분)?(?:\s*동안)?/gu,
    /(\d+)\s*(분)\s*동안/gu,
  ];
  for (const re of durationPatterns) {
    for (const m of matchAll(re, s)) {
      const n = Number(m[1]!.replace(',', '.'));
      const unit = m[2]!;
      let minutes = unitToMinutes(n, unit === '분' ? 'm' : unit);
      if (m[3]) minutes += Number(m[3]);
      if (minutes <= 0 || minutes > 24 * 60) continue;
      spans.push({ kind: 'duration', start: m.index, end: m.index + m[0].length, value: minutes });
    }
  }

  for (const r of matchRecurrence(s)) spans.push({ kind: 'recurrence', ...r });

  return spans;
}

/** Drop spans overlapping an earlier, longer span. */
function dedupe(spans: Span[]): Span[] {
  const sorted = [...spans].sort(
    (a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start,
  );
  const kept: Span[] = [];
  for (const sp of sorted) {
    if (kept.some((k) => sp.start < k.end && k.start < sp.end)) continue;
    kept.push(sp);
  }
  return kept.sort((a, b) => a.start - b.start);
}

function mask(s: string, spans: { start: number; end: number }[]): string {
  // Replace with spaces of equal UTF-16 length so indices stay valid.
  let out = s;
  for (const sp of spans)
    out = out.slice(0, sp.start) + ' '.repeat(sp.end - sp.start) + out.slice(sp.end);
  return out;
}

interface DateHit {
  start: number;
  end: number;
  date: Date;
  hasTime: boolean;
}

function findDate(masked: string, now: Date): DateHit | null {
  const hits: DateHit[] = [];
  for (const parser of [chrono.en.casual, chrono.ru.casual]) {
    for (const r of parser.parse(masked, now, { forwardDate: true })) {
      const hasTime = r.start.isCertain('hour');
      const d = r.start.date();
      if (hasTime && !r.start.isCertain('meridiem')) {
        const h = d.getHours();
        // "at 3" for a task means 15:00, not 03:00.
        if (h >= 1 && h <= 7) d.setHours(h + 12);
      }
      if (!hasTime) d.setHours(0, 0, 0, 0);
      hits.push({ start: r.index, end: r.index + r.text.length, date: d, hasTime });
    }
  }
  const ko = parseKoreanDate(masked, now);
  if (ko) hits.push({ start: ko.index, end: ko.end, date: ko.date, hasTime: ko.hasTime });
  if (hits.length === 0) return null;
  // Longest match wins (most information).
  return hits.sort((a, b) => b.end - b.start - (a.end - a.start))[0]!;
}

export function parseCapture(input: string, opts: ParseOptions = {}): ParsedCapture {
  const now = opts.now ?? new Date();
  const ignore = new Set(opts.ignore ?? []);
  const keyOf = (sp: { kind: ChipKind; start: number }) => `${sp.kind}:${sp.start}`;

  let spans = dedupe(findSimpleSpans(input)).filter((sp) => !ignore.has(keyOf(sp)));
  const dateHit = findDate(mask(input, spans), now);
  if (dateHit && !ignore.has(`date:${dateHit.start}`)) {
    spans.push({
      kind: 'date',
      start: dateHit.start,
      end: dateHit.end,
      value: dateHit.date.toISOString(),
    });
    spans = spans.sort((a, b) => a.start - b.start);
  }

  const chips: Chip[] = spans.map((sp) => ({
    ...sp,
    key: keyOf(sp),
    text: input.slice(sp.start, sp.end),
  }));

  // Title: remove chip text, tidy whitespace and dangling connectors.
  let title = mask(input, spans)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s+(at|on|by|в|к|до|에)$/iu, '')
    .replace(/^(at|on|в)\s+/iu, '')
    .trim();
  if (!title) title = input.trim();

  const get = <K extends ChipKind>(k: K) => chips.find((c) => c.kind === k);
  const durationChip = get('duration');
  const estimateMinutes = durationChip ? Number(durationChip.value) : null;
  const priorityChip = get('priority');
  const recurrenceRule = (get('recurrence')?.value as string | undefined) ?? null;

  let dueAt: string | null = null;
  let hasTime = false;
  if (dateHit && get('date')) {
    dueAt = dateHit.date.toISOString();
    hasTime = dateHit.hasTime;
  } else if (recurrenceRule) {
    const next = nextOccurrence(recurrenceRule, now, now);
    if (next) dueAt = next.toISOString();
  }

  let scheduledStart: string | null = null;
  let scheduledEnd: string | null = null;
  if (dueAt && hasTime) {
    scheduledStart = dueAt;
    scheduledEnd = addMinutes(new Date(dueAt), estimateMinutes ?? 30).toISOString();
  }

  // Confidence: share of non-space characters we either kept as a plausible title or understood.
  const leftover = title.replace(/[\s.,!?]/g, '');
  const suspicious = /\d/.test(leftover) && !dueAt; // numbers we couldn't place
  const confidence = Math.max(
    0.2,
    Math.min(1, (suspicious ? 0.5 : 1) - (title.length > 80 ? 0.2 : 0)),
  );

  return {
    title,
    dueAt,
    scheduledStart,
    scheduledEnd,
    hasTime,
    estimateMinutes,
    priority: priorityChip ? (Number(priorityChip.value) as Priority) : null,
    tags: chips.filter((c) => c.kind === 'tag').map((c) => String(c.value)),
    project: (get('project')?.value as string | undefined) ?? null,
    recurrenceRule,
    chips,
    confidence,
  };
}

import { describe, expect, it } from 'vitest';
import { parseCapture } from './parser';

// Saturday 19 Dec 2026, 10:00 local
const now = new Date(2026, 11, 19, 10, 0, 0);
const local = (iso: string | null) => (iso ? new Date(iso) : null);

describe('parseCapture — English', () => {
  it('parses "gym tmrw 7pm"', () => {
    const r = parseCapture('gym tmrw 7pm', { now });
    expect(r.title).toBe('gym');
    const d = local(r.scheduledStart)!;
    expect([d.getDate(), d.getHours()]).toEqual([20, 19]);
    expect(r.hasTime).toBe(true);
  });

  it('extracts duration, priority, tags and project', () => {
    const r = parseCapture('Essay draft tomorrow 2pm for 1h30 #uni !1 @Thesis', { now });
    expect(r.title).toBe('Essay draft');
    expect(r.estimateMinutes).toBe(90);
    expect(r.priority).toBe(1);
    expect(r.tags).toEqual(['uni']);
    expect(r.project).toBe('Thesis');
    const s = local(r.scheduledStart)!;
    const e = local(r.scheduledEnd)!;
    expect((e.getTime() - s.getTime()) / 60000).toBe(90);
  });

  it('treats bare small hours as afternoon', () => {
    const r = parseCapture('call mom friday at 3', { now });
    expect(local(r.dueAt)!.getHours()).toBe(15);
    expect(r.title).toBe('call mom');
  });

  it('parses recurrence and sets the next occurrence as due date', () => {
    const r = parseCapture('water plants every monday', { now });
    expect(r.recurrenceRule).toBe('FREQ=WEEKLY;BYDAY=MO');
    expect(r.title).toBe('water plants');
    expect(local(r.dueAt)!.getDay()).toBe(1);
  });

  it('supports "every 3 days after completion"', () => {
    const r = parseCapture('clean desk every 3 days after completion', { now });
    expect(r.recurrenceRule).toBe('FREQ=DAILY;INTERVAL=3;X-HEULEUM-FROM=COMPLETION');
    expect(r.title).toBe('clean desk');
  });

  it('respects ignored chips', () => {
    const first = parseCapture('Read p1 of the book', { now });
    const chip = first.chips.find((c) => c.kind === 'priority')!;
    const r = parseCapture('Read p1 of the book', { now, ignore: [chip.key] });
    expect(r.priority).toBeNull();
    expect(r.title).toBe('Read p1 of the book');
  });

  it('returns chips with correct ranges', () => {
    const input = 'Buy milk #home';
    const r = parseCapture(input, { now });
    const tag = r.chips.find((c) => c.kind === 'tag')!;
    expect(input.slice(tag.start, tag.end)).toBe('#home');
  });

  it('keeps plain titles untouched', () => {
    const r = parseCapture('Reply to Hansu about the deck', { now });
    expect(r.title).toBe('Reply to Hansu about the deck');
    expect(r.dueAt).toBeNull();
    expect(r.chips).toHaveLength(0);
  });
});

describe('parseCapture — Russian', () => {
  it('parses "спортзал завтра в 19:00"', () => {
    const r = parseCapture('спортзал завтра в 19:00', { now });
    expect(r.title).toBe('спортзал');
    const d = local(r.scheduledStart)!;
    expect([d.getDate(), d.getHours()]).toEqual([20, 19]);
  });

  it('parses duration, tags and weekly recurrence', () => {
    const r = parseCapture('английский на 2 часа #учёба каждый вторник', { now });
    expect(r.estimateMinutes).toBe(120);
    expect(r.tags).toEqual(['учёба']);
    expect(r.recurrenceRule).toBe('FREQ=WEEKLY;BYDAY=TU');
    expect(r.title).toBe('английский');
  });

  it('parses "ежедневно"', () => {
    expect(parseCapture('зарядка ежедневно', { now }).recurrenceRule).toBe('FREQ=DAILY');
  });
});

describe('parseCapture — Korean', () => {
  it('parses "내일 저녁 7시 헬스"', () => {
    const r = parseCapture('내일 저녁 7시 헬스', { now });
    expect(r.title).toBe('헬스');
    const d = local(r.scheduledStart)!;
    expect([d.getDate(), d.getHours()]).toEqual([20, 19]);
  });

  it('parses 오전 and 반', () => {
    const r = parseCapture('모레 오전 9시 반 회의', { now });
    const d = local(r.scheduledStart)!;
    expect([d.getDate(), d.getHours(), d.getMinutes()]).toEqual([21, 9, 30]);
    expect(r.title).toBe('회의');
  });

  it('parses 다음주 금요일 and duration', () => {
    const r = parseCapture('다음주 금요일 보고서 2시간', { now });
    expect(local(r.dueAt)!.getDate()).toBe(25);
    expect(r.estimateMinutes).toBe(120);
    expect(r.title).toBe('보고서');
  });

  it('parses 매주 월요일 recurrence', () => {
    const r = parseCapture('매주 월요일 주간 회의 #팀', { now });
    expect(r.recurrenceRule).toBe('FREQ=WEEKLY;BYDAY=MO');
    expect(r.tags).toEqual(['팀']);
    expect(r.title).toBe('주간 회의');
  });
});

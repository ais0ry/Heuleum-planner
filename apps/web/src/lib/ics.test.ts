import { describe, expect, it } from 'vitest';
import { buildIcsEvent, icsPriority, parseIcs } from './ics';

const SAMPLE = `BEGIN:VCALENDAR
VERSION:2.0
X-WR-CALNAME:Groceries
BEGIN:VEVENT
UID:abc-1
DTSTART;TZID=Asia/Seoul:20261221T090000
DTEND;TZID=Asia/Seoul:20261221T103000
SUMMARY:Stand-up\\, team
DESCRIPTION:Line one\\nLine two
BEGIN:VALARM
ACTION:DISPLAY
DESCRIPTION:Reminder
END:VALARM
END:VEVENT
BEGIN:VEVENT
UID:abc-2
DTSTART;VALUE=DATE:20261225
SUMMARY:Holiday
END:VEVENT
BEGIN:VEVENT
UID:abc-3
DTSTART:20261222T140000Z
DURATION:PT45M
SUMMARY:Long
 folded title
END:VEVENT
BEGIN:VTODO
UID:todo-1
SUMMARY:Buy milk
DUE;VALUE=DATE:20261223
PRIORITY:1
STATUS:NEEDS-ACTION
END:VTODO
END:VCALENDAR`;

describe('ics', () => {
  const items = parseIcs(SAMPLE);
  it('parses events with TZID, escapes and skips alarms', () => {
    const e = items[0]!;
    expect(e.summary).toBe('Stand-up, team');
    expect(e.description).toBe('Line one\nLine two');
    expect(e.start!.toISOString()).toBe('2026-12-21T00:00:00.000Z'); // 09:00 KST
    expect((e.end!.getTime() - e.start!.getTime()) / 60000).toBe(90);
  });
  it('parses all-day events and durations with folded lines', () => {
    expect(items[1]!.allDay).toBe(true);
    expect(items[2]!.summary).toBe('Longfolded title');
    expect((items[2]!.end!.getTime() - items[2]!.start!.getTime()) / 60000).toBe(45);
  });
  it('parses todos with list names', () => {
    const t = items[3]!;
    expect([t.type, t.summary, t.list, icsPriority(t.priority)]).toEqual([
      'VTODO',
      'Buy milk',
      'Groceries',
      1,
    ]);
  });
  it('round-trips a generated event', () => {
    const text = buildIcsEvent({
      uid: 'x',
      summary: 'Deep work; essay',
      start: new Date('2026-12-21T05:00:00Z'),
      end: new Date('2026-12-21T06:00:00Z'),
    });
    const [e] = parseIcs(text);
    expect(e!.summary).toBe('Deep work; essay');
    expect(e!.start!.toISOString()).toBe('2026-12-21T05:00:00.000Z');
  });
});

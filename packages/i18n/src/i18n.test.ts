import { describe, expect, it } from 'vitest';
import en from './locales/en.json';
import ru from './locales/ru.json';
import ko from './locales/ko.json';
import { detectLanguage } from './index';

const PLURAL = /_(zero|one|two|few|many|other)$/;
function keys(obj: unknown, prefix = ''): string[] {
  if (Array.isArray(obj)) return [prefix];
  if (obj && typeof obj === 'object') {
    return Object.entries(obj).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
  }
  return [prefix.replace(PLURAL, '')];
}
const set = (o: unknown) => [...new Set(keys(o))].sort();

describe('translations', () => {
  it('ru has exactly the same keys as en', () => expect(set(ru)).toEqual(set(en)));
  it('ko has exactly the same keys as en', () => expect(set(ko)).toEqual(set(en)));
  it('ru defines every plural form it needs', () => {
    const flat = keys(ru).length;
    expect(flat).toBeGreaterThan(0);
    const raw = JSON.stringify(ru);
    for (const base of [
      'planned',
      'rolled',
      'undoneCount',
      'splitDone',
      'importDone',
      'mulUnderstood',
    ]) {
      for (const f of ['one', 'few', 'many', 'other']) expect(raw).toContain(`"${base}_${f}"`);
    }
  });
  it('detects language from OS preferences', () => {
    expect(detectLanguage(['ko-KR', 'en'])).toBe('ko');
    expect(detectLanguage(['de-DE', 'ru-RU'])).toBe('ru');
    expect(detectLanguage(['fr'])).toBe('en');
  });
});

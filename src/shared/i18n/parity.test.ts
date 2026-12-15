import { describe, expect, it } from 'vitest';
import en from './messages/en.json';
import my from './messages/my.json';

const placeholders = (s: string): string => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
const enMap: Record<string, string> = en;
const myMap: Record<string, string> = my;

describe('message catalogs', () => {
  it('have the same keys in both languages', () => {
    expect(Object.keys(myMap).sort()).toEqual(Object.keys(enMap).sort());
  });
  it('have no empty text and the same placeholders', () => {
    for (const [key, text] of Object.entries(enMap)) {
      expect(text.trim() !== '').toBe(true);
      expect((myMap[key] ?? '').trim() !== '').toBe(true);
      expect(placeholders(myMap[key] ?? '')).toBe(placeholders(text));
    }
  });
});

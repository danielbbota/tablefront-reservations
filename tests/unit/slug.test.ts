import { describe, expect, it } from 'vitest';
import { toSlug } from '@/lib/slug';

describe('toSlug', () => {
  it('keeps the base letter of accented characters', () => {
    expect(toSlug('açoteia-pilates')).toBe('acoteia-pilates');
    expect(toSlug('Açoteia Pilates Studio')).toBe('acoteia-pilates-studio');
    expect(toSlug('São João')).toBe('sao-joao');
    expect(toSlug('Café Zürich')).toBe('cafe-zurich');
    expect(toSlug('Crème brûlée')).toBe('creme-brulee');
    expect(toSlug('Straße')).toBe('strasse');
  });

  it('collapses other characters into single hyphens and trims them', () => {
    expect(toSlug('  Girassol — Quarteira!  ')).toBe('girassol-quarteira');
    expect(toSlug('a--b__c')).toBe('a-b-c');
    expect(toSlug('---')).toBe('');
  });

  it('leaves a clean slug unchanged', () => {
    expect(toSlug('girassol-quarteira')).toBe('girassol-quarteira');
  });
});

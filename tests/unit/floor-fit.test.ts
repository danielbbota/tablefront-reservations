import { describe, expect, it } from 'vitest';
import { fitBox } from '@/lib/floor-fit';

const box = (x: number, y: number, w = 60, h = 60, rotation = 0) => ({ x, y, w, h, rotation });

describe('fitBox', () => {
  it('an empty room keeps the whole canvas', () => {
    expect(fitBox({ tables: [], elements: [] })).toBe('0 0 1000 700');
  });
  it('frames what is drawn, with a margin', () => {
    expect(fitBox({ tables: [box(100, 100), box(300, 200)], elements: [] })).toBe('76 76 308 208');
  });
  it('counts walls and never leaves the canvas', () => {
    expect(fitBox({ tables: [box(10, 10)], elements: [box(900, 650, 100, 50)] })).toBe('0 0 1000 700');
  });
  it('leaves room for a rotated table to turn', () => {
    // 60x60 at 45 degrees reaches ~42.4 from its centre (130, 130).
    expect(fitBox({ tables: [box(100, 100, 60, 60, 45)], elements: [] })).toBe('64 64 133 133');
  });
});

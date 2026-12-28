import { FLOOR_H, FLOOR_W } from './types';

/**
 * The part of the room that has something in it, with a margin: a plan drawn
 * in one corner of the canvas then fills the card instead of leaving half of
 * it empty, which is what makes the tables readable on a phone.
 */
type Box = { x: number; y: number; w: number; h: number; rotation: number };

export function fitBox(zone: { tables: Box[]; elements: Box[] }): string {
  const items = [...zone.tables, ...zone.elements];
  if (!items.length) return `0 0 ${FLOOR_W} ${FLOOR_H}`;
  const PAD = 24;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of items) {
    // A rotated shape turns around its centre: its diagonal covers every angle.
    const r = i.rotation ? Math.hypot(i.w, i.h) / 2 : 0;
    const cx = i.x + i.w / 2, cy = i.y + i.h / 2;
    x0 = Math.min(x0, r ? cx - r : i.x);
    y0 = Math.min(y0, r ? cy - r : i.y);
    x1 = Math.max(x1, r ? cx + r : i.x + i.w);
    y1 = Math.max(y1, r ? cy + r : i.y + i.h);
  }
  x0 = Math.max(0, x0 - PAD); y0 = Math.max(0, y0 - PAD);
  x1 = Math.min(FLOOR_W, x1 + PAD); y1 = Math.min(FLOOR_H, y1 + PAD);
  return `${Math.round(x0)} ${Math.round(y0)} ${Math.round(x1 - x0)} ${Math.round(y1 - y0)}`;
}

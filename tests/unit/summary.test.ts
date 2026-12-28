import { describe, expect, it } from 'vitest';
import { change, csvCell, nightsWithin, rank, summarize, summarizeStays, toCsv, type SummaryRow } from '@/lib/summary';

const row = (over: Partial<SummaryRow> = {}): SummaryRow => ({
  date: '2026-12-07', // a Monday
  time: '20:00:00',
  guests: 2,
  status: 'confirmed',
  noShow: false,
  source: 'widget',
  customerId: null,
  ...over,
});

describe('summarize', () => {
  it('counts reservations and guests, and keeps no-shows and cancellations apart', () => {
    const s = summarize(
      [row(), row({ guests: 4 }), row({ noShow: true, guests: 6 }), row({ status: 'cancelled', guests: 8 }), row({ status: 'pending_payment' })],
      new Set()
    );
    expect(s).toMatchObject({ reservations: 2, guests: 6, noShows: 1, cancellations: 1 });
    expect(s.noShowRate).toBeCloseTo(1 / 3);
  });

  it('splits customers into new and returning, each counted once, and counts walk-ins apart', () => {
    const s = summarize(
      [row({ customerId: 'a' }), row({ customerId: 'a' }), row({ customerId: 'b' }), row({ customerId: 'c' }), row()],
      new Set(['b'])
    );
    expect(s).toMatchObject({ newCustomers: 2, returningCustomers: 1, withoutCustomer: 1 });
  });

  it('a customer who only cancelled or did not show up is not a customer of the month', () => {
    const s = summarize([row({ customerId: 'a', status: 'cancelled' }), row({ customerId: 'b', noShow: true })], new Set());
    expect(s.newCustomers + s.returningCustomers).toBe(0);
  });

  it('groups by source, weekday (Monday first) and hour', () => {
    const s = summarize(
      [row(), row({ source: 'manual', date: '2026-12-13', time: '13:30:00', guests: 3 }), row({ time: null, date: '2026-12-08' })],
      new Set()
    );
    expect(s.bySource).toEqual([{ key: 'widget', count: 2 }, { key: 'manual', count: 1 }]);
    expect(s.byWeekday).toEqual([2, 2, 0, 0, 0, 0, 3]);
    expect(s.byHour).toEqual([{ hour: 13, guests: 3 }, { hour: 20, guests: 2 }]);
  });

  it('an empty month is all zeros', () => {
    expect(summarize([], new Set())).toMatchObject({ reservations: 0, guests: 0, noShowRate: 0, bySource: [], byHour: [] });
  });
});

describe('change', () => {
  it('is a whole percentage against the month before, or null with nothing to compare', () => {
    expect(change(12, 10)).toBe(20);
    expect(change(5, 10)).toBe(-50);
    expect(change(5, 0)).toBeNull();
  });
});

describe('rank', () => {
  it('groups, sums and puts the most frequent first', () => {
    const rows = [
      { id: 's1', name: 'Corte', cents: 1500 },
      { id: 's2', name: 'Barba', cents: 1000 },
      { id: 's1', name: 'Corte', cents: 1500 },
    ];
    expect(rank(rows, (r) => r.id, (r) => r.name, (r) => r.cents)).toEqual([
      { key: 's1', label: 'Corte', count: 2, cents: 3000 },
      { key: 's2', label: 'Barba', count: 1, cents: 1000 },
    ]);
  });
});

describe('stays', () => {
  it('counts only the nights inside the month', () => {
    expect(nightsWithin('2026-11-29', '2026-12-03', '2026-12-01', '2027-01-01')).toBe(2);
    expect(nightsWithin('2026-12-30', '2027-01-04', '2026-12-01', '2027-01-01')).toBe(2);
    expect(nightsWithin('2026-12-10', '2026-12-12', '2026-12-01', '2027-01-01')).toBe(2);
    expect(nightsWithin('2026-10-01', '2026-10-05', '2026-12-01', '2027-01-01')).toBe(0);
  });

  it('occupancy is nights sold over units × days; revenue and length come from the month\'s arrivals', () => {
    const s = summarizeStays(
      [
        { unitId: 'u1', checkIn: '2026-12-01', checkOut: '2026-12-11', status: 'confirmed', noShow: false, totalCents: 100000 },
        { unitId: 'u2', checkIn: '2026-11-28', checkOut: '2026-12-03', status: 'confirmed', noShow: false, totalCents: 50000 },
        { unitId: 'u2', checkIn: '2026-12-20', checkOut: '2026-12-22', status: 'cancelled', noShow: false, totalCents: 20000 },
        { unitId: 'u2', checkIn: '2026-12-24', checkOut: '2026-12-26', status: 'confirmed', noShow: true, totalCents: 20000 },
      ],
      ['u1', 'u2'],
      '2026-12-01',
      '2027-01-01'
    );
    expect(s.nights).toBe(12);
    expect(s.available).toBe(62);
    expect(s.occupancy).toBeCloseTo(12 / 62);
    expect(s.revenueCents).toBe(100000);
    expect(s.averageNights).toBe(10);
    expect(s.byUnit).toEqual([
      { unitId: 'u1', nights: 10, occupancy: 10 / 31 },
      { unitId: 'u2', nights: 2, occupancy: 2 / 31 },
    ]);
  });

  it('no units means no occupancy, not a division by zero', () => {
    expect(summarizeStays([], [], '2026-12-01', '2027-01-01')).toMatchObject({ occupancy: 0, available: 0, averageNights: 0 });
  });
});

describe('csv', () => {
  it('quotes every cell and doubles quotes', () => {
    expect(csvCell('Ana "Nini" Costa')).toBe('"Ana ""Nini"" Costa"');
    expect(csvCell(null)).toBe('""');
    expect(csvCell(4)).toBe('"4"');
  });
  it('defuses cells a spreadsheet would run as a formula', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell('+1+cmd|x')).toBe(`"'+1+cmd|x"`);
    expect(csvCell('-2+3')).toBe(`"'-2+3"`);
    expect(csvCell('@cmd')).toBe(`"'@cmd"`);
  });
  it('leaves an international phone number as it is', () => {
    expect(csvCell('+351 912 345 678')).toBe('"+351 912 345 678"');
  });
  it('writes a header, one line per row, semicolons and a BOM', () => {
    expect(toCsv(['a', 'b'], [[1, 'x;y']])).toBe('\uFEFF"a";"b"\r\n"1";"x;y"\r\n');
  });
});

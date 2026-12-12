import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { displayDate } from '@/lib/date-display';

const root = join(__dirname, '..', '..');

describe('dates read day/month/year', () => {
  it('writes an ISO date as dd/mm/yyyy', () => {
    expect(displayDate('2026-12-09')).toBe('09/12/2026');
    expect(displayDate('2027-01-31')).toBe('31/01/2027');
  });

  it('shows nothing for an empty or malformed value', () => {
    expect(displayDate('')).toBe('');
    expect(displayDate(null)).toBe('');
    expect(displayDate('12/09/2026')).toBe('');
  });

  // A bare <input type="date"> is written in the browser's own order (month
  // first on a US-English browser). Dashboard pages must use <DateField>.
  it('no dashboard page uses a bare native date input', () => {
    const files = (readdirSync(join(root, 'src', 'app'), { recursive: true }) as string[])
      .filter((f) => f.endsWith('.tsx') && !f.endsWith('date-field.tsx'))
      .map((f) => join('src', 'app', f));
    expect(files.length).toBeGreaterThan(20);
    const offenders = files.filter((f) => /type=["']date["']/.test(readFileSync(join(root, f), 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('every widget date input is wrapped in dateField()', () => {
    for (const file of ['widget.js', 'widget-appointments.js', 'widget-stays.js']) {
      const src = readFileSync(join(root, 'public', file), 'utf8');
      const inputs = [...src.matchAll(/var (\w+) = el\('input', \{[^}]*type: 'date'/g)].map((m) => m[1]);
      expect(inputs.length).toBeGreaterThan(0);
      for (const name of inputs) expect(src).toContain(`dateField(${name})`);
    }
  });
});

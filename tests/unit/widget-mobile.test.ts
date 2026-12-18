import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(join(__dirname, '..', '..', 'public', 'widget.js'), 'utf8');
const css = src.slice(src.indexOf('var CSS = ['), src.indexOf("].join('');"));

describe('booking widget on phones', () => {
  // iOS Safari zooms into any field under 16px and the host page then scrolls
  // sideways. The phone rules must come after the .9rem desktop rules to win.
  it('gives every field 16px on touch or narrow screens, after the desktop sizes', () => {
    const phone = css.indexOf('@media (pointer:coarse),(max-width:767px){');
    expect(phone).toBeGreaterThan(-1);
    expect(phone).toBeGreaterThan(css.lastIndexOf('font-size:.9rem'));
    expect(css.slice(phone)).toContain(
      '.tf-input,.tf-select,.tf-textarea,.tf-date,.tf-date>input,.tf-date>span{font-size:16px;}',
    );
  });

  it('keeps the widget inside the width of the page', () => {
    expect(css).toContain(':host{display:block;max-width:100%;overflow-x:clip;}');
  });

  it('tells the host page when a booking is confirmed', () => {
    const done = src.indexOf("el('div', { class: 'tf-done' }");
    const event = src.indexOf("mount.dispatchEvent(new CustomEvent('tablefront:booked'");
    expect(done).toBeGreaterThan(-1);
    expect(event).toBeGreaterThan(done);
    expect(src.slice(event, event + 250)).toMatch(/bubbles: true,\s+composed: true/);
  });
});

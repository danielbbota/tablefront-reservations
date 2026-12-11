import { describe, expect, it } from 'vitest';
import manifest from '@/app/manifest';
import { config } from '@/proxy';

describe('home-screen app', () => {
  it('declares a standalone app with the icons phones ask for', () => {
    const m = manifest();
    expect(m.display).toBe('standalone');
    expect(m.start_url).toBe('/');
    const icons = m.icons ?? [];
    expect(icons.some((i) => i.sizes === '192x192')).toBe(true);
    expect(icons.some((i) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true);
    expect(icons.some((i) => i.purpose === 'maskable')).toBe(true);
  });

  it('serves the manifest and icons without a session, but still gates the dashboard', () => {
    // Next compiles each matcher to an anchored regex over the pathname.
    const gate = new RegExp(`^${config.matcher[0]}$`);
    for (const open of ['/manifest.webmanifest', '/icons/icon-192.png', '/icons/apple-touch-icon.png', '/icon.svg', '/widget.js']) {
      expect(gate.test(open), open).toBe(false);
    }
    for (const gated of ['/', '/settings', '/menu', '/stays/units', '/login']) {
      expect(gate.test(gated), gated).toBe(true);
    }
  });
});

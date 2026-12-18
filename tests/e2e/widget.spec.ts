import { expect, test } from '@playwright/test';
import { isoDateFromNow, readFixture, stagingAdmin } from './fixture';

test.describe('guest booking widget (embedded on a third-party page)', () => {
  test('guest picks a date and slot, books, and the booking appears for the owner', async ({ page, baseURL }) => {
    const fx = readFixture();
    const date = isoDateFromNow(6);
    const guestName = `Widget Guest ${fx.run}`;

    // A host page on a different origin (about:blank) embedding the widget, like a restaurant site would.
    await page.setContent(`
      <!doctype html><html><body>
        <div data-tablefront-widget data-restaurant="${fx.restaurantId}"></div>
        <script src="${baseURL}/widget.js" async></script>
      </body></html>`);

    // The host page learns about the booking from an event, not by watching the DOM.
    await page.evaluate(() => {
      (window as unknown as { booked: unknown[] }).booked = [];
      document.addEventListener('tablefront:booked', (e) => {
        (window as unknown as { booked: unknown[] }).booked.push((e as CustomEvent).detail);
      });
    });

    const widget = page.locator('[data-tablefront-widget]');
    const dateInput = widget.locator('input[type="date"]');
    await expect(dateInput).toBeVisible();
    await expect(widget.getByText('Pick a date to see available times.')).toBeVisible();

    await dateInput.fill(date);
    const slots = widget.locator('.tf-slot');
    await expect(slots.first()).toBeVisible();
    await expect(slots).toHaveCount(20);

    await widget.locator('select').selectOption('3');
    await slots.filter({ hasText: '20:30' }).click();
    await widget.locator('input[type="text"]').fill(guestName);
    await widget.locator('input[type="tel"]').fill('+351 910 000 002');
    await widget.locator('input[type="email"]').fill(`widget-guest-${fx.run}@example.test`);
    await widget.locator('textarea').fill('Near the window, please');
    await widget.getByRole('button', { name: 'Book table' }).click();

    await expect(widget.getByRole('heading', { name: 'Booking confirmed!' })).toBeVisible();
    await expect(widget.getByText(`${date} at 20:30 for 3 guests`)).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { booked: unknown[] }).booked)).toEqual([
      { date, time: '20:30', party: '3 guests' },
    ]);

    const { data } = await stagingAdmin()
      .from('bookings')
      .select('restaurant_id, source, status, party_size, time_slot, date, notes, guest_lang')
      .eq('guest_name', guestName);
    expect(data).toEqual([
      {
        restaurant_id: fx.restaurantId,
        source: 'widget',
        status: 'confirmed',
        party_size: 3,
        time_slot: '20:30:00',
        date,
        notes: 'Near the window, please',
        guest_lang: 'en',
      },
    ]);

    // The confirmation replaces the form; the slot now shows 3 fewer covers to the next guest.
    await expect(dateInput).toHaveCount(0);
    const avail = await page.request.get(`${baseURL}/api/public/availability?restaurant=${fx.restaurantId}&date=${date}`);
    const body = await avail.json();
    expect(body.slots.find((s: { time: string }) => s.time === '20:30')).toEqual({ time: '20:30', remaining: 21 });
  });

  // iOS Safari zooms into any field under 16px, then the host page scrolls sideways.
  for (const width of [320, 375, 430]) {
    test(`on a ${width}px phone every field is 16px or more and nothing overflows`, async ({ browser, baseURL }) => {
      const fx = readFixture();
      const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: true, isMobile: true });
      const page = await context.newPage();
      await page.setContent(`
        <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0">
          <div data-tablefront-widget data-restaurant="${fx.restaurantId}" style="padding:0 16px"></div>
          <script src="${baseURL}/widget.js" async></script>
        </body></html>`);
      const widget = page.locator('[data-tablefront-widget]');
      await widget.locator('input[type="date"]').fill(isoDateFromNow(6));
      await expect(widget.locator('.tf-slot').first()).toBeVisible();

      const sizes = await widget.locator('input, select, textarea').evaluateAll((els) =>
        els.map((el) => parseFloat(getComputedStyle(el).fontSize)),
      );
      expect(sizes.length).toBeGreaterThanOrEqual(6);
      for (const size of sizes) expect(size).toBeGreaterThanOrEqual(16);

      const overflow = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const host = document.querySelector('[data-tablefront-widget]')!;
        const wide = [...host.shadowRoot!.querySelectorAll('*')].filter((el) => el.getBoundingClientRect().right > vw + 0.5);
        return { scroll: document.documentElement.scrollWidth - vw, wide: wide.length };
      });
      expect(overflow).toEqual({ scroll: 0, wide: 0 });
      await context.close();
    });
  }
});

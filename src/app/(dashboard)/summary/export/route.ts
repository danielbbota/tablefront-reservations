import { NextRequest, NextResponse } from 'next/server';
import { nowInTimezone } from '@/lib/availability';
import { loadBusiness } from '@/lib/business';
import { monthStart, parseMonth } from '@/lib/classes/fees';
import { displayDate } from '@/lib/date-display';
import { asLang, getT, type TKey } from '@/lib/i18n';
import { toCsv } from '@/lib/summary';
import { loadSummary } from '@/lib/summary-data';

/**
 * GET /summary/export?month=YYYY-MM — the month's reservations as a CSV file,
 * for the accountant or a spreadsheet. Read under the owner's RLS; the proxy
 * already sends anyone without a session to /login.
 */
export async function GET(req: NextRequest) {
  const { supabase, business } = await loadBusiness();
  if (!business) return new NextResponse('Not found', { status: 404 });
  const t = getT(asLang(business.language));
  const month = parseMonth(req.nextUrl.searchParams.get('month') ?? undefined) ?? monthStart(nowInTimezone(business.timezone).date);
  const data = await loadSummary(supabase, business, month);
  if (!data) return new NextResponse('Not found', { status: 404 });

  const status = (s: string, noShow: boolean) => (noShow ? t('biz.csv.noShow') : t(`status.${s}` as TKey));
  const source = (s: string) => t(`source.${s}` as TKey);
  const amount = (cents: number) => (cents / 100).toFixed(2);
  const contact = ['biz.csv.name', 'biz.csv.phone', 'biz.csv.email'] as const;

  let header: string[];
  let rows: unknown[][];
  if (data.kind === 'restaurant') {
    header = ['biz.csv.date', 'biz.csv.time', ...contact, 'biz.csv.guests', 'biz.csv.status', 'biz.csv.source'].map((k) => t(k as TKey));
    rows = data.bookings.map((b) => [
      displayDate(b.date), b.time_slot.slice(0, 5), b.guest_name, b.guest_phone, b.guest_email, b.party_size,
      status(b.status, b.service_status === 'no_show'), source(b.source),
    ]);
  } else if (data.kind === 'appointments') {
    const staff = new Map(data.staff.map((s) => [s.id, s.name]));
    header = ['biz.csv.date', 'biz.csv.time', ...contact, 'biz.csv.service', 'biz.csv.staff', 'biz.csv.price', 'biz.csv.status', 'biz.csv.source'].map((k) => t(k as TKey));
    rows = data.appointments.map((a) => [
      displayDate(a.date), a.start_time.slice(0, 5), a.guest_name, a.guest_phone, a.guest_email, a.service_name,
      staff.get(a.staff_id) ?? '', amount(a.price_cents), status(a.status, a.service_status === 'no_show'), source(a.source),
    ]);
  } else {
    const units = new Map(data.units.map((u) => [u.id, u.name]));
    header = ['biz.csv.date', 'biz.csv.checkOut', ...contact, 'biz.csv.unit', 'biz.csv.guests', 'biz.csv.total', 'biz.csv.status', 'biz.csv.source'].map((k) => t(k as TKey));
    rows = data.stays.map((s) => [
      displayDate(s.check_in), displayDate(s.check_out), s.guest_name, s.guest_phone, s.guest_email, units.get(s.unit_id) ?? '',
      s.guests, amount(s.total_cents), status(s.status, s.stay_status === 'no_show'), source(s.source),
    ]);
  }

  return new NextResponse(toCsv(header, rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="tablefront-${month.slice(0, 7)}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}

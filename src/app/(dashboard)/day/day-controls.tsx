'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import DateField from '@/app/(dashboard)/date-field';

/**
 * Calendar navigation for the day view: previous/next arrows, a native
 * date picker, and a quick "Today" button. Also silently refreshes the
 * page every 60s so new bookings appear during service without a reload.
 */
export default function DayControls({
  date,
  todayLabel,
  mode,
}: {
  date: string;
  todayLabel: string;
  mode?: string;
}) {
  const router = useRouter();
  const suffix = mode ? `&mode=${mode}` : '';

  useEffect(() => {
    const id = setInterval(() => router.refresh(), 60_000);
    return () => clearInterval(id);
  }, [router]);

  function shift(days: number) {
    const d = new Date(date + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    router.push(`/day?date=${d.toISOString().slice(0, 10)}${suffix}`);
  }

  const btn =
    'rounded-lg border border-linen bg-white px-3 py-2 text-sm font-medium text-espresso transition hover:border-caramel active:scale-95';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => shift(-1)} aria-label="Previous day" className={btn}>
        <ChevronLeft size={16} aria-hidden />
      </button>
      <DateField
        value={date}
        onChange={(e) => e.target.value && router.push(`/day?date=${e.target.value}${suffix}`)}
        className="rounded-lg border border-linen bg-white px-3 py-2 text-sm text-espresso focus:border-caramel focus:outline-none focus:ring-2 focus:ring-caramel/30"
      />
      <button type="button" onClick={() => shift(1)} aria-label="Next day" className={btn}>
        <ChevronRight size={16} aria-hidden />
      </button>
      <button
        type="button"
        onClick={() => router.push(`/day${mode ? `?mode=${mode}` : ''}`)}
        className="rounded-lg bg-caramel px-4 py-2 text-sm font-semibold text-espresso transition hover:bg-terracotta hover:text-cream active:scale-95"
      >
        {todayLabel}
      </button>
    </div>
  );
}

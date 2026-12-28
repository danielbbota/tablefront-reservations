import Link from 'next/link';
import { ChevronLeft, Code2 } from 'lucide-react';
import { saveOrderSettings } from '@/app/orders-actions';
import CopyButton from '@/components/copy-button';
import { requireBusiness } from '@/lib/business';
import { appUrl } from '@/lib/email';
import { asLang, getT } from '@/lib/i18n';
import { moneyInput } from '@/lib/money';
import { orderSettingsOf } from '@/lib/orders';
import { currencyOf } from '@/lib/types';

const input =
  'mt-1 w-full rounded-lg border border-linen bg-white px-3 py-2.5 text-base text-espresso focus:border-caramel focus:outline-none focus:ring-2 focus:ring-caramel/30 sm:text-sm';
const label = 'block text-sm font-medium text-espresso';
const hint = 'mt-1 text-xs text-espresso/50';
const toggle = 'flex min-h-11 items-center gap-2.5 text-sm text-espresso';

export default async function OrderSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const { error, saved } = await searchParams;
  const { business } = await requireBusiness('restaurant');
  const t = getT(asLang(business.language));
  const s = orderSettingsOf(business);
  const currency = currencyOf(business);
  const snippet = `<div data-tablefront-orders data-restaurant="${business.id}"></div>\n<script src="${appUrl()}/widget-orders.js" async></script>`;

  return (
    <div className="max-w-2xl">
      <Link href="/orders" className="inline-flex min-h-11 items-center gap-1 text-sm text-espresso/60 hover:text-espresso">
        <ChevronLeft size={16} aria-hidden />
        {t('ord.title')}
      </Link>
      <h1 className="mt-1 font-serif text-3xl font-semibold text-espresso">{t('ord.set.title')}</h1>
      <p className="mt-1 text-sm text-espresso/60">{t('ord.set.subtitle')}</p>

      {error && <p role="alert" className="mt-4 rounded-lg bg-wine/10 px-4 py-3 text-sm text-wine">{error}</p>}
      {saved && !error && (
        <p role="status" className="mt-4 rounded-lg bg-leaf/10 px-4 py-3 text-sm text-leaf">{t('ord.set.saved')}</p>
      )}

      <form action={saveOrderSettings} className="mt-5 space-y-5 rounded-2xl border border-linen bg-white p-5 shadow-card sm:p-6">
        <label className={`${toggle} font-semibold`}>
          <input type="checkbox" name="enabled" defaultChecked={s.enabled} className="tf-switch" />
          {t('ord.set.enabled')}
        </label>

        <div className="space-y-1 border-t border-linen pt-4">
          <label className={toggle}>
            <input type="checkbox" name="pickup" defaultChecked={s.pickup} className="tf-switch" />
            {t('ord.set.pickup')}
          </label>
          <label className={toggle}>
            <input type="checkbox" name="delivery" defaultChecked={s.delivery} className="tf-switch" />
            {t('ord.set.delivery')}
          </label>
        </div>

        <div className="grid gap-4 border-t border-linen pt-4 sm:grid-cols-2">
          <div>
            <label htmlFor="prep" className={label}>{t('ord.set.prep')}</label>
            <input id="prep" name="prep" type="number" inputMode="numeric" min={0} max={240} step={5} defaultValue={s.prepMinutes} className={input} />
            <p className={hint}>{t('ord.set.prepHint')}</p>
          </div>
          <div>
            <label htmlFor="extra" className={label}>{t('ord.set.extra')}</label>
            <input id="extra" name="extra" type="number" inputMode="numeric" min={0} max={240} step={5} defaultValue={s.deliveryExtraMinutes} className={input} />
          </div>
          <div>
            <label htmlFor="fee" className={label}>{t('ord.set.fee')} ({currency})</label>
            <input id="fee" name="fee" inputMode="decimal" defaultValue={moneyInput(s.deliveryFeeCents)} className={input} />
          </div>
          <div>
            <label htmlFor="min" className={label}>{t('ord.set.min')} ({currency})</label>
            <input id="min" name="min" inputMode="decimal" defaultValue={moneyInput(s.deliveryMinCents)} className={input} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="area" className={label}>{t('ord.set.area')}</label>
            <input id="area" name="area" maxLength={300} defaultValue={s.deliveryArea} className={input} />
            <p className={hint}>{t('ord.set.areaHint')}</p>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-espresso/50">
          {t('ord.set.hours')} {t('ord.set.menuHint')}
        </p>

        <button
          type="submit"
          className="min-h-11 w-full rounded-lg bg-espresso px-6 py-2.5 text-sm font-semibold text-cream transition hover:bg-terracotta active:scale-[0.99] sm:w-auto"
        >
          {t('settings.save')}
        </button>
      </form>

      <div className="mt-5 rounded-2xl border border-linen bg-white p-5 shadow-card sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-espresso">
            <Code2 size={14} aria-hidden className="text-caramel" />
            {t('ord.set.onWebsite')}
          </h2>
          <CopyButton text={snippet} label={t('settings.copy')} copiedLabel={t('settings.copied')} />
        </div>
        <p className="mt-1 text-xs text-espresso/50">{t('ord.set.onWebsiteHint')}</p>
        <pre className="mt-3 whitespace-pre-wrap break-all rounded-lg bg-espresso p-4 text-xs leading-relaxed text-cream md:overflow-x-auto md:whitespace-pre md:break-normal">
          {snippet}
        </pre>
      </div>
    </div>
  );
}

import Link from 'next/link';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Code2,
  EyeOff,
  ImageOff,
  Pencil,
  Plus,
  UtensilsCrossed,
} from 'lucide-react';
import { requireBusiness } from '@/lib/business';
import CopyButton from '@/components/copy-button';
import {
  deleteMenuItem,
  deleteMenuSection,
  moveMenuItem,
  moveMenuSection,
  saveMenuItem,
  saveMenuSection,
  setMenuItemAvailable,
} from '@/app/menu-actions';
import { asLang, getT, LANGS, type TKey } from '@/lib/i18n';
import {
  MENU_ALLERGENS,
  MENU_LANGS,
  MENU_TAGS,
  menuPhotoUrl,
  type MenuItem,
  type MenuSection,
} from '@/lib/menu';
import { formatMoney } from '@/lib/money';
import { currencyOf } from '@/lib/types';
import PhotoField from './photo-field';

const input =
  'mt-1 w-full rounded-lg border border-linen bg-white px-3 py-2.5 text-base text-espresso focus:border-caramel focus:outline-none focus:ring-2 focus:ring-caramel/30 sm:text-sm';
const label = 'block text-sm font-medium text-espresso';
const optional = 'font-normal text-espresso/40';
const iconButton =
  'flex h-11 w-11 items-center justify-center rounded-lg text-espresso/50 transition hover:bg-sand hover:text-espresso disabled:opacity-25 disabled:hover:bg-transparent';
const chip =
  'flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-linen bg-white px-3 py-1.5 text-xs font-medium text-espresso/70 transition has-[:checked]:border-espresso has-[:checked]:bg-espresso has-[:checked]:text-cream';

export default async function MenuPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    saved?: string;
    deleted?: string;
    item?: string;
    in?: string;
    section?: string;
  }>;
}) {
  const params = await searchParams;
  const { supabase, business } = await requireBusiness('restaurant');
  const lang = asLang(business.language);
  const t = getT(lang);
  const currency = currencyOf(business);
  const otherLangs = MENU_LANGS.filter((l) => l !== lang);

  // Both reads degrade to "no menu yet" on a database without migration 0010.
  const [{ data: sectionRows }, { data: itemRows }] = await Promise.all([
    supabase.from('menu_sections').select('*').order('sort').order('name').returns<MenuSection[]>(),
    supabase.from('menu_items').select('*').order('sort').order('name').returns<MenuItem[]>(),
  ]);
  const sections = sectionRows ?? [];
  const items = itemRows ?? [];
  const itemsOf = (sectionId: string) => items.filter((i) => i.section_id === sectionId);
  const photo = (item: MenuItem) => menuPhotoUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, item.photo_path);

  const editingItem = items.find((i) => i.id === params.item) ?? null;
  const editingSection = sections.find((s) => s.id === params.section) ?? null;
  const itemForm = sections.length > 0 && (editingItem || params.item === 'new');
  const sectionForm = !itemForm && (editingSection || params.section === 'new' || sections.length === 0);
  const formOpen = Boolean(params.item || params.section);

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://app.tablesfront.com';
  const snippet = `<div data-tablefront-menu data-restaurant="${business.id}"></div>\n<script src="${appUrl}/widget-menu.js" async></script>`;

  return (
    <div className="tf-rise">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-[1.7rem] font-semibold tracking-tight text-espresso">{t('menu.title')}</h1>
          <p className="mt-1.5 text-sm text-espresso/60">{t('menu.subtitle')}</p>
        </div>
        {sections.length > 0 && !formOpen && (
          <div className="flex flex-wrap gap-2">
            <Link
              href="/menu?section=new"
              className="flex min-h-11 items-center gap-2 rounded-lg border border-linen bg-white px-4 py-2 text-sm font-semibold text-espresso transition hover:border-caramel"
            >
              <Plus size={16} aria-hidden />
              {t('menu.addSection')}
            </Link>
            <Link
              href="/menu?item=new"
              className="flex min-h-11 items-center gap-2 rounded-lg bg-espresso px-4 py-2 text-sm font-semibold text-cream transition hover:bg-terracotta"
            >
              <Plus size={16} aria-hidden />
              {t('menu.addItem')}
            </Link>
          </div>
        )}
      </div>

      {params.error && (
        <p role="alert" className="mt-4 rounded-lg bg-wine/10 px-4 py-2.5 text-sm text-wine">
          {params.error}
        </p>
      )}
      {(params.saved || params.deleted) && (
        <p className="mt-4 rounded-lg bg-leaf/10 px-4 py-2.5 text-sm text-leaf">
          {params.deleted ? t('menu.deleted') : t('common.saved')}
        </p>
      )}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_24rem]">
        {/* ------------------------------------------------------------ list */}
        <div className={`min-w-0 space-y-6 ${formOpen ? 'hidden lg:block' : ''}`}>
          {sections.length === 0 && (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-linen bg-white p-12 text-center text-sm text-espresso/50 shadow-card">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-sand">
                <UtensilsCrossed size={24} aria-hidden className="text-caramel" />
              </span>
              {t('menu.empty')}
            </div>
          )}

          {sections.map((section, sIndex) => {
            const list = itemsOf(section.id);
            return (
              <section key={section.id} className="overflow-hidden rounded-2xl border border-linen bg-white shadow-card">
                <header className="flex items-center justify-between gap-2 border-b border-linen bg-sand/50 py-1.5 pl-5 pr-1.5">
                  <h2 className="min-w-0 truncate text-xs font-semibold uppercase tracking-wider text-espresso/70">
                    {section.name}
                    {!section.active && (
                      <span className="ml-2 inline-flex items-center gap-1 rounded-md bg-espresso/10 px-1.5 py-0.5 align-middle text-[10px] normal-case tracking-normal text-espresso/60">
                        <EyeOff size={11} aria-hidden />
                        {t('menu.hidden')}
                      </span>
                    )}
                  </h2>
                  <div className="flex shrink-0 items-center">
                    <form action={moveMenuSection.bind(null, section.id, 'up')}>
                      <button className={iconButton} disabled={sIndex === 0} aria-label={`${t('menu.moveUp')}: ${section.name}`}>
                        <ChevronUp size={18} aria-hidden />
                      </button>
                    </form>
                    <form action={moveMenuSection.bind(null, section.id, 'down')}>
                      <button
                        className={iconButton}
                        disabled={sIndex === sections.length - 1}
                        aria-label={`${t('menu.moveDown')}: ${section.name}`}
                      >
                        <ChevronDown size={18} aria-hidden />
                      </button>
                    </form>
                    <Link
                      href={`/menu?section=${section.id}`}
                      className={iconButton}
                      aria-label={`${t('menu.editSection')}: ${section.name}`}
                    >
                      <Pencil size={16} aria-hidden />
                    </Link>
                  </div>
                </header>

                {list.length === 0 && (
                  <p className="px-5 py-5 text-sm text-espresso/40">{t('menu.sectionEmpty')}</p>
                )}
                <ul className="divide-y divide-linen/60">
                  {list.map((item, index) => {
                    const src = photo(item);
                    return (
                      <li key={item.id} className="flex items-stretch gap-3 py-3 pl-4 pr-1.5 sm:pl-5">
                        <Link
                          href={`/menu?item=${item.id}`}
                          className={`flex min-w-0 flex-1 items-center gap-3.5 rounded-lg transition hover:opacity-80 ${
                            item.available ? '' : 'opacity-50'
                          }`}
                        >
                          <span className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-sand sm:h-[4.5rem] sm:w-[4.5rem]">
                            {src ? (
                              // eslint-disable-next-line @next/next/no-img-element -- thumbnails from the storage host
                              <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
                            ) : (
                              <span className="flex h-full w-full items-center justify-center text-espresso/25">
                                <ImageOff size={20} aria-hidden />
                                <span className="sr-only">{t('menu.noPhoto')}</span>
                              </span>
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline justify-between gap-3">
                              <span className="line-clamp-2 font-medium leading-snug text-espresso">{item.name}</span>
                              {item.price_cents !== null && (
                                <span className="tabular shrink-0 font-serif text-base font-semibold text-espresso">
                                  {formatMoney(item.price_cents, currency, lang)}
                                </span>
                              )}
                            </span>
                            {item.description && (
                              <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-espresso/55">
                                {item.description}
                              </span>
                            )}
                            {!item.available && (
                              <span className="mt-1 inline-block rounded-md bg-wine/10 px-1.5 py-0.5 text-[11px] font-semibold text-wine">
                                {t('menu.soldOut')}
                              </span>
                            )}
                          </span>
                        </Link>
                        <div className="flex shrink-0 flex-col justify-center sm:flex-row sm:items-center">
                          <form action={moveMenuItem.bind(null, item.id, 'up')}>
                            <button className={iconButton} disabled={index === 0} aria-label={`${t('menu.moveUp')}: ${item.name}`}>
                              <ChevronUp size={18} aria-hidden />
                            </button>
                          </form>
                          <form action={moveMenuItem.bind(null, item.id, 'down')}>
                            <button
                              className={iconButton}
                              disabled={index === list.length - 1}
                              aria-label={`${t('menu.moveDown')}: ${item.name}`}
                            >
                              <ChevronDown size={18} aria-hidden />
                            </button>
                          </form>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <Link
                  href={`/menu?item=new&in=${section.id}`}
                  className="flex min-h-12 items-center gap-2 border-t border-linen/60 px-5 text-sm font-semibold text-caramel transition hover:bg-sand/40 hover:text-terracotta"
                >
                  <Plus size={16} aria-hidden />
                  {t('menu.addItemTo')}
                </Link>
              </section>
            );
          })}
        </div>

        {/* ------------------------------------------------------------ side */}
        <div className="min-w-0 lg:sticky lg:top-24">
          {formOpen && (
            <Link
              href="/menu"
              className="mb-3 flex min-h-11 items-center gap-1.5 text-sm font-semibold text-espresso/60 transition hover:text-espresso lg:hidden"
            >
              <ArrowLeft size={16} aria-hidden />
              {t('menu.title')}
            </Link>
          )}

          {itemForm && (
            <>
              <form
                key={editingItem?.id ?? `new-${params.in ?? ''}`}
                action={saveMenuItem}
                className="space-y-4 rounded-2xl border border-linen bg-white p-5 shadow-card sm:p-6"
              >
                <h2 className="font-serif text-lg font-semibold text-espresso">
                  {editingItem ? t('menu.editItem') : t('menu.addItem')}
                </h2>
                {editingItem && <input type="hidden" name="id" value={editingItem.id} />}

                <div>
                  <span className={label}>
                    {t('menu.photo')} <span className={optional}>({t('common.optional')})</span>
                  </span>
                  <PhotoField
                    initialPath={editingItem?.photo_path ?? null}
                    initialUrl={editingItem ? photo(editingItem) : null}
                    labels={{
                      choose: t('menu.photoChoose'),
                      change: t('menu.photoChange'),
                      remove: t('menu.photoRemove'),
                      uploading: t('menu.photoUploading'),
                      hint: t('menu.photoHint'),
                      error: t('menu.photoError'),
                      alt: editingItem?.name ?? t('menu.photo'),
                    }}
                  />
                </div>

                <div>
                  <label htmlFor="item-name" className={label}>{t('common.name')}</label>
                  <input id="item-name" name="name" required maxLength={120} defaultValue={editingItem?.name} className={input} />
                </div>

                <div>
                  <label htmlFor="item-description" className={label}>
                    {t('menu.description')} <span className={optional}>({t('common.optional')})</span>
                  </label>
                  <textarea
                    id="item-description"
                    name="description"
                    rows={3}
                    maxLength={500}
                    defaultValue={editingItem?.description ?? ''}
                    className={input}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="item-price" className={label}>
                      {t('common.price')} ({currency})
                    </label>
                    <input
                      id="item-price"
                      name="price"
                      inputMode="decimal"
                      placeholder="0,00"
                      maxLength={10}
                      pattern="[0-9]{1,7}([.,][0-9]{1,2})?"
                      defaultValue={
                        editingItem?.price_cents == null ? '' : (editingItem.price_cents / 100).toFixed(2)
                      }
                      aria-describedby="item-price-hint"
                      className={input}
                    />
                  </div>
                  <div>
                    <label htmlFor="item-section" className={label}>{t('menu.section')}</label>
                    <select
                      id="item-section"
                      name="sectionId"
                      required
                      defaultValue={editingItem?.section_id ?? params.in ?? sections[0]?.id}
                      className={input}
                    >
                      {sections.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <p id="item-price-hint" className="!mt-1.5 text-xs text-espresso/50">{t('menu.priceHint')}</p>

                <label className="flex min-h-11 items-center gap-2.5 text-sm text-espresso">
                  <input type="checkbox" name="available" defaultChecked={editingItem?.available ?? true} className="tf-switch" />
                  {t('menu.available')}
                </label>

                <fieldset>
                  <legend className={label}>
                    {t('menu.tags')} <span className={optional}>({t('common.optional')})</span>
                  </legend>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {MENU_TAGS.map((tag) => (
                      <label key={tag} className={chip}>
                        <input
                          type="checkbox"
                          name="tags"
                          value={tag}
                          defaultChecked={editingItem?.tags?.includes(tag)}
                          className="sr-only"
                        />
                        {t(`menu.tag.${tag}` as TKey)}
                      </label>
                    ))}
                  </div>
                </fieldset>

                <details className="rounded-lg border border-linen" open={(editingItem?.allergens?.length ?? 0) > 0}>
                  <summary className="flex min-h-11 cursor-pointer items-center px-3.5 text-sm font-medium text-espresso">
                    {t('menu.allergens')}
                    {(editingItem?.allergens?.length ?? 0) > 0 && (
                      <span className="tabular ml-2 rounded-full bg-sand px-2 py-0.5 text-xs text-espresso/70">
                        {editingItem!.allergens.length}
                      </span>
                    )}
                  </summary>
                  <div className="flex flex-wrap gap-2 px-3.5 pb-3.5">
                    {MENU_ALLERGENS.map((allergen) => (
                      <label key={allergen} className={chip}>
                        <input
                          type="checkbox"
                          name="allergens"
                          value={allergen}
                          defaultChecked={editingItem?.allergens?.includes(allergen)}
                          className="sr-only"
                        />
                        {t(`menu.allergen.${allergen}` as TKey)}
                      </label>
                    ))}
                  </div>
                </details>

                <details className="rounded-lg border border-linen">
                  <summary className="flex min-h-11 cursor-pointer items-center px-3.5 text-sm font-medium text-espresso">
                    {t('menu.translations')}
                    <span className="ml-2 text-xs font-normal uppercase text-espresso/40">{otherLangs.join(' · ')}</span>
                  </summary>
                  <div className="space-y-4 px-3.5 pb-3.5">
                    <p className="text-xs text-espresso/50">{t('menu.translationsHint')}</p>
                    {otherLangs.map((l) => (
                      <div key={l} className="space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-espresso/60">{LANGS[l]}</p>
                        <input
                          name={`name_${l}`}
                          lang={l}
                          maxLength={120}
                          placeholder={t('common.name')}
                          aria-label={`${t('common.name')} (${LANGS[l]})`}
                          defaultValue={editingItem?.translations?.[l]?.name ?? ''}
                          className={input}
                        />
                        <textarea
                          name={`description_${l}`}
                          lang={l}
                          rows={2}
                          maxLength={500}
                          placeholder={t('menu.description')}
                          aria-label={`${t('menu.description')} (${LANGS[l]})`}
                          defaultValue={editingItem?.translations?.[l]?.description ?? ''}
                          className={input}
                        />
                      </div>
                    ))}
                  </div>
                </details>

                <button className="min-h-12 w-full rounded-lg bg-espresso px-4 py-2.5 text-sm font-semibold text-cream transition hover:bg-terracotta active:scale-[0.99]">
                  {editingItem ? t('form.save') : t('menu.addItem')}
                </button>
                <Link
                  href="/menu"
                  className="block min-h-11 content-center text-center text-sm font-semibold text-espresso/50 transition hover:text-espresso"
                >
                  {t('common.cancel')}
                </Link>
              </form>

              {editingItem && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1">
                  <form action={setMenuItemAvailable.bind(null, editingItem.id, !editingItem.available)}>
                    <button className="min-h-11 text-sm font-semibold text-espresso/70 transition hover:text-espresso">
                      {editingItem.available ? t('menu.markSoldOut') : t('menu.markAvailable')}
                    </button>
                  </form>
                  <form action={deleteMenuItem.bind(null, editingItem.id)}>
                    <button className="min-h-11 text-sm font-semibold text-wine transition hover:opacity-70">
                      {t('menu.deleteItem')}
                    </button>
                  </form>
                </div>
              )}
            </>
          )}

          {sectionForm && (
            <>
              <form
                key={editingSection?.id ?? 'new-section'}
                action={saveMenuSection}
                className="space-y-4 rounded-2xl border border-linen bg-white p-5 shadow-card sm:p-6"
              >
                <h2 className="font-serif text-lg font-semibold text-espresso">
                  {editingSection ? t('menu.editSection') : t('menu.addSection')}
                </h2>
                {editingSection && <input type="hidden" name="id" value={editingSection.id} />}
                <div>
                  <label htmlFor="section-name" className={label}>{t('menu.sectionName')}</label>
                  <input
                    id="section-name"
                    name="name"
                    required
                    maxLength={80}
                    defaultValue={editingSection?.name}
                    className={input}
                  />
                </div>
                <div>
                  <label htmlFor="section-description" className={label}>
                    {t('menu.description')} <span className={optional}>({t('common.optional')})</span>
                  </label>
                  <textarea
                    id="section-description"
                    name="description"
                    rows={2}
                    maxLength={300}
                    defaultValue={editingSection?.description ?? ''}
                    className={input}
                  />
                </div>
                <label className="flex min-h-11 items-center gap-2.5 text-sm text-espresso">
                  <input type="checkbox" name="active" defaultChecked={editingSection?.active ?? true} className="tf-switch" />
                  {t('menu.sectionVisible')}
                </label>
                <details className="rounded-lg border border-linen">
                  <summary className="flex min-h-11 cursor-pointer items-center px-3.5 text-sm font-medium text-espresso">
                    {t('menu.translations')}
                    <span className="ml-2 text-xs font-normal uppercase text-espresso/40">{otherLangs.join(' · ')}</span>
                  </summary>
                  <div className="space-y-2 px-3.5 pb-3.5">
                    <p className="text-xs text-espresso/50">{t('menu.translationsHint')}</p>
                    {otherLangs.map((l) => (
                      <input
                        key={l}
                        name={`name_${l}`}
                        lang={l}
                        maxLength={80}
                        placeholder={LANGS[l]}
                        aria-label={`${t('menu.sectionName')} (${LANGS[l]})`}
                        defaultValue={editingSection?.translations?.[l]?.name ?? ''}
                        className={input}
                      />
                    ))}
                  </div>
                </details>
                <button className="min-h-12 w-full rounded-lg bg-espresso px-4 py-2.5 text-sm font-semibold text-cream transition hover:bg-terracotta active:scale-[0.99]">
                  {editingSection ? t('form.save') : t('menu.addSection')}
                </button>
                {sections.length > 0 && (
                  <Link
                    href="/menu"
                    className="block min-h-11 content-center text-center text-sm font-semibold text-espresso/50 transition hover:text-espresso"
                  >
                    {t('common.cancel')}
                  </Link>
                )}
              </form>
              {editingSection && (
                <form action={deleteMenuSection.bind(null, editingSection.id)} className="mt-3 px-1 text-right">
                  <button className="min-h-11 text-sm font-semibold text-wine transition hover:opacity-70">
                    {t('menu.deleteSection')}
                  </button>
                  <p className="text-xs text-espresso/50">{t('menu.deleteSectionHint')}</p>
                </form>
              )}
            </>
          )}

          {!formOpen && sections.length > 0 && (
            <div className="rounded-2xl border border-linen bg-white p-5 shadow-card sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-espresso">
                  <Code2 size={14} aria-hidden className="text-caramel" />
                  {t('menu.onWebsite')}
                </h2>
                <CopyButton text={snippet} label={t('settings.copy')} copiedLabel={t('settings.copied')} />
              </div>
              <p className="mt-1 text-xs text-espresso/50">{t('menu.onWebsiteHint')}</p>
              <pre className="mt-3 whitespace-pre-wrap break-all rounded-lg md:overflow-x-auto md:whitespace-pre md:break-normal bg-espresso p-4 text-xs leading-relaxed text-cream">
                {snippet}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

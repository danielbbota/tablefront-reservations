import Link from 'next/link';
import { Clock, Dumbbell, MapPin, User, Users } from 'lucide-react';
import { requireBusiness } from '@/lib/business';
import {
  addOneOffSession,
  addSchedule,
  deleteClassType,
  deleteSchedule,
  saveClassType,
  updateSchedule,
} from '@/app/classes-actions';
import { normalizeSlot, nowInTimezone } from '@/lib/availability';
import { asLang, getT, type TKey } from '@/lib/i18n';
import type { ClassSchedule, ClassType, Staff } from '@/lib/types';
import DateField from '@/app/(dashboard)/date-field';

const input =
  'mt-1 w-full rounded-lg border border-linen bg-white px-3 py-2.5 text-sm text-espresso focus:border-caramel focus:outline-none focus:ring-2 focus:ring-caramel/30';
const label = 'block text-sm font-medium text-espresso';
const card = 'rounded-2xl border border-linen bg-white shadow-card';
const primary =
  'min-h-11 w-full rounded-lg bg-espresso px-4 py-2.5 text-sm font-semibold text-cream transition hover:bg-terracotta active:scale-[0.99]';
const optional = 'font-normal text-espresso/50';

/** Preset colours for new classes (brand palette first). */
const COLORS = ['#c9954a', '#8c4225', '#4a7c4e', '#7c3a3a', '#3f6f8f', '#7a5c99', '#b8683a', '#4f7f78'];

/** Monday first, the way a timetable is read. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

/** What is taught (class types), when (the weekly timetable) and one-off classes. */
export default async function ClassSetupPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    saved?: string;
    deleted?: string;
    removed?: string;
    edit?: string;
    slot?: string;
  }>;
}) {
  const { error, saved, deleted, removed, edit, slot } = await searchParams;
  const { supabase, business } = await requireBusiness('classes');
  const t = getT(asLang(business.language));
  const today = nowInTimezone(business.timezone).date;

  const [{ data: typeRows }, { data: scheduleRows }, { data: staffRows }] = await Promise.all([
    supabase.from('class_types').select('*').order('sort').order('name').returns<ClassType[]>(),
    supabase.from('class_schedules').select('*').order('start_time').returns<ClassSchedule[]>(),
    supabase.from('staff').select('*').order('sort').order('name').returns<Staff[]>(),
  ]);
  const types = typeRows ?? [];
  const schedules = scheduleRows ?? [];
  const staff = staffRows ?? [];
  const activeStaff = staff.filter((s) => s.active);
  const typeById = new Map(types.map((c) => [c.id, c]));
  const staffName = new Map(staff.map((s) => [s.id, s.name]));

  const editing = types.find((c) => c.id === edit) ?? null;
  const editingSlot = schedules.find((s) => s.id === slot) ?? null;
  const notice = deleted
    ? t('cls.types.deleted')
    : removed
      ? t('cls.sched.removed')
      : saved
        ? t('common.saved')
        : null;

  const teacherSelect = (id: string, value: string | null) => (
    <div>
      <label htmlFor={id} className={label}>{t('cls.teacher')}</label>
      <select id={id} name="staffId" defaultValue={value ?? ''} className={input}>
        <option value="">{t('cls.sched.anyTeacher')}</option>
        {activeStaff.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </div>
  );

  const typeSelect = (id: string) => (
    <div>
      <label htmlFor={id} className={label}>{t('cls.class')}</label>
      <select id={id} name="typeId" required defaultValue="" className={input}>
        <option value="" disabled>
          —
        </option>
        {types.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="tf-rise">
      <h1 className="font-serif text-[1.7rem] font-semibold tracking-tight text-espresso">{t('cls.types.title')}</h1>
      <p className="mt-1.5 max-w-2xl text-sm text-espresso/60">{t('cls.types.subtitle')}</p>

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-wine/10 px-4 py-2.5 text-sm text-wine">
          {error}
        </p>
      )}
      {notice && <p className="mt-4 rounded-lg bg-leaf/10 px-4 py-2.5 text-sm text-leaf">{notice}</p>}

      {/* ------------------------------------------------------------ class types */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div>
          {types.length === 0 ? (
            <div className={`${card} flex flex-col items-center gap-3 p-14 text-center text-sm text-espresso/60`}>
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-sand">
                <Dumbbell size={24} aria-hidden className="text-caramel" />
              </span>
              {t('cls.types.empty')}
            </div>
          ) : (
            <ul className={`${card} divide-y divide-linen/60 overflow-hidden`}>
              {types.map((c) => {
                const perWeek = schedules.filter((s) => s.class_type_id === c.id && s.active).length;
                return (
                  <li
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-sand/30"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span aria-hidden className="h-9 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: c.color }} />
                      <div className="min-w-0">
                        <p className="font-medium text-espresso">
                          {c.name}
                          {c.level && <span className="ml-2 text-xs font-normal text-espresso/60">{c.level}</span>}
                          {!c.active && (
                            <span className="ml-2 rounded-md bg-espresso/10 px-1.5 py-0.5 text-xs font-semibold text-espresso/60">
                              {t('common.inactive')}
                            </span>
                          )}
                        </p>
                        <p className="tabular mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-espresso/60">
                          <span className="flex items-center gap-1">
                            <Clock size={12} aria-hidden />
                            {t('appt.minutes', { n: String(c.duration_minutes) })}
                          </span>
                          <span className="flex items-center gap-1">
                            <Users size={12} aria-hidden />
                            {c.capacity}
                          </span>
                          <span>
                            {perWeek ? t('cls.types.perWeek', { n: String(perWeek) }) : t('cls.types.notScheduled')}
                          </span>
                        </p>
                      </div>
                    </div>
                    <Link
                      href={`/classes/setup?edit=${c.id}`}
                      className="min-h-11 content-center text-xs font-semibold text-terracotta transition hover:text-espresso"
                    >
                      {t('common.edit')}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div>
          <form key={editing?.id ?? 'new'} action={saveClassType} className={`${card} space-y-4 p-6`}>
            <h2 className="font-serif text-lg font-semibold text-espresso">
              {editing ? t('cls.types.edit') : t('cls.types.add')}
            </h2>
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <div>
              <label htmlFor="name" className={label}>{t('common.name')}</label>
              <input id="name" name="name" required maxLength={120} defaultValue={editing?.name} className={input} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="duration" className={label}>{t('cls.types.duration')}</label>
                <input
                  id="duration"
                  name="duration"
                  type="number"
                  min={5}
                  max={480}
                  step={5}
                  required
                  defaultValue={editing?.duration_minutes ?? 60}
                  className={input}
                />
              </div>
              <div>
                <label htmlFor="capacity" className={label}>{t('cls.types.capacity')}</label>
                <input
                  id="capacity"
                  name="capacity"
                  type="number"
                  min={1}
                  max={500}
                  required
                  defaultValue={editing?.capacity ?? 10}
                  className={input}
                />
              </div>
            </div>
            <div>
              <label htmlFor="level" className={label}>
                {t('cls.types.level')} <span className={optional}>({t('common.optional')})</span>
              </label>
              <input id="level" name="level" maxLength={60} defaultValue={editing?.level ?? ''} className={input} />
              <p className="mt-1 text-xs text-espresso/60">{t('cls.types.levelHint')}</p>
            </div>
            <div>
              <label htmlFor="description" className={label}>
                {t('cls.types.description')} <span className={optional}>({t('common.optional')})</span>
              </label>
              <textarea
                id="description"
                name="description"
                rows={2}
                maxLength={300}
                defaultValue={editing?.description ?? ''}
                className={input}
              />
            </div>
            <fieldset>
              <legend className={label}>{t('cls.types.color')}</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {COLORS.map((c, i) => (
                  <label key={c} className="cursor-pointer">
                    <input
                      type="radio"
                      name="color"
                      value={c}
                      defaultChecked={editing ? editing.color.toLowerCase() === c : i === types.length % COLORS.length}
                      className="peer sr-only"
                    />
                    <span
                      aria-label={c}
                      className="block h-8 w-8 rounded-full ring-offset-2 ring-offset-white transition peer-checked:ring-2 peer-checked:ring-espresso peer-focus-visible:ring-2 peer-focus-visible:ring-terracotta"
                      style={{ backgroundColor: c }}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
            {editing && (
              <label className="flex items-center gap-2.5 text-sm text-espresso">
                <input type="checkbox" name="active" defaultChecked={editing.active} className="tf-switch" />
                {t('cls.types.active')}
              </label>
            )}
            <button className={primary}>{editing ? t('form.save') : t('cls.types.add')}</button>
            {editing && (
              <Link
                href="/classes/setup"
                className="block min-h-9 content-center text-center text-xs font-semibold text-espresso/60 transition hover:text-espresso"
              >
                {t('common.cancel')}
              </Link>
            )}
          </form>
          {editing && (
            <form action={deleteClassType.bind(null, editing.id)} className="mt-3 text-right">
              <button className="min-h-9 text-xs font-semibold text-wine transition hover:opacity-70">
                {t('cls.types.delete')}
              </button>
              <p className="text-xs text-espresso/60">{t('cls.types.deleteHint')}</p>
            </form>
          )}
        </div>
      </div>

      {/* ------------------------------------------------------- weekly timetable */}
      {types.length > 0 && (
        <>
          <h2 id="timetable" className="mt-12 scroll-mt-24 font-serif text-xl font-semibold text-espresso">
            {t('cls.sched.title')}
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm text-espresso/60">{t('cls.sched.hint')}</p>

          <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_22rem]">
            <div>
              {schedules.length === 0 ? (
                <p className={`${card} p-10 text-center text-sm text-espresso/60`}>{t('cls.sched.empty')}</p>
              ) : (
                <div className="space-y-3">
                  {WEEK.filter((d) => schedules.some((s) => s.day_of_week === d)).map((d) => (
                    <section key={d} className={`${card} overflow-hidden`}>
                      <header className="border-b border-linen bg-sand/50 px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-espresso/70">
                        {t(`days.${d}` as TKey)}
                      </header>
                      <ul className="divide-y divide-linen/60">
                        {schedules
                          .filter((s) => s.day_of_week === d)
                          .map((s) => {
                            const type = typeById.get(s.class_type_id);
                            const ended = s.end_date !== null && s.end_date < today;
                            return (
                              <li key={s.id}>
                                <Link
                                  href={`/classes/setup?slot=${s.id}#timetable`}
                                  aria-current={editingSlot?.id === s.id ? 'true' : undefined}
                                  className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 transition-colors hover:bg-sand/30 ${
                                    editingSlot?.id === s.id ? 'bg-caramel/10' : ''
                                  } ${ended ? 'opacity-50' : ''}`}
                                >
                                  <span className="tabular w-12 text-sm font-semibold text-espresso">
                                    {normalizeSlot(s.start_time)}
                                  </span>
                                  <span
                                    aria-hidden
                                    className="h-5 w-1.5 rounded-full"
                                    style={{ backgroundColor: type?.color ?? '#c9954a' }}
                                  />
                                  <span className="font-medium text-espresso">{type?.name ?? '—'}</span>
                                  <span className="flex flex-wrap items-center gap-x-3 text-xs text-espresso/60">
                                    <span className="flex items-center gap-1">
                                      <User size={12} aria-hidden />
                                      {s.staff_id ? staffName.get(s.staff_id) : t('cls.sched.anyTeacher')}
                                    </span>
                                    <span className="tabular flex items-center gap-1">
                                      <Users size={12} aria-hidden />
                                      {s.capacity ?? type?.capacity}
                                    </span>
                                    {s.location && (
                                      <span className="flex items-center gap-1">
                                        <MapPin size={12} aria-hidden />
                                        {s.location}
                                      </span>
                                    )}
                                    {s.end_date && (
                                      <span className="tabular">
                                        {t('cls.sched.until')} {s.end_date}
                                      </span>
                                    )}
                                  </span>
                                </Link>
                              </li>
                            );
                          })}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-6">
              {editingSlot ? (
                <div>
                  <form
                    key={editingSlot.id}
                    action={updateSchedule.bind(null, editingSlot.id)}
                    className={`${card} space-y-4 p-6`}
                  >
                    <div>
                      <h3 className="font-serif text-lg font-semibold text-espresso">{t('cls.sched.edit')}</h3>
                      <p className="mt-1 text-sm text-espresso/70">
                        {typeById.get(editingSlot.class_type_id)?.name} ·{' '}
                        {t(`days.${editingSlot.day_of_week}` as TKey)} · {normalizeSlot(editingSlot.start_time)}
                      </p>
                    </div>
                    {teacherSelect('slotStaff', editingSlot.staff_id)}
                    <div>
                      <label htmlFor="slotCapacity" className={label}>{t('cls.sched.capacity')}</label>
                      <input
                        id="slotCapacity"
                        name="capacity"
                        type="number"
                        min={1}
                        max={500}
                        defaultValue={editingSlot.capacity ?? ''}
                        className={input}
                      />
                    </div>
                    <div>
                      <label htmlFor="slotLocation" className={label}>
                        {t('cls.room')} <span className={optional}>({t('common.optional')})</span>
                      </label>
                      <input
                        id="slotLocation"
                        name="location"
                        maxLength={80}
                        defaultValue={editingSlot.location ?? ''}
                        className={input}
                      />
                    </div>
                    <div>
                      <label htmlFor="slotEnd" className={label}>
                        {t('cls.sched.until')} <span className={optional}>({t('common.optional')})</span>
                      </label>
                      <DateField
                        id="slotEnd"
                        name="endDate"
                        min={editingSlot.start_date}
                        defaultValue={editingSlot.end_date ?? ''}
                        className={input}
                      />
                    </div>
                    <button className={primary}>{t('form.save')}</button>
                    <Link
                      href="/classes/setup#timetable"
                      className="block min-h-9 content-center text-center text-xs font-semibold text-espresso/60 transition hover:text-espresso"
                    >
                      {t('common.cancel')}
                    </Link>
                  </form>
                  <form action={deleteSchedule.bind(null, editingSlot.id)} className="mt-3 text-right">
                    <button className="min-h-9 text-xs font-semibold text-wine transition hover:opacity-70">
                      {t('cls.sched.remove')}
                    </button>
                  </form>
                </div>
              ) : (
                <form action={addSchedule} className={`${card} space-y-4 p-6`}>
                  <h3 className="font-serif text-lg font-semibold text-espresso">{t('cls.sched.add')}</h3>
                  {typeSelect('schedType')}
                  <fieldset>
                    <legend className={label}>{t('cls.sched.days')}</legend>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {WEEK.map((d) => (
                        <label key={d} className="cursor-pointer">
                          <input type="checkbox" name="days" value={d} className="peer sr-only" />
                          <span className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-linen bg-white px-2 text-xs font-semibold text-espresso transition peer-checked:border-espresso peer-checked:bg-espresso peer-checked:text-cream peer-focus-visible:ring-2 peer-focus-visible:ring-terracotta">
                            {t(`days.${d}` as TKey).slice(0, 3)}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="schedTime" className={label}>{t('cls.sched.time')}</label>
                      <input id="schedTime" name="time" type="time" required className={input} />
                    </div>
                    <div>
                      <label htmlFor="schedRoom" className={label}>
                        {t('cls.room')} <span className={optional}>({t('common.optional')})</span>
                      </label>
                      <input id="schedRoom" name="location" maxLength={80} className={input} />
                    </div>
                  </div>
                  {teacherSelect('schedStaff', null)}
                  <div>
                    <label htmlFor="schedCapacity" className={label}>{t('cls.sched.capacity')}</label>
                    <input id="schedCapacity" name="capacity" type="number" min={1} max={500} className={input} />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="schedStart" className={label}>{t('cls.sched.from')}</label>
                      <DateField id="schedStart" name="startDate"  defaultValue={today} className={input} />
                    </div>
                    <div>
                      <label htmlFor="schedEnd" className={label}>
                        {t('cls.sched.until')} <span className={optional}>({t('common.optional')})</span>
                      </label>
                      <DateField id="schedEnd" name="endDate"  min={today} className={input} />
                    </div>
                  </div>
                  <button className={primary}>{t('cls.sched.add')}</button>
                </form>
              )}

              <form action={addOneOffSession} className={`${card} space-y-4 p-6`}>
                <div>
                  <h3 className="font-serif text-lg font-semibold text-espresso">{t('cls.oneoff.title')}</h3>
                  <p className="mt-1 text-xs text-espresso/60">{t('cls.oneoff.hint')}</p>
                </div>
                {typeSelect('oneType')}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="oneDate" className={label}>{t('form.date')}</label>
                    <DateField id="oneDate" name="date"  required min={today} className={input} />
                  </div>
                  <div>
                    <label htmlFor="oneTime" className={label}>{t('cls.sched.time')}</label>
                    <input id="oneTime" name="time" type="time" required className={input} />
                  </div>
                </div>
                {teacherSelect('oneStaff', null)}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="oneCapacity" className={label}>{t('cls.capacity')}</label>
                    <input id="oneCapacity" name="capacity" type="number" min={1} max={500} className={input} />
                  </div>
                  <div>
                    <label htmlFor="oneRoom" className={label}>{t('cls.room')}</label>
                    <input id="oneRoom" name="location" maxLength={80} className={input} />
                  </div>
                </div>
                <button className={primary}>{t('cls.oneoff.add')}</button>
              </form>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

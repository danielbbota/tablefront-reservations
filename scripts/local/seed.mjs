// Demo data for `npm run dev:local`: one business per product, each with an
// owner login. Everything is relative to today, lives in memory and is
// recreated on every start.
//
// These logins exist only in the local in-memory database.
import { randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';

/** A 320x320 PNG in one soft colour: a stand-in for a dish photo in the demo. */
function tile(r, g, b) {
  const size = 320;
  const raw = Buffer.alloc(size * (1 + size * 3));
  for (let y = 0; y < size; y++) {
    const row = y * (1 + size * 3);
    for (let x = 0; x < size; x++) {
      // A gentle diagonal light so the tile does not look like a flat error box.
      const light = 1 + ((x + y) / (2 * size) - 0.5) * 0.35;
      const at = row + 1 + x * 3;
      raw[at] = Math.min(255, Math.round(r * light));
      raw[at + 1] = Math.min(255, Math.round(g * light));
      raw[at + 2] = Math.min(255, Math.round(b * light));
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(8 + data.length + 4);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
export const DEMO_PASSWORD = 'demo-local-1234';
export const DEMO_LOGINS = {
  restaurant: 'restaurante@demo.test',
  stays: 'estadias@demo.test',
  appointments: 'marcacoes@demo.test',
  classes: 'aulas@demo.test',
};

const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const HOURS = (open, close, closedDays = []) =>
  JSON.stringify(
    Object.fromEntries(
      ['0', '1', '2', '3', '4', '5', '6'].map((d) => [d, { open, close, closed: closedDays.includes(d) }])
    )
  );

export async function seedDemo(db) {
  const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];

  async function business(name, slug, type, email, extra = {}) {
    const row = await one(
      `insert into restaurants (name, slug, business_type, language, timezone, operating_hours, slot_interval_minutes)
       values ($1, $2, $3, 'pt', 'Europe/Lisbon', $4, $5) returning id`,
      [name, slug, type, extra.hours ?? HOURS('12:00', '22:00'), extra.interval ?? 30]
    );
    const user = await one(`insert into auth.users (email, password) values ($1, $2) returning id`, [email, DEMO_PASSWORD]);
    await db.query(`insert into owners (id, restaurant_id, email) values ($1, $2, $3)`, [user.id, row.id, email]);
    return row.id;
  }

  // --- Restaurant ------------------------------------------------------------
  // Lunch and dinner like the real Girassol: 12:00 to 23:30, last table 22:00.
  const restaurant = await business('Girassol Demo', 'girassol-demo', 'restaurant', DEMO_LOGINS.restaurant, {
    hours: HOURS('12:00', '23:30'),
  });
  await db.query(`update restaurants set last_booking_minutes = 90 where id = $1`, [restaurant]);

  // A small room drawn in the left half of the canvas, as owners tend to do.
  const { rows: [zone] } = await db.query(
    `insert into floor_zones (restaurant_id, name, sort) values ($1, 'Interior', 0) returning id`,
    [restaurant]
  );
  const tables = [
    ['1', 2, 300, 60], ['2', 2, 300, 110], ['3', 2, 130, 60], ['4', 2, 130, 110], ['5', 4, 300, 200, 50, 80],
    ['6', 2, 290, 330], ['7', 2, 290, 380], ['8', 2, 130, 440], ['9', 2, 130, 490], ['11', 2, 270, 470],
    ['12', 2, 220, 470], ['13', 2, 215, 560], ['14', 2, 265, 560], ['15', 4, 400, 470, 80, 40], ['16', 2, 400, 560],
  ];
  for (const [name, seats, x, y, w = 40, h = 40] of tables) {
    await db.query(
      `insert into floor_tables (restaurant_id, zone_id, name, seats, shape, x, y, w, h) values ($1, $2, $3, $4, 'rect', $5, $6, $7, $8)`,
      [restaurant, zone.id, name, seats, x, y, w, h]
    );
  }
  for (const [kind, label, x, y, w, h] of [
    ['wall', null, 80, 30, 500, 8], ['wall', null, 80, 30, 8, 600], ['wall', null, 80, 400, 150, 8],
    ['bar', 'Balcão', 380, 380, 280, 50], ['label', 'Cozinha', 470, 250, 100, 30],
  ]) {
    await db.query(
      `insert into floor_elements (restaurant_id, zone_id, kind, label, x, y, w, h) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [restaurant, zone.id, kind, label, x, y, w, h]
    );
  }
  const table = (name, phone, email, party, offset, time, extra = {}) =>
    db.query(
      `insert into bookings (restaurant_id, guest_name, guest_phone, guest_email, party_size, date, time_slot, source, notes, service_status, reconfirmed_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [restaurant, name, phone, email, party, day(offset), time, extra.source ?? 'widget', extra.notes ?? null, extra.status ?? null, extra.reconfirmed ? new Date().toISOString() : null]
    );
  // Today: a first visit, a regular (three earlier visits) and a guest who confirmed.
  await table('Marta Lopes', '+351 912 000 111', 'marta@example.test', 4, 0, '20:00', { notes: 'Alergia a frutos secos' });
  await table('Rui Tavares', '+351 913 222 333', 'rui@example.test', 2, 0, '20:00', { reconfirmed: true });
  await table('Família Nunes', '+351 914 444 555', 'nunes@example.test', 6, 0, '13:00', { notes: '1 criança de 2 anos, cadeira alta', source: 'manual' });
  for (const offset of [-40, -21, -7]) await table('Rui Tavares', '+351 913 222 333', 'rui@example.test', 2, offset, '20:30', { status: 'left' });
  await table('Pedro Faria', '+351 915 666 777', 'pedro@example.test', 4, -3, '21:00', { status: 'no_show' });
  await table('Grupo Silva', '+351 916 888 999', 'silva@example.test', 10, 3, '20:00', { notes: 'Aniversário' });
  await table('Helena Costa', '+351 917 111 222', 'helena@example.test', 3, 5, '13:30');
  // Closed the day after tomorrow at dinner, and a whole day next week.
  await db.query(
    `insert into closures (restaurant_id, start_date, end_date, service, note) values ($1, $2, $2, 'dinner', 'Jantar privado'), ($1, $3, $3, 'all', 'Folga')`,
    [restaurant, day(2), day(8)]
  );

  // The menu the owner edits in the dashboard and the website shows. Photos are
  // plain colour tiles made here (see demoPhotos below): stand-ins, not food.
  const section = async (name, en, sort, extra = {}) =>
    (
      await one(
        `insert into menu_sections (restaurant_id, name, description, translations, active, sort) values ($1, $2, $3, $4, $5, $6) returning id`,
        [restaurant, name, extra.description ?? null, JSON.stringify({ en: { name: en } }), extra.active ?? true, sort]
      )
    ).id;
  const photos = [];
  const dish = async (sectionId, sort, name, description, price, extra = {}) => {
    let photoPath = null;
    if (extra.tile) {
      photoPath = `${restaurant}/${randomUUID()}.png`;
      photos.push({ key: `menu/${photoPath}`, bytes: tile(...extra.tile), type: 'image/png' });
    }
    await db.query(
      `insert into menu_items (restaurant_id, section_id, name, description, translations, price_cents, photo_path, tags, allergens, available, sort)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        restaurant, sectionId, name, description, JSON.stringify(extra.en ? { en: extra.en } : {}), price, photoPath,
        `{${(extra.tags ?? []).join(',')}}`, `{${(extra.allergens ?? []).join(',')}}`, extra.available ?? true, sort,
      ]
    );
  };
  const entradas = await section('Entradas', 'Starters', 0);
  const peixe = await section('Peixe e marisco', 'Fish and seafood', 1, { description: 'Peixe fresco da lota de Quarteira.' });
  const carne = await section('Carne', 'Meat', 2);
  const sobremesas = await section('Sobremesas', 'Desserts', 3);
  await section('Menu de Natal', 'Christmas menu', 4, { active: false });
  await dish(entradas, 0, 'Amêijoas à Bulhão Pato', 'Amêijoas abertas em azeite, alho e coentros.', 1450, {
    tile: [201, 149, 74], allergens: ['molluscs', 'sulphites'], tags: ['house'],
    en: { name: 'Clams Bulhão Pato', description: 'Clams opened in olive oil, garlic and coriander.' },
  });
  await dish(entradas, 1, 'Queijo de cabra gratinado', 'Com mel de rosmaninho e nozes.', 850, {
    tile: [222, 196, 150], allergens: ['milk', 'nuts'], tags: ['vegetarian'],
    en: { name: 'Grilled goat cheese', description: 'With rosemary honey and walnuts.' },
  });
  await dish(entradas, 2, 'Pão, azeitonas e manteiga de alho', null, 350, { allergens: ['gluten', 'milk'] });
  await dish(peixe, 0, 'Cataplana de marisco (2 pessoas)', 'Camarão, amêijoa, mexilhão e peixe do dia, na cataplana de cobre.', 4800, {
    tile: [184, 92, 56], allergens: ['crustaceans', 'molluscs', 'fish'], tags: ['house'],
    en: { name: 'Seafood cataplana (for 2)', description: 'Prawns, clams, mussels and fish of the day, cooked in a copper cataplana.' },
  });
  await dish(peixe, 1, 'Polvo à lagareiro', 'Polvo assado com batata a murro e azeite de alho.', 1950, {
    tile: [124, 58, 58], allergens: ['molluscs'],
    en: { name: 'Octopus lagareiro', description: 'Roast octopus with smashed potatoes and garlic olive oil.' },
  });
  await dish(peixe, 2, 'Peixe do dia grelhado', 'Pergunte pelo peixe de hoje. Preço ao quilo.', null, { allergens: ['fish'] });
  await dish(carne, 0, 'Bife à casa', 'Vazia grelhada, molho de mostarda antiga e batata frita caseira.', 1790, {
    tile: [92, 58, 33], allergens: ['mustard', 'milk'],
    en: { name: 'House steak', description: 'Grilled sirloin, grain mustard sauce and home-made chips.' },
  });
  await dish(carne, 1, 'Frango piri-piri', 'Frango do campo no carvão com piri-piri da casa.', 1350, { tags: ['spicy'] });
  await dish(sobremesas, 0, 'Dom Rodrigo', 'Doce algarvio de fios de ovos e amêndoa.', 550, {
    tile: [232, 184, 90], allergens: ['eggs', 'nuts'], tags: ['vegetarian'],
  });
  await dish(sobremesas, 1, 'Tarte de alfarroba', 'Com gelado de figo.', 600, { allergens: ['gluten', 'eggs', 'milk'], available: false });

  // Online orders: pick-up and delivery switched on, with a few orders in each state.
  await db.query(
    `update restaurants set orders_enabled = true, orders_delivery = true, orders_delivery_fee_cents = 250,
       orders_delivery_min_cents = 1500, orders_delivery_area = 'Quarteira e Vilamoura' where id = $1`,
    [restaurant]
  );
  const dishId = async (name) => (await one(`select id from menu_items where restaurant_id = $1 and name = $2`, [restaurant, name])).id;
  const order = async (type, time, guest, lines, extra = {}) => {
    const items = [];
    for (const [name, qty] of lines) items.push({ id: await dishId(name), qty });
    const row = await one(
      `select id from create_widget_order($1, $2, $3, $4, $5, $6, $7, 'pt', $8, $9, $10::jsonb)`,
      [restaurant, type, day(0), time, guest.name, guest.phone, guest.email, extra.address ?? null, extra.notes ?? null, JSON.stringify(items)]
    );
    if (extra.status) await db.query(`update orders set status = $2 where id = $1`, [row.id, extra.status]);
  };
  await order('pickup', '13:00', { name: 'Helena Costa', phone: '+351 912 345 678', email: 'helena.costa@example.test' },
    [['Amêijoas à Bulhão Pato', 1], ['Queijo de cabra gratinado', 2]], { status: 'completed' });
  await order('pickup', '19:30', { name: 'Miguel Santos', phone: '+351 936 111 222', email: 'miguel.santos@example.test' },
    [['Amêijoas à Bulhão Pato', 2]], { status: 'accepted', notes: 'Sem coentros, por favor.' });
  await order('delivery', '20:00', { name: 'Sofia Martins', phone: '+351 965 333 444', email: 'sofia.martins@example.test' },
    [['Queijo de cabra gratinado', 1], ['Amêijoas à Bulhão Pato', 1]], { address: 'Rua da Alegria 12, 2.º Esq., Quarteira' });

  // --- Stays -----------------------------------------------------------------
  const stays = await business('Casa do Mar', 'casa-do-mar', 'stays', DEMO_LOGINS.stays);
  const unit = async (name, guests, price, cleaning, minNights, description, sort) =>
    (
      await one(
        `insert into stay_units (restaurant_id, name, max_guests, base_price_cents, cleaning_fee_cents, min_nights, description, sort)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [stays, name, guests, price, cleaning, minNights, description, sort]
      )
    ).id;
  const duplo = await unit('Quarto Duplo Vista Mar', 2, 9500, 0, 1, 'Cama de casal, varanda com vista mar, pequeno-almoço incluído.', 0);
  const suite = await unit('Suíte Familiar', 4, 14500, 2500, 2, 'Dois quartos, kitchenette e terraço privado.', 1);
  const t1 = await unit('Apartamento T1 Jardim', 3, 11000, 3500, 2, 'Apartamento com cozinha equipada e jardim.', 2);
  const estudio = await unit('Estúdio Centro', 2, 7500, 2000, 1, 'Estúdio a 5 minutos da praia.', 3);

  await db.query(
    `insert into stay_rates (restaurant_id, unit_id, start_date, end_date, price_cents, min_nights)
     values ($1, $2, $3, $4, 16500, 3)`,
    [stays, suite, day(20), day(50)]
  );

  const feed = async (unitId, channel, url) =>
    (
      await one(
        `insert into stay_ical_feeds (restaurant_id, unit_id, channel, url, last_synced_at, last_status)
         values ($1, $2, $3, $4, now(), 'ok') returning id`,
        [stays, unitId, channel, url]
      )
    ).id;
  const airbnbFeed = await feed(duplo, 'airbnb', 'https://www.airbnb.com/calendar/ical/demo-duplo.ics?s=demo');
  const bookingFeed = await feed(t1, 'booking', 'https://ical.booking.com/v1/export?t=demo-t1');

  const reservation = (unitId, from, to, name, source, extra = {}) =>
    db.query(
      `insert into stay_reservations
         (restaurant_id, unit_id, check_in, check_out, guests, guest_name, guest_phone, guest_email,
          source, feed_id, external_uid, external_ref, total_cents, notes, guest_lang, stay_status)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'pt',$15)`,
      [
        stays, unitId, day(from), day(to), extra.guests ?? 2, name, extra.phone ?? '', extra.email ?? '',
        source, extra.feed ?? null, extra.uid ?? null, extra.ref ?? null, extra.total ?? 0, extra.notes ?? null,
        extra.stayStatus ?? null,
      ]
    );

  await reservation(duplo, -2, 1, 'Inês Carvalho', 'widget', { phone: '+351 913 222 333', email: 'ines@example.test', total: 28500, stayStatus: 'checked_in' });
  await reservation(duplo, 2, 6, 'Airbnb HMDEMO4821', 'airbnb', { feed: airbnbFeed, uid: 'demo-1@airbnb.com', ref: 'https://www.airbnb.com/hosting/reservations/details/HMDEMO4821', notes: 'Airbnb · tel. …4821' });
  await reservation(duplo, 9, 12, 'Reserved', 'airbnb', { feed: airbnbFeed, uid: 'demo-2@airbnb.com' });
  await reservation(suite, 0, 4, 'Família Andrade', 'manual', { guests: 4, phone: '+351 965 111 222', total: 60500, notes: 'Chegam por volta das 18h. Berço no quarto.' });
  await reservation(suite, 7, 10, 'Tom Becker', 'widget', { guests: 3, phone: '+49 151 000 111', email: 'tom@example.test', total: 46000 });
  await reservation(t1, -4, 0, 'CLOSED - Not available', 'booking', { feed: bookingFeed, uid: 'demo-1@booking.com' });
  await reservation(t1, 3, 8, 'CLOSED - Not available', 'booking', { feed: bookingFeed, uid: 'demo-2@booking.com' });
  // A double booking: Booking.com sold nights that were already taken directly.
  await reservation(t1, 6, 9, 'Sofia Martins', 'widget', { phone: '+351 934 555 666', email: 'sofia@example.test', total: 36500 });
  await reservation(estudio, 1, 3, 'Luís Faria', 'manual', { phone: '+351 926 777 888', total: 17000 });

  await db.query(
    `insert into stay_blocks (restaurant_id, unit_id, start_date, end_date, reason) values ($1, $2, $3, $4, 'Pintura')`,
    [stays, estudio, day(5), day(8)]
  );

  // --- Appointments ----------------------------------------------------------
  const appts = await business('Barbearia Central', 'barbearia-central', 'appointments', DEMO_LOGINS.appointments, {
    hours: HOURS('09:00', '19:00', ['0']),
    interval: 15,
  });
  const service = async (name, category, minutes, price, buffer, sort) =>
    (
      await one(
        `insert into services (restaurant_id, name, category, duration_minutes, price_cents, buffer_minutes, sort)
         values ($1, $2, $3, $4, $5, $6, $7) returning id`,
        [appts, name, category, minutes, price, buffer, sort]
      )
    ).id;
  const corte = await service('Corte de cabelo', 'Cabelo', 30, 1500, 0, 0);
  const corteBarba = await service('Corte + barba', 'Cabelo', 45, 2200, 5, 1);
  const barba = await service('Barba', 'Barba', 20, 1000, 0, 2);
  const coloracao = await service('Coloração', 'Cabelo', 60, 3500, 10, 3);

  const member = async (name, title, color, sort) =>
    (
      await one(
        `insert into staff (restaurant_id, name, title, color, sort) values ($1, $2, $3, $4, $5) returning id`,
        [appts, name, title, color, sort]
      )
    ).id;
  const rui = await member('Rui', 'Barbeiro sénior', '#8c4225', 0);
  const ana = await member('Ana', 'Cabeleireira', '#2f6f8f', 1);
  const tiago = await member('Tiago', 'Barbeiro', '#4a7c4e', 2);

  for (const [who, what] of [
    [rui, corte], [rui, corteBarba], [rui, barba],
    [ana, corte], [ana, coloracao],
    [tiago, corte], [tiago, barba],
  ]) {
    await db.query(`insert into staff_services (restaurant_id, staff_id, service_id) values ($1, $2, $3)`, [appts, who, what]);
  }

  const appointment = (staffId, serviceId, name, minutes, price, offset, start, end, busy, extra = {}) =>
    db.query(
      `insert into appointments
         (restaurant_id, service_id, staff_id, date, start_time, end_time, busy_until, service_name,
          duration_minutes, price_cents, guest_name, guest_phone, guest_email, source, service_status, guest_lang)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'pt')`,
      [
        appts, serviceId, staffId, day(offset), start, end, busy, name, minutes, price,
        extra.guest ?? 'Cliente', extra.phone ?? '', extra.email ?? '', extra.source ?? 'widget', extra.status ?? null,
      ]
    );
  await appointment(rui, corte, 'Corte de cabelo', 30, 1500, 0, '09:30', '10:00', '10:00', { guest: 'Pedro Nunes', phone: '+351 911 222 333', status: 'completed' });
  await appointment(rui, corteBarba, 'Corte + barba', 45, 2200, 0, '11:00', '11:45', '11:50', { guest: 'João Reis', phone: '+351 917 444 555', email: 'joao@example.test' });
  await appointment(rui, barba, 'Barba', 20, 1000, 0, '15:00', '15:20', '15:20', { guest: 'Miguel Sá', source: 'manual' });
  await appointment(ana, coloracao, 'Coloração', 60, 3500, 0, '10:00', '11:00', '11:10', { guest: 'Carla Dias', phone: '+351 938 000 999', email: 'carla@example.test' });
  await appointment(ana, corte, 'Corte de cabelo', 30, 1500, 0, '14:30', '15:00', '15:00', { guest: 'Beatriz Lima' });
  await appointment(tiago, corte, 'Corte de cabelo', 30, 1500, 0, '12:00', '12:30', '12:30', { guest: 'André Pinto', status: 'arrived' });
  await appointment(tiago, barba, 'Barba', 20, 1000, 1, '10:00', '10:20', '10:20', { guest: 'Nuno Alves', phone: '+351 919 123 456' });

  // --- Classes ---------------------------------------------------------------
  // A pilates & yoga studio: weekly timetable, three teachers, one class that
  // is full with a waiting list, new students, and private 1-to-1 sessions.
  const studio = await business('Estúdio Maré', 'estudio-mare', 'classes', DEMO_LOGINS.classes, {
    hours: HOURS('08:00', '21:00', ['0']),
    interval: 15,
  });
  const teacher = async (name, title, color, sort) =>
    (
      await one(
        `insert into staff (restaurant_id, name, title, color, sort) values ($1, $2, $3, $4, $5) returning id`,
        [studio, name, title, color, sort]
      )
    ).id;
  const sofia = await teacher('Sofia', 'Instrutora de Pilates', '#8c4225', 0);
  const ines = await teacher('Inês', 'Professora de Yoga', '#2f6f8f', 1);
  const marco = await teacher('Marco', 'Treinador', '#4a7c4e', 2);

  const classType = async (name, level, minutes, capacity, color, description, sort) =>
    (
      await one(
        `insert into class_types (restaurant_id, name, level, duration_minutes, capacity, color, description, sort)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [studio, name, level, minutes, capacity, color, description, sort]
      )
    ).id;
  const mat = await classType('Pilates Mat', 'Todos os níveis', 55, 10, '#c9954a', 'Pilates no solo, com foco em postura e core.', 0);
  const reformer = await classType('Pilates Reformer', 'Intermédio', 55, 4, '#b85c38', 'Aula em máquinas, grupos pequenos.', 1);
  const vinyasa = await classType('Yoga Vinyasa', 'Todos os níveis', 75, 12, '#2f6f8f', 'Sequências fluidas ao ritmo da respiração.', 2);
  const funcional = await classType('Treino Funcional', 'Iniciação', 45, 8, '#4a7c4e', 'Circuito de força e mobilidade.', 3);

  // Mon–Sat timetable. start_date in the past so last week's classes exist too.
  const slots = [
    [mat, sofia, '09:00', [1, 3, 5], 'Sala 1'],
    [reformer, sofia, '18:30', [1, 2, 3, 4, 5], 'Sala Reformer'],
    [reformer, sofia, '10:30', [2, 4, 6], 'Sala Reformer'],
    [vinyasa, ines, '19:00', [1, 3], 'Sala 1'],
    [vinyasa, ines, '10:00', [6], 'Sala 1'],
    [vinyasa, ines, '08:00', [2, 4], 'Sala 1'],
    [funcional, marco, '12:30', [1, 2, 3, 4, 5], 'Sala 2'],
    [mat, sofia, '13:00', [2, 4], 'Sala 1'],
  ];
  for (const [type, who, time, days, room] of slots) {
    for (const dow of days) {
      await db.query(
        `insert into class_schedules (restaurant_id, class_type_id, staff_id, day_of_week, start_time, location, start_date)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [studio, type, who, dow, time, room, day(-14)]
      );
    }
  }
  await db.query(`select ensure_class_sessions($1, $2, $3)`, [studio, day(-14), day(30)]);

  const STUDENTS = [
    ['Marta Lopes', '+351 912 000 111', 'marta@example.test'],
    ['Joana Silva', '+351 913 222 333', 'joana@example.test'],
    ['Pedro Nunes', '+351 911 222 333', 'pedro@example.test'],
    ['Carla Dias', '+351 938 000 999', 'carla@example.test'],
    ['Rita Sousa', '+351 916 555 010', 'rita@example.test'],
    ['Hugo Matos', '+351 917 444 555', 'hugo@example.test'],
    ['Teresa Pires', '+351 919 123 456', 'teresa@example.test'],
    ['Emma Becker', '+49 151 000 222', 'emma@example.test'],
  ];
  const book = (sessionId, [name, phone, email], today) =>
    one(`select * from book_class($1, $2, $3, $4, $5, null, 'widget', 'pt', true, false, $6)`, [
      studio, sessionId, name, phone, email, today,
    ]);
  const sessionsOn = async (from, to) =>
    (
      await db.query(
        `select id, date::text as date, capacity, class_type_id from class_sessions
          where restaurant_id = $1 and date between $2 and $3 order by date, start_time`,
        [studio, from, to]
      )
    ).rows;

  // History: the regulars came last week (and were marked present), so only
  // genuinely new people show up as NEW from today on.
  const regulars = STUDENTS.slice(0, 5);
  for (const [i, s] of (await sessionsOn(day(-7), day(-1))).entries()) {
    for (const [k, student] of regulars.entries()) {
      if ((i + k) % 3 === 0 || k >= s.capacity) continue;
      const b = await book(s.id, student, s.date);
      await db.query(`update class_bookings set attendance = $2, is_new = false where id = $1`, [
        b.id, (i + k) % 7 === 0 ? 'no_show' : 'attended',
      ]);
    }
  }

  // Today and the days ahead: a mix of regulars and first-timers.
  const upcoming = await sessionsOn(day(0), day(6));
  for (const [i, s] of upcoming.entries()) {
    const picks = STUDENTS.filter((_, k) => (i * 3 + k) % 4 !== 0).slice(0, s.class_type_id === reformer ? 2 : 5);
    for (const student of picks) await book(s.id, student, day(0));
  }
  // Tomorrow's first Reformer class is full, with people waiting (tomorrow,
  // so the demo shows it whatever time of day it is started).
  const fullOne = upcoming.find((s) => s.class_type_id === reformer && s.date > day(0));
  if (fullOne) {
    for (const student of STUDENTS) {
      await book(fullOne.id, student, day(0)).catch(() => null);
    }
  }

  // Monthly fees (back office only): plans, who pays what, who has paid.
  // Every booking above already created its student record.
  const plan = async (name, price, sort) =>
    (
      await one(`insert into class_plans (restaurant_id, name, price_cents, sort) values ($1, $2, $3, $4) returning id`, [
        studio, name, price, sort,
      ])
    ).id;
  const p1x = await plan('1x por semana', 3000, 0);
  const p2x = await plan('2x por semana', 4500, 1);
  const livre = await plan('Livre trânsito', 6000, 2);
  const firstOfMonth = (back) => {
    const d = new Date();
    return `${new Date(Date.UTC(d.getFullYear(), d.getMonth() - back, 1)).toISOString().slice(0, 10)}`;
  };
  const paying = async (email, planId, fee, paidMonthsBack) => {
    const st = await one(
      `update class_students set plan_id = $3, fee_cents = $4, member_since = $5
        where restaurant_id = $1 and email = $2 returning id`,
      [studio, email, planId, fee, firstOfMonth(3)]
    );
    for (const back of paidMonthsBack) {
      await db.query(
        `insert into class_payments (restaurant_id, student_id, month, amount_cents, paid_on, method)
         values ($1, $2, $3, $4, $5, $6)`,
        [studio, st.id, firstOfMonth(back), fee ?? (planId === p1x ? 3000 : planId === p2x ? 4500 : 6000),
         firstOfMonth(back), ['mbway', 'cash', 'transfer'][back % 3]]
      );
    }
    return st.id;
  };
  const martaId = await paying('marta@example.test', p2x, null, [3, 2, 1, 0]);
  const pedroId = await paying('pedro@example.test', livre, null, [3, 2, 1, 0]);
  await paying('joana@example.test', p2x, null, [3, 2, 1]);
  await paying('carla@example.test', p1x, 2500, [3, 2]);
  await paying('rita@example.test', p2x, null, [3, 2, 1]);

  // Fixed weekly places: Marta in Monday's Pilates Mat, Pedro in every Treino Funcional.
  const fixed = async (studentId, typeId, dow) => {
    const rows = (
      await db.query(
        `select id from class_schedules where restaurant_id = $1 and class_type_id = $2 and ($3::int is null or day_of_week = $3)`,
        [studio, typeId, dow]
      )
    ).rows;
    for (const r of rows) {
      await db.query(`insert into class_enrollments (restaurant_id, student_id, schedule_id) values ($1, $2, $3)`, [
        studio, studentId, r.id,
      ]);
    }
  };
  await fixed(martaId, mat, 1);
  await fixed(pedroId, funcional, null);
  await db.query(`select ensure_class_sessions($1, $2, $3)`, [studio, day(0), day(30)]);

  // Private sessions use the appointments side of the same panel.
  const privateSession = async (name, minutes, price, sort) =>
    (
      await one(
        `insert into services (restaurant_id, name, category, duration_minutes, price_cents, buffer_minutes, sort)
         values ($1, $2, 'Sessões privadas', $3, $4, 5, $5) returning id`,
        [studio, name, minutes, price, sort]
      )
    ).id;
  const pt1 = await privateSession('Pilates individual', 55, 4500, 0);
  const pt2 = await privateSession('Yoga individual', 60, 4000, 1);
  for (const [who, what] of [[sofia, pt1], [ines, pt2]]) {
    await db.query(`insert into staff_services (restaurant_id, staff_id, service_id) values ($1, $2, $3)`, [studio, who, what]);
  }
  await db.query(
    `insert into appointments
       (restaurant_id, service_id, staff_id, date, start_time, end_time, busy_until, service_name,
        duration_minutes, price_cents, guest_name, guest_phone, guest_email, source, guest_lang)
     values ($1,$2,$3,$4,'15:00','15:55','16:00','Pilates individual',55,4500,'Hugo Matos','+351 917 444 555','hugo@example.test','manual','pt')`,
    [studio, pt1, sofia, day(0)]
  );

  return { restaurant, stays, appointments: appts, classes: studio, photos };
}

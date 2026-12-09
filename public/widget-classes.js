/**
 * TableFront booking widget — group classes (pilates, yoga, gyms, dance).
 *
 * Not embedded directly: widget.js loads this file when the business is a
 * classes business and calls the renderer registered below with a context
 * (see makeContext in widget.js).
 *
 * Student flow: day → class → contact details. A full class offers its
 * waiting list instead. When the studio also takes private sessions, a
 * switch at the top hands over to the appointments renderer.
 */
(function () {
  'use strict';

  var I18N = {
    en: {
      group: 'Group classes', priv: 'Private session',
      empty: 'No classes open for booking right now. Please check back soon.',
      with: 'with {teacher}', minutes: '{n} min',
      spots1: '1 place left', spotsN: '{n} places left', available: 'Places available',
      full: 'Full', waitlist: 'Waiting list',
      back: 'Choose another class', notes: 'Notes (optional)',
      book: 'Book my place', booking: 'Booking…',
      join: 'Join the waiting list', joining: 'Joining…',
      waitIntro: 'This class is full. Join the waiting list and we will email you as soon as a place opens up.',
      confirmedTitle: 'Your place is booked!',
      confirmedBody: '{name} on {date} at {time}.',
      waitTitle: 'You are on the waiting list',
      waitBody: '{name} on {date} at {time}. You are number {n} on the list — we will email you if a place opens up.',
      emailNote: 'A confirmation email is on its way.',
      another: 'Book another class',
      already: 'You already have a place in this class.',
      cancelled: 'This class was cancelled. Please pick another one.',
      closed: 'Booking for this class has closed. Please pick another one.',
    },
    pt: {
      group: 'Aulas de grupo', priv: 'Sessão privada',
      empty: 'De momento não há aulas abertas para reserva. Volte em breve.',
      with: 'com {teacher}', minutes: '{n} min',
      spots1: 'Última vaga', spotsN: '{n} vagas', available: 'Vagas disponíveis',
      full: 'Esgotada', waitlist: 'Lista de espera',
      back: 'Escolher outra aula', notes: 'Notas (opcional)',
      book: 'Reservar o meu lugar', booking: 'A reservar…',
      join: 'Entrar na lista de espera', joining: 'A inscrever…',
      waitIntro: 'Esta aula está esgotada. Entre na lista de espera e enviamos-lhe um email assim que houver uma vaga.',
      confirmedTitle: 'Lugar reservado!',
      confirmedBody: '{name} no dia {date} às {time}.',
      waitTitle: 'Está na lista de espera',
      waitBody: '{name} no dia {date} às {time}. É o número {n} da lista — enviamos-lhe um email se houver uma vaga.',
      emailNote: 'Vai receber um email de confirmação.',
      another: 'Reservar outra aula',
      already: 'Já tem lugar nesta aula.',
      cancelled: 'Esta aula foi cancelada. Por favor escolha outra.',
      closed: 'As reservas para esta aula já fecharam. Por favor escolha outra.',
    },
    de: {
      group: 'Gruppenkurse', priv: 'Einzelstunde',
      empty: 'Zurzeit sind keine Kurse buchbar. Bitte schauen Sie bald wieder vorbei.',
      with: 'mit {teacher}', minutes: '{n} Min.',
      spots1: '1 Platz frei', spotsN: '{n} Plätze frei', available: 'Plätze frei',
      full: 'Ausgebucht', waitlist: 'Warteliste',
      back: 'Anderen Kurs wählen', notes: 'Anmerkungen (optional)',
      book: 'Platz buchen', booking: 'Wird gebucht…',
      join: 'Auf die Warteliste', joining: 'Wird eingetragen…',
      waitIntro: 'Dieser Kurs ist ausgebucht. Tragen Sie sich in die Warteliste ein – wir schreiben Ihnen, sobald ein Platz frei wird.',
      confirmedTitle: 'Ihr Platz ist gebucht!',
      confirmedBody: '{name} am {date} um {time}.',
      waitTitle: 'Sie stehen auf der Warteliste',
      waitBody: '{name} am {date} um {time}. Sie sind Nummer {n} auf der Liste – wir schreiben Ihnen, wenn ein Platz frei wird.',
      emailNote: 'Eine Bestätigungs-E-Mail ist unterwegs.',
      another: 'Weiteren Kurs buchen',
      already: 'Sie haben bereits einen Platz in diesem Kurs.',
      cancelled: 'Dieser Kurs wurde abgesagt. Bitte wählen Sie einen anderen.',
      closed: 'Die Buchung für diesen Kurs ist geschlossen. Bitte wählen Sie einen anderen.',
    },
    fr: {
      group: 'Cours collectifs', priv: 'Séance privée',
      empty: 'Aucun cours n’est ouvert à la réservation pour le moment. Revenez bientôt.',
      with: 'avec {teacher}', minutes: '{n} min',
      spots1: '1 place restante', spotsN: '{n} places restantes', available: 'Places disponibles',
      full: 'Complet', waitlist: 'Liste d’attente',
      back: 'Choisir un autre cours', notes: 'Remarques (facultatif)',
      book: 'Réserver ma place', booking: 'Réservation…',
      join: 'Rejoindre la liste d’attente', joining: 'Inscription…',
      waitIntro: 'Ce cours est complet. Rejoignez la liste d’attente et nous vous écrirons dès qu’une place se libère.',
      confirmedTitle: 'Votre place est réservée !',
      confirmedBody: '{name} le {date} à {time}.',
      waitTitle: 'Vous êtes sur la liste d’attente',
      waitBody: '{name} le {date} à {time}. Vous êtes numéro {n} sur la liste — nous vous écrirons si une place se libère.',
      emailNote: 'Un email de confirmation est en route.',
      another: 'Réserver un autre cours',
      already: 'Vous avez déjà une place dans ce cours.',
      cancelled: 'Ce cours a été annulé. Veuillez en choisir un autre.',
      closed: 'Les réservations pour ce cours sont closes. Veuillez en choisir un autre.',
    },
  };

  var CSS = [
    '.tfc-tabs{display:flex;gap:.3rem;padding:.25rem;margin-bottom:.9rem;background:#f5efe0;',
    'border-radius:var(--tf-radius,10px);}',
    '.tfc-tab{flex:1;min-height:2.5rem;padding:.45rem .5rem;font:inherit;font-size:.85rem;font-weight:600;',
    'border:0;border-radius:calc(var(--tf-radius,10px) - 2px);background:none;color:#6b5f4b;cursor:pointer;}',
    '.tfc-tab[aria-selected="true"]{background:#fff;color:#1e1e1e;box-shadow:0 1px 2px rgba(0,0,0,.08);}',
    '.tfc-days{display:flex;gap:.4rem;overflow-x:auto;padding-bottom:.4rem;margin-bottom:.5rem;',
    'scrollbar-width:thin;-webkit-overflow-scrolling:touch;}',
    '.tfc-day{flex:0 0 auto;min-width:3.4rem;min-height:3.4rem;padding:.4rem .55rem;font:inherit;text-align:center;',
    'border:1px solid #ddd3be;border-radius:var(--tf-radius,10px);background:#fff;color:#1e1e1e;cursor:pointer;',
    'transition:border-color .15s;}',
    '.tfc-day small{display:block;font-size:.7rem;text-transform:uppercase;letter-spacing:.04em;color:#6b5f4b;}',
    '.tfc-day b{display:block;font-size:1.05rem;font-weight:600;}',
    '.tfc-day:hover{border-color:var(--tf-accent,#8c4225);}',
    '.tfc-day[aria-pressed="true"]{background:var(--tf-accent,#8c4225);border-color:var(--tf-accent,#8c4225);color:#fff;}',
    '.tfc-day[aria-pressed="true"] small{color:#fff;}',
    '.tfc-dayname{font-size:.85rem;font-weight:600;margin:.4rem 0 .5rem;}',
    '.tfc-dayname::first-letter{text-transform:uppercase;}',
    '.tfc-list{display:grid;gap:.45rem;animation:tf-rise .3s ease-out both;}',
    '.tfc-cls{display:flex;gap:.75rem;align-items:center;width:100%;padding:.7rem .8rem;font:inherit;font-size:.9rem;',
    'text-align:left;border:1px solid #ddd3be;border-left:4px solid var(--tfc-color,#ddd3be);',
    'border-radius:var(--tf-radius,10px);background:#fff;color:#1e1e1e;cursor:pointer;',
    'transition:border-color .15s,transform .15s;}',
    '.tfc-cls:hover{border-top-color:var(--tf-accent,#8c4225);border-right-color:var(--tf-accent,#8c4225);',
    'border-bottom-color:var(--tf-accent,#8c4225);}',
    '.tfc-cls:active{transform:scale(.99);}',
    '.tfc-time{flex:0 0 auto;font-weight:600;font-variant-numeric:tabular-nums;}',
    '.tfc-time small{display:block;font-weight:400;font-size:.75rem;color:#6b5f4b;}',
    '.tfc-info{flex:1;min-width:0;}',
    '.tfc-info b{display:block;font-weight:600;}',
    '.tfc-info small{display:block;margin-top:.1rem;font-size:.78rem;color:#6b5f4b;}',
    '.tfc-badge{flex:0 0 auto;max-width:6.5rem;padding:.2rem .5rem;font-size:.72rem;font-weight:600;text-align:center;',
    'border-radius:999px;background:#e6f0e6;color:#2f5d33;}',
    '.tfc-badge.tfc-low{background:#fbecd6;color:#7a4a0e;}',
    '.tfc-badge.tfc-full{background:#f3e1e1;color:#7c3a3a;}',
    '.tfc-sum{margin-top:.2rem;padding:.7rem .8rem;border-radius:var(--tf-radius,10px);',
    'background:#f5efe0;font-size:.85rem;color:#1e1e1e;}',
    '.tfc-sum b{display:block;font-size:.95rem;}',
    '.tfc-link{margin:0 0 .5rem;padding:.3rem 0;font:inherit;font-size:.8rem;font-weight:600;',
    'border:0;background:none;cursor:pointer;color:var(--tf-accent,#8c4225);text-decoration:underline;}',
    '.tfc-day:focus-visible,.tfc-cls:focus-visible,.tfc-tab:focus-visible,.tfc-link:focus-visible{',
    'outline:2px solid var(--tf-accent,#8c4225);outline-offset:2px;}',
    '[hidden]{display:none!important;}',
  ].join('');

  function render(ctx) {
    var el = ctx.el;
    var fmt = ctx.fmt;
    var S = I18N[ctx.lang] || I18N.en;
    ctx.addCss(CSS);

    var outer = ctx.root;
    outer.textContent = '';
    var root = el('div', {});
    var privRoot = el('div', {});
    privRoot.hidden = true;

    // Studios that also take 1-to-1 sessions get a switch; the private side
    // is the regular appointments flow, drawn into its own container.
    if (ctx.config && ctx.config.privateSessions && ctx.loadRenderer) {
      var tabGroup = el('button', { class: 'tfc-tab', type: 'button', role: 'tab', 'aria-selected': 'true', text: S.group });
      var tabPriv = el('button', { class: 'tfc-tab', type: 'button', role: 'tab', 'aria-selected': 'false', text: S.priv });
      var privLoaded = false;
      var show = function (priv) {
        tabGroup.setAttribute('aria-selected', String(!priv));
        tabPriv.setAttribute('aria-selected', String(priv));
        root.hidden = priv;
        privRoot.hidden = !priv;
        if (priv && !privLoaded) {
          privLoaded = true;
          var sub = {};
          Object.keys(ctx).forEach(function (k) { sub[k] = ctx[k]; });
          sub.root = privRoot;
          sub.config = {};
          Object.keys(ctx.config).forEach(function (k) { sub.config[k] = ctx.config[k]; });
          sub.config.horizonDays = ctx.config.privateHorizonDays || 90;
          sub.fail = function () {
            privRoot.textContent = '';
            privRoot.appendChild(el('p', { class: 'tf-error', text: ctx.T('genericError') }));
          };
          ctx.loadRenderer('appointments', sub);
        }
      };
      tabGroup.addEventListener('click', function () { show(false); });
      tabPriv.addEventListener('click', function () { show(true); });
      outer.appendChild(el('div', { class: 'tfc-tabs', role: 'tablist' }, [tabGroup, tabPriv]));
    }
    outer.appendChild(root);
    outer.appendChild(privRoot);

    var state = { sessions: [], day: null };

    function skeleton() {
      root.textContent = '';
      for (var k = 0; k < 3; k++) {
        root.appendChild(el('div', { class: 'tf-skel', 'aria-hidden': 'true', style: 'margin-bottom:.4rem;height:3.2rem' }));
      }
    }

    function load(notice) {
      skeleton();
      ctx.getJson('/api/public/classes/sessions?restaurant=' + encodeURIComponent(ctx.businessId))
        .then(function (res) {
          if (!res.ok) {
            root.textContent = '';
            root.appendChild(el('p', { class: 'tf-error', text: ctx.T('loadError') }));
            return;
          }
          state.sessions = res.d.sessions || [];
          var days = dayList();
          if (days.indexOf(state.day) === -1) state.day = days[0] || null;
          timetable(notice);
        });
    }

    function dayList() {
      var seen = {};
      var days = [];
      state.sessions.forEach(function (s) {
        if (!seen[s.date]) { seen[s.date] = true; days.push(s.date); }
      });
      return days;
    }

    function badge(s) {
      if (s.state === 'waitlist') return el('span', { class: 'tfc-badge tfc-full', text: S.waitlist, title: S.full });
      if (s.spotsLeft == null) return el('span', { class: 'tfc-badge', text: S.available });
      return el('span', {
        class: 'tfc-badge' + (s.spotsLeft <= 3 ? ' tfc-low' : ''),
        text: s.spotsLeft === 1 ? S.spots1 : fmt(S.spotsN, { n: s.spotsLeft }),
      });
    }

    function meta(s) {
      var parts = [];
      if (s.teacher) parts.push(fmt(S.with, { teacher: s.teacher }));
      if (s.level) parts.push(s.level);
      if (s.location) parts.push(s.location);
      return parts.join(' · ');
    }

    function timetable(notice) {
      root.textContent = '';
      if (notice) root.appendChild(el('p', { class: 'tf-error', role: 'alert', style: 'margin:0 0 .7rem', text: notice }));
      var days = dayList();
      if (!days.length) {
        root.appendChild(el('p', { class: 'tf-muted', text: S.empty }));
        return;
      }

      var strip = el('div', { class: 'tfc-days' });
      days.forEach(function (d) {
        var btn = el('button', {
          class: 'tfc-day', type: 'button',
          'aria-pressed': String(d === state.day),
          'aria-label': ctx.formatDate(d, { weekday: 'long', month: 'long' }),
        }, [
          el('small', { text: ctx.formatDate(d, { weekday: 'short', day: undefined, month: undefined }) }),
          el('b', { text: String(Number(d.slice(8))) }),
          el('small', { text: ctx.formatDate(d, { weekday: undefined, day: undefined, month: 'short' }) }),
        ]);
        btn.addEventListener('click', function () { state.day = d; timetable(); });
        strip.appendChild(btn);
      });
      root.appendChild(strip);
      root.appendChild(el('p', { class: 'tfc-dayname', text: ctx.formatDate(state.day, { weekday: 'long', month: 'long' }) }));

      var list = el('div', { class: 'tfc-list' });
      state.sessions
        .filter(function (s) { return s.date === state.day; })
        .forEach(function (s) {
          var info = [el('b', { text: s.name })];
          var m = meta(s);
          if (m) info.push(el('small', { text: m }));
          if (s.note) info.push(el('small', { text: s.note }));
          var card = el('button', { class: 'tfc-cls', type: 'button', style: '--tfc-color:' + safeColor(s.color) }, [
            el('span', { class: 'tfc-time' }, [
              document.createTextNode(s.time),
              el('small', { text: fmt(S.minutes, { n: s.durationMinutes }) }),
            ]),
            el('span', { class: 'tfc-info' }, info),
            badge(s),
          ]);
          card.addEventListener('click', function () { form(s); });
          list.appendChild(card);
        });
      root.appendChild(list);
      var on = strip.querySelector('[aria-pressed="true"]');
      if (on && on.offsetLeft > strip.clientWidth - 60) strip.scrollLeft = on.offsetLeft - 8;
    }

    // Colours come from the studio's settings; only let a plain hex through.
    function safeColor(c) {
      return /^#[0-9a-fA-F]{3,8}$/.test(String(c || '')) ? c : '#ddd3be';
    }

    function form(s) {
      var waiting = s.state === 'waitlist';
      root.textContent = '';

      var back = el('button', { class: 'tfc-link', type: 'button', text: '← ' + S.back });
      back.addEventListener('click', function () { timetable(); });

      var when = ctx.formatDate(s.date, { weekday: 'long', month: 'long' }) + ' · ' + s.time + '–' + s.endTime;
      var sum = el('div', { class: 'tfc-sum' }, [el('b', { text: s.name }), el('span', { text: when })]);
      var m = meta(s);
      if (m) sum.appendChild(el('div', { class: 'tf-muted', style: 'margin-top:.2rem', text: m }));
      if (s.description) sum.appendChild(el('div', { class: 'tf-muted', style: 'margin-top:.3rem', text: s.description }));

      var nameInput = el('input', { class: 'tf-input', type: 'text', required: '', autocomplete: 'name', maxlength: '120', id: 'tfc-name' });
      var phoneInput = el('input', { class: 'tf-input', type: 'tel', required: '', autocomplete: 'tel', maxlength: '40', id: 'tfc-phone' });
      var emailInput = el('input', { class: 'tf-input', type: 'email', required: '', autocomplete: 'email', id: 'tfc-email' });
      var notesInput = el('textarea', { class: 'tf-textarea', rows: '2', maxlength: '1000', id: 'tfc-notes' });
      var error = el('p', { class: 'tf-error', role: 'alert' });
      error.hidden = true;
      var submit = el('button', { class: 'tf-btn', type: 'submit', text: waiting ? S.join : S.book });

      var f = el('form', {}, [
        back,
        sum,
        waiting ? el('p', { class: 'tf-muted', text: S.waitIntro }) : null,
        el('label', { class: 'tf-label', for: 'tfc-name', text: ctx.T('name') }), nameInput,
        el('div', { class: 'tf-row' }, [
          el('div', {}, [el('label', { class: 'tf-label', for: 'tfc-phone', text: ctx.T('phone') }), phoneInput]),
          el('div', {}, [el('label', { class: 'tf-label', for: 'tfc-email', text: ctx.T('email') }), emailInput]),
        ]),
        el('label', { class: 'tf-label', for: 'tfc-notes', text: S.notes }), notesInput,
        error,
        submit,
      ].filter(Boolean));

      f.addEventListener('submit', function (e) {
        e.preventDefault();
        error.hidden = true;
        ctx.busy(submit, waiting ? S.joining : S.booking);
        ctx.postJson('/api/public/classes/bookings', {
          restaurant: ctx.businessId,
          session: s.id,
          name: nameInput.value,
          phone: phoneInput.value,
          email: emailInput.value,
          notes: notesInput.value,
          lang: ctx.lang,
          // A student who saw free places still gets the waiting list if the
          // last one went while they were typing; the result says which.
          waitlist: true,
        }).then(function (res) {
          if (res.ok && res.d.booking) return done(res.d.booking);
          var code = res.d && res.d.code;
          if (code === 'SESSION_CANCELLED') return load(S.cancelled);
          if (code === 'BOOKING_CLOSED') return load(S.closed);
          submit.disabled = false;
          submit.textContent = waiting ? S.join : S.book;
          error.textContent = code === 'ALREADY_BOOKED' ? S.already : (res.d && res.d.error) || ctx.T('genericError');
          error.hidden = false;
        });
      });
      root.appendChild(f);
    }

    function done(b) {
      root.textContent = '';
      var waitlisted = b.status === 'waitlisted';
      var vars = {
        name: b.className,
        date: ctx.formatDate(b.date, { weekday: 'long', month: 'long' }),
        time: b.time,
        n: b.waitlistPosition || 1,
      };
      var again = el('button', { class: 'tfc-link', type: 'button', style: 'margin-top:.8rem', text: S.another });
      again.addEventListener('click', function () { load(); });
      var children = waitlisted ? [] : [ctx.checkIcon()];
      children.push(el('h3', { text: waitlisted ? S.waitTitle : S.confirmedTitle }));
      children.push(el('p', { text: fmt(waitlisted ? S.waitBody : S.confirmedBody, vars) }));
      if (b.teacher) {
        var who = fmt(S.with, { teacher: b.teacher });
        children.push(el('p', { text: who.charAt(0).toUpperCase() + who.slice(1) + '.' }));
      }
      if (!waitlisted) children.push(el('p', { text: S.emailNote }));
      children.push(again);
      root.appendChild(el('div', { class: 'tf-done', role: 'status' }, children));
    }

    load();
  }

  window.TableFrontWidget.register('classes', render);
})();

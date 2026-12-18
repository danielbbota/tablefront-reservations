/**
 * TableFront booking widget.
 *
 * Embed:
 *   <div data-tablefront-widget data-restaurant="RESTAURANT_ID"></div>
 *   <script src="https://app.tablesfront.com/widget.js" async></script>
 *
 * The same snippet serves every TableFront product. This file holds the
 * restaurant flow; for a stays or appointments business it loads
 * widget-stays.js / widget-appointments.js on demand and hands them a small
 * context (see makeContext below).
 *
 * Language follows the business's dashboard setting (en/pt/de/fr);
 * override per-embed with data-lang="pt" on the mount div if ever needed.
 *
 * Theme by setting CSS custom properties on any ancestor of the mount div:
 *   --tf-accent  brand color for buttons/selection (default #8c4225)
 *   --tf-font    font-family (default: inherit from the page)
 *   --tf-radius  corner radius (default 10px)
 *
 * When a restaurant booking is confirmed the mount div fires
 * `tablefront:booked` (bubbles, composed) with detail { date, time, party }:
 *   document.addEventListener('tablefront:booked', function (e) { ... });
 */
(function () {
  'use strict';

  var script = document.currentScript;
  var ORIGIN = script ? new URL(script.src).origin : '';

  var I18N = {
    en: {
      date: 'Date', guests: 'Guests', time: 'Time', name: 'Name', phone: 'Phone',
      email: 'Email', notes: 'Special requests (optional)', book: 'Book table',
      booking: 'Booking…', pickDate: 'Pick a date to see available times.',
      checking: 'Checking availability…',
      full: 'Fully booked online for this party size — try another date, or contact us directly.',
      closed: 'Closed on this date — please pick another day.',
      loadError: 'Could not load availability. Please try again.',
      genericError: 'Something went wrong. Please try again.',
      confirmedTitle: 'Booking confirmed!',
      confirmedBody: '{date} at {time} for {party}. A confirmation email is on its way.',
      guest1: '1 guest', guestN: '{n} guests',
    },
    pt: {
      date: 'Data', guests: 'Pessoas', time: 'Hora', name: 'Nome', phone: 'Telefone',
      email: 'Email', notes: 'Pedidos especiais (opcional)', book: 'Reservar mesa',
      booking: 'A reservar…', pickDate: 'Escolha uma data para ver os horários disponíveis.',
      checking: 'A verificar disponibilidade…',
      full: 'Reservas online esgotadas para este número de pessoas — tente outra data ou contacte-nos diretamente.',
      closed: 'Fechado nesta data — por favor escolha outro dia.',
      loadError: 'Não foi possível carregar a disponibilidade. Tente novamente.',
      genericError: 'Algo correu mal. Tente novamente.',
      confirmedTitle: 'Reserva confirmada!',
      confirmedBody: '{date} às {time} para {party}. Vai receber um email de confirmação.',
      guest1: '1 pessoa', guestN: '{n} pessoas',
    },
    de: {
      date: 'Datum', guests: 'Gäste', time: 'Uhrzeit', name: 'Name', phone: 'Telefon',
      email: 'E-Mail', notes: 'Besondere Wünsche (optional)', book: 'Tisch reservieren',
      booking: 'Wird reserviert…', pickDate: 'Wählen Sie ein Datum, um verfügbare Zeiten zu sehen.',
      checking: 'Verfügbarkeit wird geprüft…',
      full: 'Online ausgebucht für diese Personenzahl — versuchen Sie ein anderes Datum oder kontaktieren Sie uns direkt.',
      closed: 'An diesem Datum geschlossen — bitte wählen Sie einen anderen Tag.',
      loadError: 'Verfügbarkeit konnte nicht geladen werden. Bitte erneut versuchen.',
      genericError: 'Etwas ist schiefgelaufen. Bitte erneut versuchen.',
      confirmedTitle: 'Reservierung bestätigt!',
      confirmedBody: '{date} um {time} für {party}. Eine Bestätigungs-E-Mail ist unterwegs.',
      guest1: '1 Gast', guestN: '{n} Gäste',
    },
    fr: {
      date: 'Date', guests: 'Personnes', time: 'Heure', name: 'Nom', phone: 'Téléphone',
      email: 'Email', notes: 'Demandes particulières (facultatif)', book: 'Réserver une table',
      booking: 'Réservation…', pickDate: 'Choisissez une date pour voir les horaires disponibles.',
      checking: 'Vérification des disponibilités…',
      full: 'Complet en ligne pour ce nombre de personnes — essayez une autre date ou contactez-nous directement.',
      closed: 'Fermé à cette date — veuillez choisir un autre jour.',
      loadError: 'Impossible de charger les disponibilités. Veuillez réessayer.',
      genericError: 'Une erreur est survenue. Veuillez réessayer.',
      confirmedTitle: 'Réservation confirmée !',
      confirmedBody: '{date} à {time} pour {party}. Un email de confirmation est en route.',
      guest1: '1 personne', guestN: '{n} personnes',
    },
  };

  var CSS = [
    ':host{display:block;font-family:var(--tf-font,inherit);color:#1e1e1e;',
    '-webkit-font-smoothing:antialiased;}',
    '*{box-sizing:border-box;margin:0;}',
    '.tf-card{max-width:26rem;width:100%;}',
    '.tf-label{display:block;font-size:.8rem;font-weight:600;margin:.9rem 0 .3rem;',
    'letter-spacing:.02em;color:#1e1e1e;}',
    '.tf-input,.tf-select,.tf-textarea{width:100%;padding:.65rem .75rem;font:inherit;',
    'font-size:.9rem;border:1px solid #ddd3be;border-radius:var(--tf-radius,10px);',
    'background:#fff;color:#1e1e1e;}',
    '.tf-input:focus,.tf-select:focus,.tf-textarea:focus{outline:2px solid ',
    'var(--tf-accent,#8c4225);outline-offset:-1px;border-color:transparent;}',
    // Date fields read day/month/year: the native input works underneath, its
    // own text (written in the browser's order) is hidden. See dateField().
    '.tf-date{position:relative;display:block;}',
    '.tf-date>input{color:transparent;caret-color:transparent;}',
    '.tf-date>input::-webkit-datetime-edit,.tf-date>input::-webkit-date-and-time-value{opacity:0;}',
    '.tf-date>input::-webkit-calendar-picker-indicator{position:absolute;inset:0;width:100%;',
    'height:100%;margin:0;padding:0;opacity:0;cursor:pointer;}',
    '.tf-date-text{position:absolute;inset:0;display:flex;align-items:center;',
    'justify-content:space-between;gap:.5rem;padding:0 .75rem;pointer-events:none;',
    'font-size:.9rem;font-variant-numeric:tabular-nums;white-space:nowrap;color:#1e1e1e;}',
    '.tf-date-text[data-empty]>span{opacity:.45;}',
    '.tf-date-text>svg{flex:none;opacity:.55;}',
    '.tf-row{display:flex;gap:.6rem;}',
    '.tf-row>*{flex:1;min-width:0;}',
    '.tf-slots{display:grid;grid-template-columns:repeat(auto-fill,minmax(4.4rem,1fr));',
    'gap:.4rem;}',
    '.tf-slot{padding:.55rem 0;font:inherit;font-size:.85rem;text-align:center;',
    'border:1px solid #ddd3be;border-radius:var(--tf-radius,10px);background:#fff;',
    'cursor:pointer;color:#1e1e1e;transition:border-color .15s;}',
    '.tf-slot:hover{border-color:var(--tf-accent,#8c4225);}',
    '.tf-slot.tf-selected{background:var(--tf-accent,#8c4225);color:#fff;',
    'border-color:var(--tf-accent,#8c4225);}',
    '.tf-btn{width:100%;margin-top:1.1rem;padding:.75rem;font:inherit;font-size:.9rem;',
    'font-weight:600;border:0;border-radius:var(--tf-radius,10px);cursor:pointer;',
    'background:var(--tf-accent,#8c4225);color:#fff;transition:opacity .15s;}',
    '.tf-btn:hover:not(:disabled){opacity:.9;}',
    '.tf-btn:disabled{opacity:.5;cursor:default;}',
    '.tf-muted{font-size:.85rem;color:#6b5f4b;margin-top:.6rem;}',
    '.tf-error{font-size:.85rem;color:#7c3a3a;margin-top:.6rem;}',
    '.tf-done{padding:1.5rem;border:1px solid #ddd3be;background:#fff;',
    'border-radius:var(--tf-radius,10px);text-align:center;}',
    '.tf-done h3{font-size:1.05rem;margin-bottom:.4rem;color:#1e1e1e;}',
    '.tf-done p{font-size:.9rem;color:#6b5f4b;}',
    '@keyframes tf-rise{from{opacity:0;transform:translateY(8px);}to{opacity:1;transform:none;}}',
    '@keyframes tf-pop{0%{opacity:0;transform:scale(.96);}60%{transform:scale(1.01);}100%{opacity:1;transform:scale(1);}}',
    'form{animation:tf-rise .4s ease-out both;}',
    '.tf-slots{animation:tf-rise .3s ease-out both;}',
    '.tf-slot{transition:border-color .15s,transform .15s,background .15s,color .15s;}',
    '.tf-slot:hover{transform:translateY(-1px);}',
    '.tf-slot:active{transform:scale(.97);}',
    '.tf-btn{transition:opacity .15s,transform .1s;}',
    '.tf-btn:active:not(:disabled){transform:scale(.985);}',
    '.tf-done{animation:tf-pop .35s ease-out both;}',
    '@keyframes tf-shimmer{from{background-position:200% 0;}to{background-position:-200% 0;}}',
    '.tf-skel{height:2.1rem;border-radius:var(--tf-radius,10px);',
    'background:linear-gradient(100deg,#ede8dc 40%,#f7f3e8 50%,#ede8dc 60%);',
    'background-size:200% 100%;animation:tf-shimmer 1.4s linear infinite;}',
    '.tf-spinner{display:inline-block;width:.85rem;height:.85rem;margin-right:.45rem;',
    'vertical-align:-2px;border:2px solid rgba(255,255,255,.4);border-top-color:#fff;',
    'border-radius:50%;animation:tf-spin .7s linear infinite;}',
    '@keyframes tf-spin{to{transform:rotate(360deg);}}',
    '.tf-check{width:3rem;height:3rem;margin:0 auto .6rem;display:block;}',
    '.tf-check circle{fill:none;stroke:#4a7c4e;stroke-width:2.5;stroke-dasharray:151;',
    'stroke-dashoffset:151;animation:tf-draw .5s ease-out forwards;}',
    '.tf-check path{fill:none;stroke:#4a7c4e;stroke-width:3;stroke-linecap:round;',
    'stroke-linejoin:round;stroke-dasharray:36;stroke-dashoffset:36;',
    'animation:tf-draw .35s ease-out .35s forwards;}',
    '@keyframes tf-draw{to{stroke-dashoffset:0;}}',
    '@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;}',
    '.tf-check circle,.tf-check path{stroke-dashoffset:0;}}',
    '@media (max-width:420px){.tf-row{flex-direction:column;gap:0;}}',
    // Phones: iOS Safari zooms into any field under 16px and the host page is
    // left scrolling sideways. Kept last so it wins over the .9rem rules above.
    '@media (pointer:coarse),(max-width:767px){',
    '.tf-input,.tf-select,.tf-textarea,.tf-date,.tf-date>input,.tf-date>span{font-size:16px;}',
    '.tf-input,.tf-select,.tf-date>input{min-height:48px;}',
    '.tf-slot{font-size:15px;min-height:44px;}',
    '.tf-btn{font-size:16px;min-height:50px;}',
    '.tf-label{font-size:.875rem;}',
    '.tf-card{max-width:none;}}',
    ':host{display:block;max-width:100%;overflow-x:clip;}',
  ].join('');

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) {
      node.appendChild(c);
    });
    return node;
  }

  // Calendar dates are shown day/month/year. A native date input writes its
  // text in the order of the browser's language (month first on a US-English
  // browser), so the field shows this text over it instead.
  function displayDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? m[3] + '/' + m[2] + '/' + m[1] : '';
  }

  // Wraps a native date input. The input keeps its value, min/max, events and
  // system calendar; call input.tfSync() after setting input.value in code.
  function dateField(input) {
    var label = el('span', {});
    var text = el('span', { class: 'tf-date-text', 'aria-hidden': 'true' }, [label]);
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    var path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z');
    svg.appendChild(path);
    text.appendChild(svg);

    function sync() {
      var shown = displayDate(input.value);
      label.textContent = shown || '\u2013 \u2013 / \u2013 \u2013 / \u2013 \u2013 \u2013 \u2013';
      if (shown) text.removeAttribute('data-empty');
      else text.setAttribute('data-empty', '');
    }
    function open() {
      try {
        input.showPicker();
      } catch (e) {
        // Older browsers: the field still works with its own control.
      }
    }
    input.tfSync = sync;
    input.addEventListener('change', sync);
    input.addEventListener('input', sync);
    input.addEventListener('click', open);
    input.addEventListener('keydown', function (e) {
      // Typing would fill the hidden native segments in the browser's order.
      if (/^\d$/.test(e.key) || e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        open();
      }
    });
    sync();
    return el('span', { class: 'tf-date' }, [input, text]);
  }

  function isoDate(d) {
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  function fmt(template, vars) {
    return template.replace(/\{(\w+)\}/g, function (_, k) {
      return vars[k] != null ? vars[k] : '';
    });
  }

  var LOCALES = { en: 'en-GB', pt: 'pt-PT', de: 'de-DE', fr: 'fr-FR' };

  // Registry for the other products' renderers. Their scripts call
  // TableFrontWidget.register('<type>', function (ctx) { ... }).
  var REG = (window.TableFrontWidget = window.TableFrontWidget || {
    renderers: {},
    queue: {},
    loading: {},
  });
  REG.register = function (type, renderer) {
    REG.renderers[type] = renderer;
    var waiting = REG.queue[type] || [];
    REG.queue[type] = [];
    waiting.forEach(function (ctx) { renderer(ctx); });
  };

  function loadVertical(type, ctx) {
    if (REG.renderers[type]) {
      REG.renderers[type](ctx);
      return;
    }
    (REG.queue[type] = REG.queue[type] || []).push(ctx);
    if (REG.loading[type]) return;
    REG.loading[type] = true;
    var tag = document.createElement('script');
    tag.src = ORIGIN + '/widget-' + type + '.js';
    tag.async = true;
    tag.onerror = function () {
      REG.loading[type] = false;
      var waiting = REG.queue[type] || [];
      REG.queue[type] = [];
      waiting.forEach(function (c) { c.fail(); });
    };
    document.head.appendChild(tag);
  }

  function initWidget(mount) {
    var restaurantId = mount.getAttribute('data-restaurant');
    if (!restaurantId || mount.__tfInit) return;
    mount.__tfInit = true;

    var shadow = mount.attachShadow({ mode: 'open' });
    var style = document.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);

    var root = el('div', { class: 'tf-card' });
    shadow.appendChild(root);

    // Language priority: explicit data-lang attribute > guest's browser
    // language (tourists!) > the restaurant's configured language > English.
    var attrLang = mount.getAttribute('data-lang');
    var browserLang = (navigator.languages || [navigator.language || ''])
      .map(function (l) { return String(l).slice(0, 2).toLowerCase(); })
      .filter(function (l) { return I18N[l]; })[0] || null;

    var state = {
      lang: (attrLang && I18N[attrLang] ? attrLang : null) || browserLang,
      date: '',
      party: 2,
      time: null,
      slots: [],
      maxParty: 8,
      horizonDays: 60,
      loading: false,
    };

    function T(key) {
      var lang = I18N[state.lang] ? state.lang : 'en';
      return I18N[lang][key];
    }

    // Fetch restaurant config (language, limits), then render.
    fetch(ORIGIN + '/api/public/config?restaurant=' + encodeURIComponent(restaurantId))
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (cfg) {
        if (cfg) {
          if (!state.lang) state.lang = cfg.language;
          state.maxParty = cfg.maxPartySize || state.maxParty;
          state.horizonDays = cfg.horizonDays || state.horizonDays;
        }
        var type = cfg && cfg.businessType;
        if (type === 'stays' || type === 'appointments' || type === 'classes') {
          loadVertical(type, makeContext(cfg));
          return;
        }
        render();
      });

    // What a product script (widget-stays.js, widget-appointments.js,
    // widget-classes.js) gets.
    function makeContext(cfg) {
      var lang = I18N[state.lang] ? state.lang : 'en';
      var locale = LOCALES[lang];
      function request(path, init) {
        return fetch(ORIGIN + path, init)
          .then(function (r) {
            return r.json().then(
              function (d) { return { ok: r.ok, status: r.status, d: d }; },
              function () { return { ok: false, status: r.status, d: {} }; }
            );
          })
          .catch(function () { return { ok: false, status: 0, d: {} }; });
      }
      return {
        root: root,
        mount: mount,
        origin: ORIGIN,
        businessId: restaurantId,
        // Lets one product hand part of its screen to another's renderer
        // (classes → private sessions).
        loadRenderer: loadVertical,
        config: cfg,
        lang: lang,
        locale: locale,
        el: el,
        fmt: fmt,
        isoDate: isoDate,
        dateField: dateField,
        // Shared strings: name, phone, email, genericError, loadError.
        T: T,
        addCss: function (css) {
          var extra = document.createElement('style');
          extra.textContent = css;
          shadow.appendChild(extra);
        },
        // Both resolve to { ok, status, d } and never reject.
        getJson: function (path) { return request(path); },
        postJson: function (path, body) {
          return request(path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
        },
        money: function (cents) {
          try {
            return new Intl.NumberFormat(locale, {
              style: 'currency',
              currency: cfg.currency || 'EUR',
            }).format(cents / 100);
          } catch (e) {
            return (cents / 100).toFixed(2) + ' ' + (cfg.currency || 'EUR');
          }
        },
        // "2026-07-12" → "Sun, 12 Jul" in the guest's language.
        formatDate: function (iso, options) {
          var p = String(iso).split('-').map(Number);
          return new Date(Date.UTC(p[0], p[1] - 1, p[2])).toLocaleDateString(
            locale,
            Object.assign({ weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }, options || {})
          );
        },
        checkIcon: function () {
          var check = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          check.setAttribute('class', 'tf-check');
          check.setAttribute('viewBox', '0 0 52 52');
          check.setAttribute('aria-hidden', 'true');
          check.innerHTML = '<circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/>';
          return check;
        },
        // Put a button into its "working" state: disabled, spinner + text.
        busy: function (button, text) {
          button.disabled = true;
          button.textContent = '';
          button.appendChild(el('span', { class: 'tf-spinner', 'aria-hidden': 'true' }));
          button.appendChild(document.createTextNode(text));
        },
        fail: function () {
          root.textContent = '';
          root.appendChild(el('p', { class: 'tf-error', text: T('genericError') }));
        },
      };
    }

    function render() {
      var today = new Date();
      var maxDate = new Date();
      maxDate.setDate(maxDate.getDate() + state.horizonDays);

      var dateInput = el('input', {
        class: 'tf-input',
        type: 'date',
        min: isoDate(today),
        max: isoDate(maxDate),
        'aria-label': T('date'),
      });

      var partySelect = el('select', { class: 'tf-select', 'aria-label': T('guests') });
      for (var i = 1; i <= state.maxParty; i++) {
        var opt = el('option', {
          value: String(i),
          text: i === 1 ? T('guest1') : fmt(T('guestN'), { n: i }),
        });
        if (i === state.party) opt.selected = true;
        partySelect.appendChild(opt);
      }

      var slotsWrap = el('div', { class: 'tf-slots' });
      var slotsMsg = el('p', { class: 'tf-muted', text: T('pickDate') });

      var nameInput = el('input', { class: 'tf-input', type: 'text', autocomplete: 'name', required: '' });
      var phoneInput = el('input', { class: 'tf-input', type: 'tel', autocomplete: 'tel', required: '' });
      var emailInput = el('input', { class: 'tf-input', type: 'email', autocomplete: 'email', required: '' });
      var notesInput = el('textarea', { class: 'tf-textarea', rows: '2' });

      var submitBtn = el('button', { class: 'tf-btn', type: 'submit', text: T('book') });
      var errorMsg = el('p', { class: 'tf-error' });
      errorMsg.hidden = true;

      function renderSlots() {
        slotsWrap.textContent = '';
        state.time = null;
        submitBtn.disabled = true;

        if (!state.date) {
          slotsMsg.textContent = T('pickDate');
          slotsMsg.hidden = false;
          return;
        }
        if (state.loading) {
          slotsMsg.hidden = true;
          for (var k = 0; k < 6; k++) {
            slotsWrap.appendChild(el('div', { class: 'tf-skel', 'aria-hidden': 'true' }));
          }
          slotsWrap.setAttribute('aria-busy', 'true');
          slotsWrap.setAttribute('aria-label', T('checking'));
          return;
        }
        slotsWrap.removeAttribute('aria-busy');

        var open = state.slots.filter(function (s) {
          return s.remaining >= state.party;
        });
        if (!open.length) {
          slotsMsg.textContent = state.slots.length ? T('full') : T('closed');
          slotsMsg.hidden = false;
          return;
        }

        slotsMsg.hidden = true;
        open.forEach(function (s) {
          var b = el('button', { class: 'tf-slot', type: 'button', text: s.time });
          b.addEventListener('click', function () {
            state.time = s.time;
            slotsWrap.querySelectorAll('.tf-slot').forEach(function (n) {
              n.classList.remove('tf-selected');
            });
            b.classList.add('tf-selected');
            submitBtn.disabled = false;
          });
          slotsWrap.appendChild(b);
        });
      }

      function showError(msg) {
        errorMsg.textContent = msg || '';
        errorMsg.hidden = !msg;
      }

      function loadAvailability() {
        if (!state.date) return;
        state.loading = true;
        showError(null);
        renderSlots();

        fetch(
          ORIGIN + '/api/public/availability?restaurant=' +
            encodeURIComponent(restaurantId) + '&date=' + encodeURIComponent(state.date)
        )
          .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
          .then(function (res) {
            state.loading = false;
            if (!res.ok) {
              state.slots = [];
              showError(res.d.error || T('loadError'));
            } else {
              state.slots = res.d.slots;
            }
            renderSlots();
          })
          .catch(function () {
            state.loading = false;
            state.slots = [];
            showError(T('loadError'));
            renderSlots();
          });
      }

      dateInput.addEventListener('change', function () {
        state.date = dateInput.value;
        loadAvailability();
      });
      partySelect.addEventListener('change', function () {
        state.party = Number(partySelect.value);
        renderSlots();
      });

      var form = el('form', {}, [
        el('div', { class: 'tf-row' }, [
          el('div', {}, [el('label', { class: 'tf-label', text: T('date') }), dateField(dateInput)]),
          el('div', {}, [el('label', { class: 'tf-label', text: T('guests') }), partySelect]),
        ]),
        el('label', { class: 'tf-label', text: T('time') }),
        slotsMsg,
        slotsWrap,
        el('label', { class: 'tf-label', text: T('name') }),
        nameInput,
        el('div', { class: 'tf-row' }, [
          el('div', {}, [el('label', { class: 'tf-label', text: T('phone') }), phoneInput]),
          el('div', {}, [el('label', { class: 'tf-label', text: T('email') }), emailInput]),
        ]),
        el('label', { class: 'tf-label', text: T('notes') }),
        notesInput,
        errorMsg,
        submitBtn,
      ]);
      submitBtn.disabled = true;
      root.textContent = '';
      root.appendChild(form);

      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!state.time) return;
        submitBtn.disabled = true;
        submitBtn.textContent = '';
        submitBtn.appendChild(el('span', { class: 'tf-spinner', 'aria-hidden': 'true' }));
        submitBtn.appendChild(document.createTextNode(T('booking')));
        showError(null);

        fetch(ORIGIN + '/api/public/bookings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            restaurant: restaurantId,
            date: state.date,
            time: state.time,
            partySize: state.party,
            name: nameInput.value.trim(),
            phone: phoneInput.value.trim(),
            email: emailInput.value.trim(),
            notes: notesInput.value.trim(),
            lang: I18N[state.lang] ? state.lang : 'en',
          }),
        })
          .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
          .then(function (res) {
            if (!res.ok) {
              submitBtn.disabled = false;
              submitBtn.textContent = T('book');
              showError(res.d.error || T('genericError'));
              if (res.d.code === 'SLOT_FULL') loadAvailability();
              return;
            }
            var b = res.d.booking;
            var party = b.partySize === 1 ? T('guest1') : fmt(T('guestN'), { n: b.partySize });
            root.textContent = '';
            var check = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            check.setAttribute('class', 'tf-check');
            check.setAttribute('viewBox', '0 0 52 52');
            check.setAttribute('aria-hidden', 'true');
            check.innerHTML = '<circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/>';
            root.appendChild(
              el('div', { class: 'tf-done' }, [
                check,
                el('h3', { text: T('confirmedTitle') }),
                el('p', { text: fmt(T('confirmedBody'), { date: b.date, time: b.time, party: party }) }),
              ])
            );
            // Lets the host site react (analytics, thank-you page) without
            // watching the shadow DOM for .tf-done.
            mount.dispatchEvent(new CustomEvent('tablefront:booked', {
              bubbles: true,
              composed: true,
              detail: { date: b.date, time: b.time, party: party },
            }));
          })
          .catch(function () {
            submitBtn.disabled = false;
            submitBtn.textContent = T('book');
            showError(T('genericError'));
          });
      });
    }
  }

  function initAll() {
    document.querySelectorAll('[data-tablefront-widget]').forEach(initWidget);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAll);
  } else {
    initAll();
  }
})();

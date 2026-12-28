/**
 * TableFront order widget: pick-up and delivery from the restaurant's menu.
 *
 * Embed:
 *   <div data-tablefront-orders data-restaurant="RESTAURANT_ID"></div>
 *   <script src="https://app.tablesfront.com/widget-orders.js" async></script>
 *
 * The customer picks dishes from the menu the owner keeps in the TableFront
 * dashboard, chooses pick-up or delivery and a time, and leaves a name, phone
 * and email. Payment happens at the restaurant or at the door.
 *
 * Language: data-lang="pt" on the mount div > the visitor's browser language
 * > the restaurant's own language.
 *
 * Theme by setting CSS custom properties on any ancestor of the mount div:
 *   --tf-accent   buttons and prices (default #8c4225)
 *   --tf-on-accent text on buttons (default #fff)
 *   --tf-font     font-family (default: inherit from the page)
 *   --tf-heading  font-family of titles (default: --tf-font)
 *   --tf-radius   corner radius (default 10px)
 *   --tf-ink      text colour (default: inherit from the page)
 *   --tf-surface  background of the basket bar and fields (default #fff)
 *
 * When an order is placed the mount div fires `tablefront:ordered`
 * (bubbles), with detail { id, number, type, date, time, totalCents }.
 */
(function () {
  'use strict';

  var script = document.currentScript;
  var ORIGIN = script ? new URL(script.src).origin : '';
  var LANGS = ['en', 'pt', 'de', 'fr'];

  var T = {
    en: {
      loadError: 'Orders could not be loaded. Please try again.',
      closed: 'Online orders are not available right now.',
      noTimes: 'No times are available for the next days.',
      add: 'Add',
      more: 'One more',
      less: 'One less',
      basket: 'View order',
      yourOrder: 'Your order',
      back: 'Back to the menu',
      pickup: 'Pick-up',
      delivery: 'Delivery',
      how: 'How do you want it?',
      day: 'Day',
      time: 'Time',
      today: 'Today',
      name: 'Name',
      phone: 'Phone',
      email: 'Email',
      address: 'Delivery address',
      notes: 'Notes (optional)',
      notesHint: 'Allergies, door code…',
      dishes: 'Dishes',
      deliveryFee: 'Delivery',
      total: 'Total',
      pay: { pickup: 'You pay at the restaurant when you pick it up.', delivery: 'You pay on delivery.' },
      area: 'We deliver to: ',
      min: 'Minimum order for delivery: ',
      send: 'Place order',
      sending: 'Sending…',
      required: 'Please fill in this field.',
      emailInvalid: 'Please enter a valid email.',
      doneTitle: 'Order received',
      done: 'Order {n} for {time}. We sent the details to {email}. The restaurant will confirm it shortly.',
      again: 'New order',
      allergens: 'Allergens',
      err: {
        ORDER_ITEM_UNAVAILABLE: 'One of the dishes is no longer available. Please review your order.',
        ORDER_BELOW_MINIMUM: 'Your order is below the minimum for delivery.',
        ORDER_TIME_UNAVAILABLE: 'That time is no longer available. Please pick another.',
        ORDER_TYPE_UNAVAILABLE: 'That option is no longer available.',
        ORDERS_CLOSED: 'Online orders are not available right now.',
        generic: 'The order could not be placed. Please try again.',
      },
    },
    pt: {
      loadError: 'Não foi possível carregar os pedidos. Tente novamente.',
      closed: 'Os pedidos online não estão disponíveis neste momento.',
      noTimes: 'Não há horas disponíveis nos próximos dias.',
      add: 'Adicionar',
      more: 'Mais um',
      less: 'Menos um',
      basket: 'Ver pedido',
      yourOrder: 'O seu pedido',
      back: 'Voltar ao menu',
      pickup: 'Levantar',
      delivery: 'Entrega',
      how: 'Como prefere?',
      day: 'Dia',
      time: 'Hora',
      today: 'Hoje',
      name: 'Nome',
      phone: 'Telefone',
      email: 'Email',
      address: 'Morada de entrega',
      notes: 'Notas (opcional)',
      notesHint: 'Alergias, código da porta…',
      dishes: 'Pratos',
      deliveryFee: 'Entrega',
      total: 'Total',
      pay: { pickup: 'Paga no restaurante, ao levantar.', delivery: 'Paga na entrega.' },
      area: 'Entregamos em: ',
      min: 'Pedido mínimo para entrega: ',
      send: 'Fazer pedido',
      sending: 'A enviar…',
      required: 'Preencha este campo.',
      emailInvalid: 'Introduza um email válido.',
      doneTitle: 'Pedido recebido',
      done: 'Pedido {n} para as {time}. Enviámos os detalhes para {email}. O restaurante vai confirmá-lo em breve.',
      again: 'Novo pedido',
      allergens: 'Alergénios',
      err: {
        ORDER_ITEM_UNAVAILABLE: 'Um dos pratos já não está disponível. Reveja o seu pedido.',
        ORDER_BELOW_MINIMUM: 'O seu pedido está abaixo do mínimo para entrega.',
        ORDER_TIME_UNAVAILABLE: 'Essa hora já não está disponível. Escolha outra.',
        ORDER_TYPE_UNAVAILABLE: 'Essa opção já não está disponível.',
        ORDERS_CLOSED: 'Os pedidos online não estão disponíveis neste momento.',
        generic: 'Não foi possível fazer o pedido. Tente novamente.',
      },
    },
    de: {
      loadError: 'Die Bestellungen konnten nicht geladen werden. Bitte erneut versuchen.',
      closed: 'Online-Bestellungen sind derzeit nicht möglich.',
      noTimes: 'In den nächsten Tagen sind keine Zeiten verfügbar.',
      add: 'Hinzufügen',
      more: 'Eins mehr',
      less: 'Eins weniger',
      basket: 'Bestellung ansehen',
      yourOrder: 'Ihre Bestellung',
      back: 'Zurück zur Speisekarte',
      pickup: 'Abholung',
      delivery: 'Lieferung',
      how: 'Wie möchten Sie es?',
      day: 'Tag',
      time: 'Uhrzeit',
      today: 'Heute',
      name: 'Name',
      phone: 'Telefon',
      email: 'E-Mail',
      address: 'Lieferadresse',
      notes: 'Anmerkungen (optional)',
      notesHint: 'Allergien, Türcode…',
      dishes: 'Speisen',
      deliveryFee: 'Lieferung',
      total: 'Gesamt',
      pay: { pickup: 'Sie zahlen bei der Abholung im Restaurant.', delivery: 'Sie zahlen bei der Lieferung.' },
      area: 'Wir liefern nach: ',
      min: 'Mindestbestellwert für Lieferung: ',
      send: 'Bestellen',
      sending: 'Wird gesendet…',
      required: 'Bitte füllen Sie dieses Feld aus.',
      emailInvalid: 'Bitte geben Sie eine gültige E-Mail ein.',
      doneTitle: 'Bestellung eingegangen',
      done: 'Bestellung {n} für {time}. Die Details haben wir an {email} gesendet. Das Restaurant bestätigt in Kürze.',
      again: 'Neue Bestellung',
      allergens: 'Allergene',
      err: {
        ORDER_ITEM_UNAVAILABLE: 'Eine der Speisen ist nicht mehr verfügbar. Bitte prüfen Sie Ihre Bestellung.',
        ORDER_BELOW_MINIMUM: 'Ihre Bestellung liegt unter dem Mindestbestellwert für Lieferung.',
        ORDER_TIME_UNAVAILABLE: 'Diese Zeit ist nicht mehr verfügbar. Bitte wählen Sie eine andere.',
        ORDER_TYPE_UNAVAILABLE: 'Diese Option ist nicht mehr verfügbar.',
        ORDERS_CLOSED: 'Online-Bestellungen sind derzeit nicht möglich.',
        generic: 'Die Bestellung konnte nicht aufgegeben werden. Bitte erneut versuchen.',
      },
    },
    fr: {
      loadError: 'Impossible de charger les commandes. Veuillez réessayer.',
      closed: 'Les commandes en ligne ne sont pas disponibles pour le moment.',
      noTimes: 'Aucun horaire disponible ces prochains jours.',
      add: 'Ajouter',
      more: 'Un de plus',
      less: 'Un de moins',
      basket: 'Voir la commande',
      yourOrder: 'Votre commande',
      back: 'Retour à la carte',
      pickup: 'À emporter',
      delivery: 'Livraison',
      how: 'Comment la voulez-vous ?',
      day: 'Jour',
      time: 'Heure',
      today: 'Aujourd’hui',
      name: 'Nom',
      phone: 'Téléphone',
      email: 'E-mail',
      address: 'Adresse de livraison',
      notes: 'Remarques (facultatif)',
      notesHint: 'Allergies, code de la porte…',
      dishes: 'Plats',
      deliveryFee: 'Livraison',
      total: 'Total',
      pay: { pickup: 'Vous payez au restaurant, au retrait.', delivery: 'Vous payez à la livraison.' },
      area: 'Nous livrons à : ',
      min: 'Commande minimum pour la livraison : ',
      send: 'Commander',
      sending: 'Envoi…',
      required: 'Veuillez remplir ce champ.',
      emailInvalid: 'Veuillez saisir un e-mail valide.',
      doneTitle: 'Commande reçue',
      done: 'Commande {n} pour {time}. Nous avons envoyé les détails à {email}. Le restaurant la confirmera sous peu.',
      again: 'Nouvelle commande',
      allergens: 'Allergènes',
      err: {
        ORDER_ITEM_UNAVAILABLE: 'L’un des plats n’est plus disponible. Veuillez revoir votre commande.',
        ORDER_BELOW_MINIMUM: 'Votre commande est inférieure au minimum pour la livraison.',
        ORDER_TIME_UNAVAILABLE: 'Cet horaire n’est plus disponible. Veuillez en choisir un autre.',
        ORDER_TYPE_UNAVAILABLE: 'Cette option n’est plus disponible.',
        ORDERS_CLOSED: 'Les commandes en ligne ne sont pas disponibles pour le moment.',
        generic: 'La commande n’a pas pu être passée. Veuillez réessayer.',
      },
    },
  };

  var A = 'var(--tf-accent,#8c4225)';
  var CSS = [
    ':host{display:block;font-family:var(--tf-font,inherit);color:var(--tf-ink,inherit);-webkit-font-smoothing:antialiased;}',
    '*{box-sizing:border-box;margin:0;padding:0;}',
    'button{font:inherit;color:inherit;cursor:pointer;background:none;border:0;}',
    'button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid ' + A + ';outline-offset:2px;}',
    '.tf-nav{display:flex;gap:.5rem;overflow-x:auto;padding:.25rem 0 1rem;scrollbar-width:none;-webkit-overflow-scrolling:touch;}',
    '.tf-nav::-webkit-scrollbar{display:none;}',
    '.tf-nav a{flex:none;min-height:2.75rem;display:inline-flex;align-items:center;padding:0 1rem;font-size:.875rem;font-weight:600;',
    'text-decoration:none;color:inherit;white-space:nowrap;border:1px solid color-mix(in srgb,currentColor 20%,transparent);border-radius:999px;}',
    '.tf-section{padding:1rem 0 1.5rem;scroll-margin-top:5rem;}',
    'h2{font-family:var(--tf-heading,var(--tf-font,inherit));font-size:1.5rem;line-height:1.2;font-weight:600;}',
    '.tf-section>p{margin-top:.35rem;font-size:.95rem;opacity:.7;line-height:1.5;}',
    '.tf-list{list-style:none;margin-top:1rem;display:grid;gap:1.25rem 2.5rem;grid-template-columns:repeat(auto-fill,minmax(min(100%,22rem),1fr));}',
    '.tf-item{display:flex;gap:.9rem;align-items:flex-start;}',
    '.tf-photo{flex:none;width:5.5rem;height:5.5rem;object-fit:cover;display:block;border-radius:var(--tf-radius,10px);background:color-mix(in srgb,currentColor 8%,transparent);}',
    '.tf-body{flex:1;min-width:0;}',
    '.tf-head{display:flex;align-items:baseline;gap:.75rem;justify-content:space-between;}',
    'h3{font-size:1.05rem;line-height:1.3;font-weight:600;overflow-wrap:anywhere;}',
    '.tf-price{flex:none;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;color:' + A + ';}',
    '.tf-desc{margin-top:.25rem;font-size:.925rem;line-height:1.5;opacity:.75;overflow-wrap:anywhere;}',
    '.tf-more{margin-top:.4rem;font-size:.8rem;}',
    '.tf-more summary{cursor:pointer;opacity:.65;min-height:1.75rem;display:inline-flex;align-items:center;}',
    '.tf-more p{margin-top:.15rem;opacity:.75;line-height:1.5;}',
    '.tf-act{margin-top:.6rem;display:flex;align-items:center;gap:.5rem;}',
    '.tf-add{min-height:2.75rem;padding:0 1.1rem;border-radius:999px;font-size:.9rem;font-weight:600;border:1px solid ' + A + ';color:' + A + ';}',
    '.tf-add:hover{background:' + A + ';color:var(--tf-on-accent,#fff);}',
    '.tf-step{display:inline-flex;align-items:center;border:1px solid ' + A + ';border-radius:999px;}',
    '.tf-step button{width:2.75rem;height:2.75rem;font-size:1.25rem;line-height:1;color:' + A + ';border-radius:999px;}',
    '.tf-step span{min-width:1.75rem;text-align:center;font-weight:600;font-variant-numeric:tabular-nums;}',
    '.tf-bar{position:sticky;bottom:max(.75rem,env(safe-area-inset-bottom));z-index:2;margin-top:1rem;}',
    '.tf-main{display:flex;width:100%;min-height:3.25rem;align-items:center;justify-content:space-between;gap:1rem;padding:.75rem 1.25rem;',
    'border-radius:999px;background:' + A + ';color:var(--tf-on-accent,#fff);font-weight:600;font-size:1rem;box-shadow:0 8px 24px rgba(0,0,0,.18);}',
    '.tf-main[disabled]{opacity:.55;cursor:default;box-shadow:none;}',
    '.tf-main.tf-center{justify-content:center;}',
    '.tf-count{display:inline-flex;min-width:1.6rem;height:1.6rem;align-items:center;justify-content:center;border-radius:999px;margin-right:.5rem;',
    'background:var(--tf-on-accent,#fff);color:' + A + ';font-size:.85rem;font-variant-numeric:tabular-nums;}',
    '.tf-back{min-height:2.75rem;font-size:.9rem;font-weight:600;color:' + A + ';}',
    '.tf-lines{list-style:none;margin-top:1rem;}',
    '.tf-lines li{display:flex;align-items:center;gap:.75rem;padding:.6rem 0;border-bottom:1px solid color-mix(in srgb,currentColor 12%,transparent);}',
    '.tf-lines .tf-n{flex:1;min-width:0;font-weight:600;overflow-wrap:anywhere;}',
    '.tf-form{margin-top:1.25rem;display:grid;gap:1rem;max-width:34rem;}',
    '.tf-row{display:grid;gap:1rem;grid-template-columns:1fr 1fr;}',
    'label,legend{display:block;font-size:.875rem;font-weight:600;}',
    'fieldset{border:0;}',
    'input,select,textarea{display:block;width:100%;min-width:0;margin-top:.35rem;padding:.7rem .8rem;font:inherit;font-size:16px;color:inherit;',
    'background:var(--tf-surface,#fff);border:1px solid color-mix(in srgb,currentColor 25%,transparent);border-radius:var(--tf-radius,10px);}',
    'textarea{min-height:4.5rem;resize:vertical;}',
    '.tf-seg{display:grid;grid-template-columns:1fr 1fr;gap:.5rem;margin-top:.35rem;}',
    '.tf-seg button{min-height:2.75rem;border-radius:var(--tf-radius,10px);font-weight:600;border:1px solid color-mix(in srgb,currentColor 25%,transparent);}',
    '.tf-seg button[aria-pressed="true"]{background:' + A + ';border-color:' + A + ';color:var(--tf-on-accent,#fff);}',
    '.tf-hint{font-size:.85rem;opacity:.7;line-height:1.5;}',
    '.tf-err{font-size:.85rem;color:#b3261e;margin-top:.3rem;}',
    '.tf-sum{display:grid;gap:.35rem;padding-top:.75rem;border-top:1px solid color-mix(in srgb,currentColor 12%,transparent);font-variant-numeric:tabular-nums;}',
    '.tf-sum div{display:flex;justify-content:space-between;gap:1rem;}',
    '.tf-sum .tf-tot{font-weight:700;font-size:1.1rem;}',
    '.tf-msg{font-size:.95rem;opacity:.75;padding:1rem 0;line-height:1.5;}',
    '.tf-done{padding:1.5rem 0;max-width:34rem;}',
    '.tf-done p{margin:.6rem 0 1.25rem;line-height:1.6;}',
    '@keyframes tf-shimmer{from{background-position:200% 0;}to{background-position:-200% 0;}}',
    '.tf-skel{height:5.5rem;margin-bottom:1rem;border-radius:var(--tf-radius,10px);',
    'background:linear-gradient(100deg,rgba(128,128,128,.12) 40%,rgba(128,128,128,.05) 50%,rgba(128,128,128,.12) 60%);background-size:200% 100%;animation:tf-shimmer 1.4s linear infinite;}',
    '@media (max-width:26rem){.tf-row{grid-template-columns:1fr;}}',
    '@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;}}',
  ].join('');

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function pickLang(mount) {
    var attr = (mount.getAttribute('data-lang') || '').slice(0, 2).toLowerCase();
    if (LANGS.indexOf(attr) !== -1) return attr;
    var browser = navigator.languages || [navigator.language || ''];
    for (var i = 0; i < browser.length; i++) {
      var code = String(browser[i]).slice(0, 2).toLowerCase();
      if (LANGS.indexOf(code) !== -1) return code;
    }
    return '';
  }

  function getJson(url) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    });
  }

  function initOrders(mount) {
    if (mount.__tfOrders) return;
    mount.__tfOrders = true;
    var restaurant = mount.getAttribute('data-restaurant');
    if (!restaurant) return;

    var shadow = mount.attachShadow({ mode: 'open' });
    var style = document.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);
    var root = el('div');
    shadow.appendChild(root);
    for (var i = 0; i < 3; i++) root.appendChild(el('div', 'tf-skel'));

    var asked = pickLang(mount);
    var query = '?restaurant=' + encodeURIComponent(restaurant) + (asked ? '&lang=' + asked : '');
    var t = T[asked] || T.en;
    var menu, config, money;
    var cart = {}; // item id -> quantity
    var items = {}; // item id -> menu item
    var form = { type: '', date: '', time: '', name: '', phone: '', email: '', address: '', notes: '' };
    var view = 'menu';
    var sending = false;
    var serverError = '';

    function count() {
      return Object.keys(cart).reduce(function (n, id) {
        return n + cart[id];
      }, 0);
    }
    function subtotal() {
      return Object.keys(cart).reduce(function (n, id) {
        return n + cart[id] * items[id].priceCents;
      }, 0);
    }
    function fee() {
      return form.type === 'delivery' ? config.delivery.feeCents : 0;
    }
    function belowMin() {
      return form.type === 'delivery' && subtotal() < config.delivery.minCents;
    }
    function setQty(id, qty) {
      if (qty <= 0) delete cart[id];
      else cart[id] = Math.min(qty, 99);
    }
    function daysFor(type) {
      return config.days.filter(function (d) {
        return d.slots[type] && d.slots[type].length;
      });
    }
    /** Keep the chosen day and time valid for the chosen way of ordering. */
    function settle() {
      if (config.types.indexOf(form.type) === -1) form.type = config.types[0];
      var days = daysFor(form.type);
      if (!days.length && config.types.length > 1) {
        var other = config.types[form.type === config.types[0] ? 1 : 0];
        if (daysFor(other).length) {
          form.type = other;
          days = daysFor(other);
        }
      }
      var day = days.filter(function (d) {
        return d.date === form.date;
      })[0] || days[0];
      form.date = day ? day.date : '';
      var slots = day ? day.slots[form.type] : [];
      if (slots.indexOf(form.time) === -1) form.time = slots[0] || '';
    }

    function stepper(id, onChange) {
      var box = el('div', 'tf-step');
      var minus = el('button', null, '−');
      minus.type = 'button';
      minus.setAttribute('aria-label', t.less + ': ' + items[id].name);
      var plus = el('button', null, '+');
      plus.type = 'button';
      plus.setAttribute('aria-label', t.more + ': ' + items[id].name);
      var qty = el('span', null, String(cart[id]));
      qty.setAttribute('aria-live', 'polite');
      minus.addEventListener('click', function () {
        setQty(id, cart[id] - 1);
        onChange('minus');
      });
      plus.addEventListener('click', function () {
        setQty(id, cart[id] + 1);
        onChange('plus');
      });
      box.appendChild(minus);
      box.appendChild(qty);
      box.appendChild(plus);
      return box;
    }

    function refocus(selector) {
      var target = root.querySelector(selector);
      if (target) target.focus();
    }

    function renderMenu() {
      root.textContent = '';
      var sections = menu.sections || [];
      if (sections.length > 1) {
        var nav = el('nav', 'tf-nav');
        nav.setAttribute('aria-label', menu.restaurant.name);
        sections.forEach(function (section) {
          var link = el('a', null, section.name);
          link.href = '#tf-o-' + section.id;
          link.addEventListener('click', function (event) {
            event.preventDefault();
            var target = root.querySelector('#tf-o-' + section.id);
            if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
          nav.appendChild(link);
        });
        root.appendChild(nav);
      }

      sections.forEach(function (section) {
        var block = el('section', 'tf-section');
        block.id = 'tf-o-' + section.id;
        block.appendChild(el('h2', null, section.name));
        if (section.description) block.appendChild(el('p', null, section.description));
        var list = el('ul', 'tf-list');
        section.items.forEach(function (item) {
          var row = el('li', 'tf-item');
          if (item.photo) {
            var img = el('img', 'tf-photo');
            img.src = item.photo;
            img.alt = item.name;
            img.loading = 'lazy';
            img.decoding = 'async';
            img.width = 176;
            img.height = 176;
            row.appendChild(img);
          }
          var body = el('div', 'tf-body');
          var head = el('div', 'tf-head');
          head.appendChild(el('h3', null, item.name));
          if (item.price) head.appendChild(el('span', 'tf-price', item.price));
          body.appendChild(head);
          if (item.description) body.appendChild(el('p', 'tf-desc', item.description));
          if (item.allergens && item.allergens.length) {
            var more = el('details', 'tf-more');
            more.appendChild(el('summary', null, menu.labels.allergensTitle || t.allergens));
            more.appendChild(
              el(
                'p',
                null,
                item.allergens
                  .map(function (a) {
                    return menu.labels.allergens[a] || a;
                  })
                  .join(', ')
              )
            );
            body.appendChild(more);
          }
          if (item.priceCents !== null && item.priceCents !== undefined) {
            var act = el('div', 'tf-act');
            act.setAttribute('data-item', item.id);
            var draw = function (focus) {
              act.textContent = '';
              if (cart[item.id]) {
                act.appendChild(
                  stepper(item.id, function (which) {
                    draw(which);
                    drawBar();
                  })
                );
              } else {
                var add = el('button', 'tf-add', t.add);
                add.type = 'button';
                add.setAttribute('aria-label', t.add + ': ' + item.name);
                add.addEventListener('click', function () {
                  setQty(item.id, 1);
                  draw('plus');
                  drawBar();
                });
                act.appendChild(add);
              }
              if (focus) {
                var buttons = act.querySelectorAll('button');
                var target = buttons.length === 1 ? buttons[0] : buttons[focus === 'minus' ? 0 : 1];
                if (target) target.focus();
              }
            };
            draw();
            body.appendChild(act);
          }
          row.appendChild(body);
          list.appendChild(row);
        });
        block.appendChild(list);
        root.appendChild(block);
      });

      var bar = el('div', 'tf-bar');
      root.appendChild(bar);
      function drawBar() {
        bar.textContent = '';
        var n = count();
        if (!n) return;
        var open = el('button', 'tf-main');
        open.type = 'button';
        var left = el('span');
        left.appendChild(el('span', 'tf-count', String(n)));
        left.appendChild(document.createTextNode(t.basket));
        open.appendChild(left);
        open.appendChild(el('span', null, money(subtotal())));
        open.addEventListener('click', function () {
          view = 'checkout';
          serverError = '';
          render();
          mount.scrollIntoView({ behavior: 'smooth', block: 'start' });
          refocus('.tf-back');
        });
        bar.appendChild(open);
      }
      drawBar();
    }

    function field(labelText, name, type, extra) {
      var wrap = el('div');
      var label = el('label', null, labelText);
      var input = el(type === 'textarea' ? 'textarea' : 'input');
      if (type !== 'textarea') input.type = type;
      input.name = name;
      input.id = 'tf-o-f-' + name;
      label.htmlFor = input.id;
      input.value = form[name];
      Object.keys(extra || {}).forEach(function (key) {
        input.setAttribute(key, extra[key]);
      });
      input.addEventListener('input', function () {
        form[name] = input.value;
        var err = wrap.querySelector('.tf-err');
        if (err) err.remove();
        input.removeAttribute('aria-invalid');
      });
      wrap.appendChild(label);
      wrap.appendChild(input);
      return wrap;
    }

    function select(labelText, name, options) {
      var wrap = el('div');
      var label = el('label', null, labelText);
      var input = el('select');
      input.id = 'tf-o-f-' + name;
      label.htmlFor = input.id;
      options.forEach(function (o) {
        var option = el('option', null, o.label);
        option.value = o.value;
        input.appendChild(option);
      });
      input.value = form[name];
      input.addEventListener('change', function () {
        form[name] = input.value;
        render();
        refocus('#tf-o-f-' + name);
      });
      wrap.appendChild(label);
      wrap.appendChild(input);
      return wrap;
    }

    function renderCheckout() {
      root.textContent = '';
      settle();
      var back = el('button', 'tf-back', '← ' + t.back);
      back.type = 'button';
      back.addEventListener('click', function () {
        view = 'menu';
        render();
      });
      root.appendChild(back);
      var title = el('h2', null, t.yourOrder);
      title.style.marginTop = '.5rem';
      root.appendChild(title);

      var lines = el('ul', 'tf-lines');
      Object.keys(cart).forEach(function (id) {
        var li = el('li');
        li.appendChild(el('span', 'tf-n', items[id].name));
        var step = stepper(id, function (which) {
          if (!count()) view = 'menu';
          render();
          var again = root.querySelector('[data-line="' + id + '"]');
          var buttons = again ? again.querySelectorAll('button') : [];
          if (buttons.length) buttons[which === 'minus' ? 0 : 1].focus();
          else refocus('.tf-back');
        });
        step.setAttribute('data-line', id);
        li.appendChild(step);
        li.appendChild(el('span', 'tf-price', money(cart[id] * items[id].priceCents)));
        lines.appendChild(li);
      });
      root.appendChild(lines);

      if (!form.date) {
        root.appendChild(el('p', 'tf-msg', t.noTimes));
        return;
      }

      var f = el('form', 'tf-form');
      f.noValidate = true;

      if (config.types.length > 1) {
        var set = el('fieldset');
        set.appendChild(el('legend', null, t.how));
        var seg = el('div', 'tf-seg');
        config.types.forEach(function (type) {
          var b = el('button', null, t[type]);
          b.type = 'button';
          b.setAttribute('data-type', type);
          b.setAttribute('aria-pressed', String(form.type === type));
          b.disabled = !daysFor(type).length;
          b.addEventListener('click', function () {
            form.type = type;
            render();
            refocus('[data-type="' + type + '"]');
          });
          seg.appendChild(b);
        });
        set.appendChild(seg);
        f.appendChild(set);
      }

      if (form.type === 'delivery') {
        var info = [];
        if (config.delivery.area) info.push(t.area + config.delivery.area);
        if (config.delivery.minCents > 0) info.push(t.min + config.delivery.min);
        if (info.length) f.appendChild(el('p', 'tf-hint', info.join(' · ')));
      }

      var days = daysFor(form.type);
      var row = el('div', 'tf-row');
      row.appendChild(
        select(
          t.day,
          'date',
          days.map(function (d) {
            return { value: d.date, label: d.today ? t.today : d.label };
          })
        )
      );
      var day = days.filter(function (d) {
        return d.date === form.date;
      })[0];
      row.appendChild(
        select(
          t.time,
          'time',
          day.slots[form.type].map(function (s) {
            return { value: s, label: s };
          })
        )
      );
      f.appendChild(row);

      f.appendChild(field(t.name, 'name', 'text', { autocomplete: 'name', maxlength: '120', required: '' }));
      var contact = el('div', 'tf-row');
      contact.appendChild(field(t.phone, 'phone', 'tel', { autocomplete: 'tel', maxlength: '40', required: '' }));
      contact.appendChild(field(t.email, 'email', 'email', { autocomplete: 'email', maxlength: '200', required: '' }));
      f.appendChild(contact);
      if (form.type === 'delivery') {
        f.appendChild(field(t.address, 'address', 'text', { autocomplete: 'street-address', maxlength: '300', required: '' }));
      }
      f.appendChild(field(t.notes, 'notes', 'textarea', { maxlength: '1000', placeholder: t.notesHint }));

      var sum = el('div', 'tf-sum');
      var line = function (label, value, cls) {
        var d = el('div', cls);
        d.appendChild(el('span', null, label));
        d.appendChild(el('span', null, value));
        sum.appendChild(d);
      };
      if (fee() > 0) {
        line(t.dishes, money(subtotal()));
        line(t.deliveryFee, money(fee()));
      }
      line(t.total, money(subtotal() + fee()), 'tf-tot');
      f.appendChild(sum);
      f.appendChild(el('p', 'tf-hint', t.pay[form.type]));

      var problem = serverError || (belowMin() ? t.err.ORDER_BELOW_MINIMUM + ' ' + t.min + config.delivery.min : '');
      if (problem) {
        var alert = el('p', 'tf-err', problem);
        alert.setAttribute('role', 'alert');
        f.appendChild(alert);
      }

      var send = el('button', 'tf-main tf-center', sending ? t.sending : t.send);
      send.type = 'submit';
      send.disabled = sending || belowMin();
      f.appendChild(send);

      f.addEventListener('submit', function (event) {
        event.preventDefault();
        if (sending || belowMin()) return;
        var first = null;
        ['name', 'phone', 'email', 'address'].forEach(function (name) {
          var input = f.querySelector('#tf-o-f-' + name);
          if (!input) return;
          var old = input.parentNode.querySelector('.tf-err');
          if (old) old.remove();
          var value = input.value.trim();
          var message = !value ? t.required : name === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? t.emailInvalid : '';
          if (!message) return;
          var err = el('p', 'tf-err', message);
          err.id = input.id + '-err';
          input.setAttribute('aria-invalid', 'true');
          input.setAttribute('aria-describedby', err.id);
          input.parentNode.appendChild(err);
          if (!first) first = input;
        });
        if (first) {
          first.focus();
          return;
        }
        submit();
      });
      root.appendChild(f);
    }

    function submit() {
      sending = true;
      serverError = '';
      render();
      fetch(ORIGIN + '/api/public/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurant: config.restaurant.id,
          type: form.type,
          date: form.date,
          time: form.time,
          name: form.name,
          phone: form.phone,
          email: form.email,
          address: form.type === 'delivery' ? form.address : '',
          notes: form.notes,
          lang: config.language,
          items: Object.keys(cart).map(function (id) {
            return { id: id, qty: cart[id] };
          }),
        }),
      })
        .then(function (res) {
          return res.json().then(function (data) {
            return { ok: res.ok, data: data };
          });
        })
        .then(function (result) {
          sending = false;
          if (!result.ok) {
            var code = result.data && result.data.code;
            // A blocked customer gets the restaurant's own "contact us" sentence.
            serverError = (code && t.err[code]) || (code === 'CONTACT_BUSINESS' && result.data.error) || t.err.generic;
            if (code === 'ORDER_TIME_UNAVAILABLE' || code === 'ORDER_ITEM_UNAVAILABLE') return reload();
            render();
            return;
          }
          var order = result.data.order;
          view = 'done';
          renderDone(order);
          mount.dispatchEvent(
            new CustomEvent('tablefront:ordered', {
              bubbles: true,
              detail: {
                id: order.id,
                number: order.number,
                type: order.type,
                date: order.date,
                time: order.time,
                totalCents: order.totalCents,
              },
            })
          );
        })
        .catch(function () {
          sending = false;
          serverError = t.err.generic;
          render();
        });
    }

    function renderDone(order) {
      root.textContent = '';
      var box = el('div', 'tf-done');
      box.setAttribute('role', 'status');
      var title = el('h2', null, t.doneTitle);
      title.tabIndex = -1;
      box.appendChild(title);
      box.appendChild(
        el('p', null, t.done.replace('{n}', '#' + order.number).replace('{time}', order.time).replace('{email}', form.email))
      );
      var again = el('button', 'tf-add', t.again);
      again.type = 'button';
      again.addEventListener('click', function () {
        cart = {};
        form.notes = '';
        view = 'menu';
        reload();
      });
      box.appendChild(again);
      root.appendChild(box);
      mount.scrollIntoView({ behavior: 'smooth', block: 'start' });
      title.focus();
    }

    function render() {
      if (view === 'checkout' && count()) renderCheckout();
      else {
        view = 'menu';
        renderMenu();
      }
    }

    function message(text) {
      root.textContent = '';
      var msg = el('p', 'tf-msg', text);
      msg.setAttribute('role', 'alert');
      root.appendChild(msg);
    }

    /** Fresh menu and times; dishes that left the menu leave the basket. */
    function reload() {
      return Promise.all([getJson(ORIGIN + '/api/public/menu' + query), getJson(ORIGIN + '/api/public/orders' + query)])
        .then(function (results) {
          menu = results[0];
          config = results[1];
          t = T[config.language] || T.en;
          var format = new Intl.NumberFormat(config.locale || undefined, { style: 'currency', currency: config.currency });
          money = function (cents) {
            return format.format(cents / 100);
          };
          items = {};
          (menu.sections || []).forEach(function (section) {
            section.items.forEach(function (item) {
              if (item.priceCents !== null && item.priceCents !== undefined) items[item.id] = item;
            });
          });
          Object.keys(cart).forEach(function (id) {
            if (!items[id]) delete cart[id];
          });
          if (!config.enabled) return message(t.closed);
          if (!config.days.length) return message(t.noTimes);
          render();
        })
        .catch(function () {
          message(t.loadError);
        });
    }

    reload();
  }

  function initAll() {
    document.querySelectorAll('[data-tablefront-orders]').forEach(initOrders);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAll);
  } else {
    initAll();
  }
})();

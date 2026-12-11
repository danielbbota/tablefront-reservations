/**
 * TableFront menu widget.
 *
 * Embed:
 *   <div data-tablefront-menu data-restaurant="RESTAURANT_ID"></div>
 *   <script src="https://app.tablesfront.com/widget-menu.js" async></script>
 *
 * Shows the menu the owner keeps in the TableFront dashboard: sections,
 * dishes, prices and a photo per dish. A change in the dashboard is on the
 * website within about a minute.
 *
 * Language: data-lang="pt" on the mount div > the visitor's browser language
 * > the restaurant's own language. Dishes without a translation show in the
 * restaurant's language.
 *
 * Theme by setting CSS custom properties on any ancestor of the mount div:
 *   --tf-accent   prices and labels (default #8c4225)
 *   --tf-font     font-family (default: inherit from the page)
 *   --tf-heading  font-family of section titles (default: --tf-font)
 *   --tf-radius   corner radius of the photos (default 10px)
 *   --tf-ink      text colour (default: inherit from the page)
 *
 * A site built with a framework can skip this file and read the same data
 * from GET /api/public/menu?restaurant=ID&lang=pt.
 */
(function () {
  'use strict';

  var script = document.currentScript;
  var ORIGIN = script ? new URL(script.src).origin : '';
  var LANGS = ['en', 'pt', 'de', 'fr'];
  var ERROR = {
    en: 'The menu could not be loaded. Please try again.',
    pt: 'Não foi possível carregar o menu. Tente novamente.',
    de: 'Die Speisekarte konnte nicht geladen werden. Bitte erneut versuchen.',
    fr: 'Impossible de charger la carte. Veuillez réessayer.',
  };

  var CSS = [
    ':host{display:block;font-family:var(--tf-font,inherit);color:var(--tf-ink,inherit);',
    '-webkit-font-smoothing:antialiased;}',
    '*{box-sizing:border-box;margin:0;padding:0;}',
    '.tf-nav{display:flex;gap:.5rem;overflow-x:auto;padding:.25rem 0 1rem;scrollbar-width:none;',
    '-webkit-overflow-scrolling:touch;}',
    '.tf-nav::-webkit-scrollbar{display:none;}',
    '.tf-nav a{flex:none;min-height:2.75rem;display:inline-flex;align-items:center;padding:0 1rem;',
    'font-size:.875rem;font-weight:600;text-decoration:none;color:inherit;white-space:nowrap;',
    'border:1px solid color-mix(in srgb,currentColor 20%,transparent);border-radius:999px;',
    'transition:border-color .15s,color .15s;}',
    '.tf-nav a:hover{border-color:var(--tf-accent,#8c4225);color:var(--tf-accent,#8c4225);}',
    '.tf-nav a:focus-visible,.tf-more summary:focus-visible{outline:2px solid var(--tf-accent,#8c4225);outline-offset:2px;}',
    '.tf-section{padding:1rem 0 1.5rem;scroll-margin-top:5rem;}',
    '.tf-section h2{font-family:var(--tf-heading,var(--tf-font,inherit));font-size:1.5rem;',
    'line-height:1.2;font-weight:600;}',
    '.tf-section>p{margin-top:.35rem;font-size:.95rem;opacity:.7;line-height:1.5;}',
    '.tf-list{list-style:none;margin-top:1rem;display:grid;gap:1.25rem 2.5rem;',
    'grid-template-columns:repeat(auto-fill,minmax(min(100%,22rem),1fr));}',
    '.tf-item{display:flex;gap:.9rem;align-items:flex-start;}',
    '.tf-photo{flex:none;width:5.5rem;height:5.5rem;object-fit:cover;display:block;',
    'border-radius:var(--tf-radius,10px);background:color-mix(in srgb,currentColor 8%,transparent);}',
    '.tf-body{flex:1;min-width:0;}',
    '.tf-head{display:flex;align-items:baseline;gap:.75rem;justify-content:space-between;}',
    '.tf-head h3{font-size:1.05rem;line-height:1.3;font-weight:600;overflow-wrap:anywhere;}',
    '.tf-price{flex:none;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;',
    'color:var(--tf-accent,#8c4225);}',
    '.tf-desc{margin-top:.25rem;font-size:.925rem;line-height:1.5;opacity:.75;overflow-wrap:anywhere;}',
    '.tf-tags{display:flex;flex-wrap:wrap;gap:.35rem;margin-top:.45rem;}',
    '.tf-tag{font-size:.72rem;font-weight:600;letter-spacing:.02em;padding:.15rem .5rem;border-radius:999px;',
    'color:var(--tf-accent,#8c4225);border:1px solid color-mix(in srgb,var(--tf-accent,#8c4225) 40%,transparent);}',
    '.tf-more{margin-top:.4rem;font-size:.8rem;}',
    '.tf-more summary{cursor:pointer;opacity:.65;min-height:1.75rem;display:inline-flex;align-items:center;}',
    '.tf-more p{margin-top:.15rem;opacity:.75;line-height:1.5;}',
    '.tf-msg{font-size:.95rem;opacity:.7;padding:1rem 0;}',
    '@keyframes tf-shimmer{from{background-position:200% 0;}to{background-position:-200% 0;}}',
    '.tf-skel{height:5.5rem;margin-bottom:1rem;border-radius:var(--tf-radius,10px);',
    'background:linear-gradient(100deg,rgba(128,128,128,.12) 40%,rgba(128,128,128,.05) 50%,rgba(128,128,128,.12) 60%);',
    'background-size:200% 100%;animation:tf-shimmer 1.4s linear infinite;}',
    '@media (min-width:40rem){.tf-photo{width:6.5rem;height:6.5rem;}}',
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

  function render(root, data) {
    root.textContent = '';
    var sections = data.sections || [];
    if (!sections.length) return;

    if (sections.length > 1) {
      var nav = el('nav', 'tf-nav');
      nav.setAttribute('aria-label', data.restaurant.name);
      sections.forEach(function (section) {
        var link = el('a', null, section.name);
        link.href = '#tf-menu-' + section.id;
        link.addEventListener('click', function (event) {
          event.preventDefault();
          var target = root.querySelector('#tf-menu-' + section.id);
          if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        nav.appendChild(link);
      });
      root.appendChild(nav);
    }

    sections.forEach(function (section) {
      var block = el('section', 'tf-section');
      block.id = 'tf-menu-' + section.id;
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
          img.width = 208;
          img.height = 208;
          row.appendChild(img);
        }
        var body = el('div', 'tf-body');
        var head = el('div', 'tf-head');
        head.appendChild(el('h3', null, item.name));
        if (item.price) head.appendChild(el('span', 'tf-price', item.price));
        body.appendChild(head);
        if (item.description) body.appendChild(el('p', 'tf-desc', item.description));

        if (item.tags && item.tags.length) {
          var tags = el('div', 'tf-tags');
          item.tags.forEach(function (tag) {
            tags.appendChild(el('span', 'tf-tag', data.labels.tags[tag] || tag));
          });
          body.appendChild(tags);
        }
        if (item.allergens && item.allergens.length) {
          var more = el('details', 'tf-more');
          more.appendChild(el('summary', null, data.labels.allergensTitle));
          more.appendChild(
            el(
              'p',
              null,
              item.allergens
                .map(function (a) {
                  return data.labels.allergens[a] || a;
                })
                .join(', ')
            )
          );
          body.appendChild(more);
        }
        row.appendChild(body);
        list.appendChild(row);
      });
      block.appendChild(list);
      root.appendChild(block);
    });
  }

  function initMenu(mount) {
    if (mount.__tfMenu) return;
    mount.__tfMenu = true;
    var restaurant = mount.getAttribute('data-restaurant');
    if (!restaurant) return;

    var shadow = mount.attachShadow({ mode: 'open' });
    var style = document.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);
    var root = el('div');
    shadow.appendChild(root);
    for (var i = 0; i < 3; i++) root.appendChild(el('div', 'tf-skel'));

    var lang = pickLang(mount);
    var url =
      ORIGIN + '/api/public/menu?restaurant=' + encodeURIComponent(restaurant) + (lang ? '&lang=' + lang : '');
    fetch(url)
      .then(function (res) {
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      })
      .then(function (data) {
        render(root, data);
      })
      .catch(function () {
        root.textContent = '';
        var msg = el('p', 'tf-msg', ERROR[lang] || ERROR.en);
        msg.setAttribute('role', 'alert');
        root.appendChild(msg);
      });
  }

  function initAll() {
    document.querySelectorAll('[data-tablefront-menu]').forEach(initMenu);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAll);
  } else {
    initAll();
  }
})();

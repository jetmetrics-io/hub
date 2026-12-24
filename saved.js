/* Избранное Хаба. Список живёт в аккаунте, в памяти вкладки — только до выхода.
   Библиотека использует jmSaved.pin, Хаб и страницы Атласа подключаются здесь. */
(function () {
  'use strict';
  const auth = window.jmAuth;
  if (!auth || !auth.signedIn() || window.jmSaved) return;

  const origin = 'https://jetmetrics-static.storage.yandexcloud.net';
  const path = location.pathname.replace(/\/$/, '');
  const owner = auth.email();
  const unverified = auth.unverified();
  const home = path === '/hub';
  const atlasPage = path.startsWith('/hub-atlas');
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = origin + '/hub/saved.css';
  const stylesReady = new Promise(resolve => { css.onload = css.onerror = resolve; });
  document.head.append(css);

  const items = new Map();
  const pending = new Set();
  const signal = 'jm-saved-changed';
  const bookmark = '<svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3h11A1.5 1.5 0 0 1 19 4.5V21l-7-4.6L5 21Z" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round"/></svg>';
  let keys = [], ready = false, disposed = false, paid = false, request = 0, reading = false, refreshAfterWrite = false;
  let section, list, status, frame, notice, timer, atlasData, sheetData, metricData, articles, picker;
  const previewSize = 3;
  let expanded = false, more;
  const dashboard = {key: 'dashboard:funnel', kind: 'Дашборд', title: 'Дашборд воронки', href: '/hub-dashboards-funnel'};
  const kinds = {ab: 'Идея A/B-теста', seg: 'Сегмент', lie: 'Ошибка аналитики', psy: 'Психологический триггер'};
  items.set(dashboard.key, dashboard);

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }
  function link(url, label, cls) {
    const a = el('a', cls, label);
    a.href = url;
    return a;
  }
  function button(label, fn) {
    const btn = el('button', 'jm-save-action', label);
    btn.type = 'button';
    btn.addEventListener('click', fn);
    return btn;
  }
  function closeNotice() {
    clearTimeout(timer);
    if (notice) notice.remove();
    notice = null;
  }
  function notify(message, label, action) {
    closeNotice();
    notice = el('div', 'jm-save-notice');
    notice.setAttribute('role', 'status');
    notice.append(el('span', '', message));
    if (action) notice.append(button(label, () => { closeNotice(); action(); }));
    const close = button('×', closeNotice);
    close.setAttribute('aria-label', 'Закрыть уведомление');
    notice.append(close);
    (picker?.open ? picker : document.body).append(notice);
    if (!action) timer = setTimeout(closeNotice, 4000);
  }
  function dispose() {
    disposed = true;
    ++request;
    keys = [];
    ready = false;
    delete window.jmSaved;
    closeNotice();
    publishToFrame();
    section?.remove();
    picker?.remove();
    document.querySelectorAll('.jm-save-bar').forEach(bar => bar.remove());
    document.querySelectorAll('.jm-save-pin').forEach(b => b.remove());
    document.querySelector('.jm-hub-account')?.remove();
  }
  function active() {
    if (disposed) return false;
    if (auth.pass() && auth.email() === owner && auth.unverified() === unverified) return true;
    dispose();
    return false;
  }

  function paintPin(b) {
    const key = b.dataset.savedKey;
    const set = keys.includes(key);
    b.disabled = !ready || pending.has(key);
    b.setAttribute('aria-pressed', String(set));
    b.setAttribute('aria-busy', String(pending.has(key)));
    const label = set ? 'Убрать из избранного' : 'Добавить в избранное';
    b.title = label;
    b.setAttribute('aria-label', label + ' — ' + b.dataset.savedTitle);
    if (b.lastElementChild?.tagName === 'SPAN') b.lastElementChild.textContent = set ? 'В избранном' : 'В избранное';
  }
  function pin(key, title, caption) {
    const b = el('button', 'jm-save-pin');
    b.type = 'button';
    b.dataset.savedKey = key;
    b.dataset.savedTitle = title;
    b.innerHTML = bookmark;
    if (caption) b.append(el('span'));
    paintPin(b);
    b.addEventListener('click', e => {
      e.stopPropagation();
      change(key, !keys.includes(key), !!b.closest('.jm-save-list'));
    });
    return b;
  }

  // Даже при повторной отправке операция задаёт конечное состояние одной закладки.
  async function change(key, add, fromHome) {
    if (!active() || !ready || pending.has(key)) return;
    if (add && !items.has(key) && !/^(?:cs:cs-\d+|entry:(?:ab|seg|lie|psy):[a-f0-9]{8})$/.test(key)) return;
    const position = keys.indexOf(key);
    pending.add(key);
    if (reading) refreshAfterWrite = true;
    reading = false;
    ++request;
    paintPins();
    try {
      const result = await auth.call('saved', {pass: auth.pass(), op: add ? 'add' : 'remove', key});
      if (!active()) return;
      if (result.status === 401) return expired();
      if (result.status !== 200 || !result.ok) {
        if (result.status === 403 || result.status === 404) {
          notify('Этот материал сейчас недоступен.');
          return;
        }
        throw new Error('write');
      }
      keys = keys.filter(k => k !== key);
      if (add) keys.unshift(key);
      if (home) renderHome();
      try { localStorage.setItem(signal, String(Date.now())); } catch (_) {}
      if (fromHome && !add) {
        const next = list.children[Math.min(position, list.children.length - 1)]?.querySelector('button') || list.querySelector('a');
        next?.focus({preventScroll: true});
        notify('Убрали из избранного', 'Вернуть', () => change(key, true, true));
        if (next) {
          const current = notice;
          next.addEventListener('keydown', function enterUndo(event) {
            if (event.key === 'Tab' && !event.shiftKey && notice === current) {
              event.preventDefault();
              current.querySelector('button').focus();
            }
          }, {once: true});
        }
      } else {
        notify(add ? 'Добавили в избранное' : 'Убрали из избранного');
      }
    } catch (_) {
      if (active()) notify('Не удалось обновить избранное.', 'Повторить', () => change(key, add, fromHome));
    } finally {
      pending.delete(key);
      if (active()) {
        paintPins();
        publishToFrame();
        if (!pending.size && refreshAfterWrite) refresh();
      }
    }
  }

  function paintPins() {
    document.querySelectorAll('.jm-save-pin[data-saved-key]').forEach(paintPin);
  }
  function expired() { auth.signInAgain(); }
  async function load(url) {
    const r = await fetch(origin + url);
    if (!r.ok) throw new Error('catalog');
    return r.json();
  }
  async function loadArticles() {
    if (!articles) {
      const data = await window.jmHubArticles || await load('/hub/articles.json');
      articles = data.items.map(a => {
        const key = 'article:' + a.slug;
        const item = {key, kind: 'Статья', title: a.title, external: true,
          href: new URL(encodeURIComponent(a.slug), data.base).href};
        items.set(key, item);
        return item;
      });
    }
    return articles;
  }
  async function catalog(savedKeys, entries) {
    const jobs = [];
    if (home) {
      for (const [key, title] of Object.entries(entries || {})) {
        const [, group, id] = key.split(':');
        if (savedKeys.includes(key) && kinds[group]) items.set(key, {key, title, kind: kinds[group],
          href: '/hub-compilations-' + group + '?item=' + id});
      }
      if (savedKeys.some(k => k.startsWith('article:'))) jobs.push(loadArticles());
    }
    if (!metricData && (atlasPage || (home && savedKeys.some(k => k.startsWith('metric:'))))) {
      jobs.push(load('/atlas/data/reference.json').then(data => {
        for (const m of data.metrics) {
          const key = 'metric:' + m.mid;
          items.set(key, {key, title: m.name, kind: 'Метрика', allowed: true,
            href: '/hub-atlas?view=metrics&metric=' + m.mid});
        }
        metricData = true;
      }));
    }
    if (home && savedKeys.some(k => k.startsWith('cs:')) && !sheetData) {
      jobs.push((async () => {
        const data = await window.jmHubSheets || await load('/hub-cheatsheets/data.json');
        for (const i of data.items) {
          const key = 'cs:' + i.id;
          const [, number, title] = /^(№\d+) — (.+)$/.exec(i.title) || ['', '', i.title];
          items.set(key, {key, title, kind: ('Читшит ' + number).trim(),
            href: '/hub-cheatsheets?cs=' + encodeURIComponent(i.id), src: origin + '/hub-cheatsheets/' + i.thumb});
        }
        sheetData = true;
      })());
    }
    if (!atlasData && (atlasPage || (home && savedKeys.some(k => /^(map|tree):/.test(k))))) {
      jobs.push((async () => {
        const data = await load('/atlas/data/atlas_free.json');
        const free = new Set(data.meta.freeSections);
        const covers = {'map:finansy': 'finance', 'map:lidogeneraciya': 'lead',
          'map:podderzhka': 'support', 'tree:chistaya-pribyl': 'profit'};
        for (const type of ['map', 'tree']) {
          for (const item of data[type === 'map' ? 'sections' : 'trees']) {
            if (!item.slug || !item.name) continue;
            const key = type + ':' + item.slug;
            items.set(key, {key, title: item.name, kind: type === 'map' ? 'Карта метрик' : 'Дерево драйверов',
              href: type === 'map' ? '/hub-atlas-' + item.slug : '/hub-atlas-trees?tree=' + item.slug,
              allowed: paid || free.has(item.name), nested: !!item.parent,
              src: covers[key] ? origin + '/hub/covers/' + covers[key] + '.png' : ''});
          }
        }
        atlasData = true;
      })());
    }
    await Promise.all(jobs);
  }

  function buildHome() {
    const grid = document.getElementById('jm-hub-grid');
    if (!grid) return;
    section = el('section', 'jm-save-section');
    const heading = el('h2', '', 'Избранное');
    heading.id = 'jm-saved-title';
    section.setAttribute('aria-labelledby', heading.id);
    status = el('div', 'jm-save-status', 'Загружаем избранное…');
    status.setAttribute('role', 'status');
    list = el('div', 'jm-save-list');
    list.id = 'jm-save-list';
    more = button('', event => {
      expanded = !expanded;
      renderHome();
      if (!expanded) {
        heading.scrollIntoView({block: 'nearest'});
      } else {
        const firstNew = list.children[previewSize];
        firstNew?.scrollIntoView({block:'nearest'});
        if (!event.detail) firstNew?.querySelector('a,button')?.focus({preventScroll:true});
      }
    });
    more.classList.add('jm-save-more');
    more.setAttribute('aria-controls', list.id);
    more.hidden = true;
    section.append(heading, status, list, more, el('h2', 'jm-save-sections', 'Разделы'));
    grid.before(section);
  }
  function renderHome() {
    if (!list) return;
    status.replaceChildren();
    list.replaceChildren();
    if (keys.length <= previewSize) expanded = false;
    more.hidden = keys.length <= previewSize;
    more.setAttribute('aria-expanded', String(expanded));
    more.textContent = expanded ? 'Свернуть' : 'Показать все (' + keys.length + ')';
    if (!keys.length) {
      const empty = el('div', 'jm-save-empty');
      empty.innerHTML = bookmark;
      empty.append(el('p', '', 'Нажмите на значок закладки рядом с нужным материалом. Он появится здесь.'),
        link('/hub-cheatsheets', 'Выбрать читшит'), link('/hub-atlas', 'Выбрать карту или дерево'));
      list.append(empty);
      return;
    }
    for (const key of expanded ? keys : keys.slice(0, previewSize)) {
      const item = items.get(key);
      const card = el('article', 'jm-save-card');
      const a = item ? link(item.href) : el('div');
      if (item?.external) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
      const cover = el('span', 'jm-save-cover');
      cover.dataset.type = key.split(':')[0];
      const title = item?.title || 'Материал снят с публикации';
      if (item?.src) {
        const img = new Image();
        img.alt = '';
        img.loading = 'lazy';
        img.onerror = () => { cover.innerHTML = bookmark; };
        img.src = item.src;
        cover.append(img);
      } else {
        const paths = {metric: 'M4 20V4m0 16h17M8 15l4-5 4 2 5-7',
          article: 'M5 3h14v18H5z M9 8h6M9 12h6M9 16h4',
          dashboard: 'M3 3h8v8H3z M15 3h6v8h-6z M3 15h18v6H3z',
          entry: {ab: 'M9 3h6M10 3v6L4 19q-1 2 2 2h12q3 0 2-2L14 9V3M8 14h8',
            seg: 'M10 3a9 9 0 1 0 11 11H10ZM14 3v7h7a9 9 0 0 0-7-7Z',
            lie: 'M12 3 2 21h20ZM12 10v4m0 3v.2',
            psy: 'M20 11c0-5-3-8-8-8s-8 3-8 8l-2 4h3v4h5v2m8 0v-5l2-5ZM12 7l-2 4h4l-2 4'
          }[key.split(':')[1]]};
        const diagram = 'M9 3h6v5H9z M2 16h7v5H2z M15 16h7v5h-7z M12 8v4M5 16v-4h14v4';
        cover.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="' +
          (paths[cover.dataset.type] || diagram) + '"/></svg>';
      }
      const text = el('span', 'jm-save-text');
      text.append(el('span', 'jm-save-kind', item?.kind || 'Недоступно'), el('span', '', title));
      a.append(cover, text);
      card.append(a, pin(key, title));
      list.append(card);
    }
  }

  // Встроенные кнопки Атласа передают только ключ материала.
  function frameKey(item) {
    return item.key.startsWith('map:') ? 'map:' + item.title : item.key;
  }
  function publishToFrame() {
    if (!frame?.contentWindow) return;
    const values = Array.from(items.values()).filter(i => i.allowed && keys.includes(i.key)).map(frameKey);
    frame.contentWindow.postMessage({type: 'jm-ws-saved', enabled: ready, keys: values}, origin);
  }
  function articleChooser(rows, mark, labels) {
    const dlg = document.createElement('dialog');
    dlg.className = 'jm-articles-chooser';
    dlg.setAttribute('aria-labelledby', 'jm-posts-title');
    dlg.innerHTML = '<header><h2 id="jm-posts-title"></h2><button type="button">×</button></header>' +
      '<input type="search" autocomplete="off"><div class="jm-posts-list"></div><p hidden role="status"></p>';
    const [title, closeLabel, hint, none] = labels;
    dlg.querySelector('h2').textContent = title;
    const close = dlg.querySelector('button');
    close.setAttribute('aria-label', closeLabel);
    close.onclick = () => dlg.close();
    dlg.addEventListener('click', event => { if (event.target === dlg) {
      const r = dlg.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dlg.close();
    }});
    const input = dlg.querySelector('input'), list = dlg.querySelector('.jm-posts-list');
    input.placeholder = hint;
    input.setAttribute('aria-label', hint);
    dlg.querySelector('p').textContent = none;
    for (const article of rows) {
      const row = document.createElement('div'), a = document.createElement('a');
      a.textContent = article.title;
      a.href = article.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      row.append(a, mark(article));
      list.append(row);
    }
    input.oninput = () => {
      const query = input.value.toLocaleLowerCase().trim();
      let count = 0;
      for (const row of list.children) {
        row.hidden = !row.firstChild.textContent.toLocaleLowerCase().includes(query);
        if (!row.hidden) count++;
      }
      dlg.querySelector('p').hidden = !!count;
      list.scrollTop = 0;
    };
    document.body.append(dlg);
    return dlg;
  }
  function showArticles(e) {
    if (!ready || !active() || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey ||
        !e.target.closest('[data-hub-section="articles"]')) return;
    e.preventDefault();
    loadArticles().then(rows => {
      if (!active()) return;
      if (!picker) picker = articleChooser(rows, a => pin(a.key, a.title),
        ['Статьи', 'Закрыть', 'Поиск по названию', 'Ничего не нашли. Попробуйте другое название.']);
      picker.showModal();
    }).catch(() => notify('Не удалось загрузить список статей.', 'Повторить', () => showArticles(e)));
  }
  function frameMessage(e) {
    if (!frame || e.origin !== origin || e.source !== frame.contentWindow || !e.data || !active()) return;
    if (e.data.type === 'jm-ws-hello') return publishToFrame();
    if (e.data.type !== 'jm-ws-save' || !ready) return;
    const item = Array.from(items.values()).find(i => i.allowed && frameKey(i) === e.data.item?.key);
    if (item) change(item.key, !keys.includes(item.key), false);
    else publishToFrame();
  }

  function retry() {
    const msg = 'Не удалось загрузить избранное.';
    if (!status || ready) return notify(msg, 'Повторить', refresh);
    status.replaceChildren(msg + ' ', button('Повторить', refresh));
  }
  async function refresh() {
    if (!active()) return;
    if (pending.size) { refreshAfterWrite = true; return; }
    refreshAfterWrite = false;
    const n = ++request;
    reading = true;
    try {
      const user = await auth.me();
      if (!active() || n !== request) return;
      if (!user || user.email !== owner) throw new Error('account');
      if (user.unverified) {
        if (ready) return dispose();
        if (status) status.replaceChildren('Подтвердите почту для доступа к избранному. ',
          button('Войти по ссылке из письма', auth.signInAgain));
        return;
      }
      const newPaid = user.paid?.includes('atlas') || false;
      if (paid !== newPaid && atlasPage) atlasData = false;
      paid = newPaid;
      const d = await auth.call('saved', {pass: auth.pass(), op: 'list'});
      if (!active() || n !== request) return;
      if (d.status === 401) return expired();
      if (d.status !== 200 || !Array.isArray(d.keys)) throw new Error('list');
      await Promise.all([stylesReady, catalog(d.keys, d.entries)]);
      if (!active() || n !== request) return;
      const changed = !ready || keys.join(',') !== d.keys.join(',');
      keys = d.keys;
      if (!ready) {
        ready = true;
        window.jmSaved = {pin};
        window.dispatchEvent(new Event('jm:saved-ready'));
      }
      if (path === dashboard.href && !document.querySelector('.jm-save-bar')) {
        const bar = el('div', 'jm-save-bar');
        bar.append(el('span', '', dashboard.title), pin(dashboard.key, dashboard.title, true));
        const nav = document.getElementById('jm-hub-path');
        if (nav) nav.append(bar);
        else document.getElementById('jm-app')?.before(bar);
      }
      if (home && changed) renderHome();
      paintPins();
      publishToFrame();
    } catch (_) {
      if (active() && n === request) retry();
    } finally {
      if (n === request) reading = false;
    }
  }

  function init() {
    if (!active()) return;
    if (home) { buildHome(); document.addEventListener('click', showArticles); }
    if (atlasPage) {
      frame = document.querySelector('#jm-atlas, #jm-atlas-map');
      frame?.addEventListener('load', publishToFrame);
      window.addEventListener('message', frameMessage);
    }
    refresh();
  }
  window.addEventListener('jm:sign-out', dispose);
  window.addEventListener('storage', e => {
    if ((e.key === 'jm-pass' || e.key === null) && !active()) {
      if (auth.pass()) location.reload();
      else location.replace('/sign-in?to=' + encodeURIComponent(location.pathname + location.search));
    } else if (e.key === signal || e.key === 'jm-pass') refresh();
  });
  function resume() {
    if (active()) refresh();
    else if (auth.pass()) location.reload();
    else location.replace('/sign-in?to=' + encodeURIComponent(location.pathname + location.search));
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && document.readyState !== 'loading') resume(); });
  window.addEventListener('pageshow', event => { if (event.persisted) resume(); });
  window.addEventListener('online', refresh);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once: true});
  else init();
})();

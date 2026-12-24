/* Путь в Хабе. Монтируется в оболочке Тильды, за пределами iframe и динамических списков. */
(function () {
  'use strict';
  const path = location.pathname.replace(/\/$/, '');

  function init() {
    if (document.getElementById('jm-hub-path')) return;
    const nav = document.createElement('nav');
    nav.id = 'jm-hub-path';
    nav.className = 'jm-web jm-hub-path';
    nav.setAttribute('aria-label', 'Путь к текущей странице');
    const list = document.createElement('ol');
    list.className = 'jm-breadcrumb';
    nav.append(list);

    function draw(title, parent) {
      if (list.lastElementChild?.textContent === title) return;
      list.replaceChildren();
      function step(label, href) {
        const li = document.createElement('li');
        if (href) {
          const a = document.createElement('a');
          a.href = href;
          a.textContent = label;
          li.append(a);
        } else {
          li.setAttribute('aria-current', 'page');
          li.textContent = label;
        }
        list.append(li);
      }
      step('Хаб знаний', '/hub');
      if (parent) step(parent[0], parent[1]);
      step(title);
    }
    function mount(root, title, parent) {
      if (!root) return;
      draw(title, parent);
      root.before(nav);
      window.JMWeb?.init(nav);
    }
    if (path === '/hub-cheatsheets') {
      mount(document.querySelector('.jm-cheatsheets'), 'Библиотека читшитов');
    } else if (path === '/hub-compilations') {
      mount(document.querySelector('.jm-cmp'), 'Подборки');
    } else if (path.startsWith('/hub-compilations-')) {
      const root = document.getElementById('jmRoot');
      if (!root) return;
      // Название содержит актуальное число записей и появляется после распаковки подборки.
      const observer = new MutationObserver(attach);
      function attach() {
        const title = root.querySelector('h1')?.textContent.trim();
        if (!title) return;
        observer.disconnect();
        mount(root, title, ['Подборки', '/hub-compilations']);
      }
      observer.observe(root, {childList:true, subtree:true});
      attach();
    } else if (path === '/hub-dashboards-funnel') {
      const bar = document.querySelector('.jm-save-bar');
      mount(bar || document.getElementById('jm-app'), 'Дашборд воронки');
      if (bar) nav.append(bar);
    } else if (path === '/hub-learning') {
      mount(document.querySelector('.jm-stub'), 'Обучение');
    } else if (path === '/hub-atlas' || path.startsWith('/hub-atlas-')) {
      const frame = document.querySelector('#jm-atlas, #jm-atlas-map');
      if (!frame) return;
      nav.classList.add('jm-hub-path--atlas');
      const parent = ['Атлас метрик', '/hub-atlas'];
      const src = new URL(frame.src);
      const glossary = 'Справочник метрик';
      const ref = src.searchParams.get('view') === 'metrics';
      mount(frame, ref ? glossary : parent[0], ref ? parent : null);
      const request = () => frame.contentWindow?.postMessage({type:'jm-hub-section-request'}, src.origin);
      window.addEventListener('message', e => {
        if (e.source !== frame.contentWindow || e.origin !== src.origin) return;
        if (e.data?.type === 'jm-atlas-section-ready') return request();
        if (e.data?.type !== 'jm-atlas-section') return;
        // На карте и в дереве путь встроен в их панель вместе с закладкой.
        if (e.data.section === 'material') { nav.hidden = true; return; }
        if (e.data.section === 'metrics') draw(glossary, parent);
        else if (e.data.section === 'catalog') draw(parent[0]);
        else return;
        nav.hidden = false;
      });
      frame.addEventListener('load', request);
      request();
      // Пересчитать высоту карты и положение открытой панели после появления пути.
      const resize = () => window.dispatchEvent(new Event('resize'));
      if (window.ResizeObserver) new ResizeObserver(resize).observe(nav);
      else resize();
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
  else init();
})();

(function () {
  const guestGrid = document.getElementById('jm-kb-grid');
  const grid = guestGrid || document.getElementById('jm-hub-grid');
  if (!grid) return;
  const prefix = guestGrid ? 'jm-kb' : 'jm-hub';

  // Пришли со старой открытой страницы дашборда (/dashboards-funnel → «Зарегистрироваться» / «Войти»): после входа
  // Тильда открывает Хаб, а человек шёл за дашбордом — один раз уводим туда (отметку ставит dashboards/funnel/loader.js)
  try {
    var go = !guestGrid && JSON.parse(localStorage.getItem("jm.goto") || "null");
    if (go) {
      localStorage.removeItem("jm.goto");
      if (/^\/hub-[a-z-]+$/.test(go.path) && Date.now() - go.at < 86400000) { location.replace(go.path); return; }
    }
  } catch (e) { /* storage unavailable */ }

  // Кто вошёл и «Выйти» — вход по почте (sign-in, с переключения с кабинета Тильды): почта из пропуска
  // сервера входа, jmAuth грузит HEAD сайта. Без jmAuth (кабинет Тильды) строки нет.
  (function account() {
    if (guestGrid) return;
    var auth = window.jmAuth;
    var header = document.querySelector(".jm-hub-header");
    if (!auth || !auth.signedIn() || !header) return;
    var line = document.createElement("p");
    line.className = "jm-hub-account";
    line.appendChild(document.createTextNode("Вы вошли как "));
    var who = document.createElement("b");
    who.textContent = auth.email();
    line.appendChild(who);
    line.appendChild(document.createTextNode(" · "));
    var out = document.createElement("a");
    out.href = "/";
    out.textContent = "Выйти";
    out.addEventListener("click", function (e) { e.preventDefault(); auth.signOut(); });
    line.appendChild(out);
    header.appendChild(line);
  })();

  var script = document.currentScript;
  var ASSET_BASE = script && script.src ? script.src.replace(/app\.js.*$/, "") : "";


  // Каждый счётчик обновляется из своего каталога. Не задерживаем карточки,
  // если отдельный источник медленный или временно недоступен.
  function read(url) {
    return fetch(url).then(r => r.ok ? r.json() : null).catch(() => null);
  }
  const storage = 'https://jetmetrics-static.storage.yandexcloud.net/';
  const sheets = read(storage + 'hub-cheatsheets/data.json');
  const articles = read(ASSET_BASE + 'articles.json');
  if (!guestGrid) {
    window.jmHubSheets = sheets;
    window.jmHubArticles = articles;
  }
  const atlas = read(storage + 'atlas/data/stats.json');
  const pages = read(ASSET_BASE + 'section-counts.json');
  const counters = {
    cheatsheets: sheets.then(d => [[d?.items?.length, 'читшит', 'читшита', 'читшитов']]),
    atlas: atlas.then(d => [[d?.maps, 'карта', 'карты', 'карт'], [d?.trees, 'дерево', 'дерева', 'деревьев']]),
    metrics: atlas.then(d => [[d?.metrics, 'метрика', 'метрики', 'метрик']]),
    compilations: pages.then(d => [[d?.compilations, 'подборка', 'подборки', 'подборок']]),
    dashboards: pages.then(d => [[d?.dashboards, 'дашборд', 'дашборда', 'дашбордов']]),
    articles: articles.then(d => [[d?.items?.length, 'статья', 'статьи', 'статей']])
  };

  function pluralize(n, one, few, many) {
    var mod10 = n % 10;
    var mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
    return many;
  }

  function render(materials) {
    grid.innerHTML = "";
    materials.forEach(function (item) {
      var isSoon = !!item.comingSoon;
      var card = document.createElement(isSoon ? "div" : "a");
      card.dataset.hubSection = item.id;
      card.className = prefix + '-card';
      if (isSoon) card.classList.add(prefix + '-card--soon');
      if (!isSoon) {
        // Без отдельного лендинга открываем сам раздел. Вход сохранит адрес.
        card.href = guestGrid && item.landing ? item.landing : item.link;
        // Explicit _self so a stray <base target="_blank"> on the host Tilda
        // page can't force these into a new tab. Links off the site (Статьи →
        // Teletype, 21.10.2026) open in a new tab so the hub stays open.
        if (card.hostname && card.hostname !== location.hostname) { card.target = "_blank"; card.rel = "noopener"; }
        else card.target = "_self";
      }

      var icon = document.createElement("div");
      icon.className = prefix + '-card-icon';
      icon.textContent = item.icon || "📁";
      card.appendChild(icon);

      var title = document.createElement("div");
      title.className = prefix + '-card-title';
      title.textContent = item.title;
      card.appendChild(title);

      var desc = document.createElement("div");
      desc.className = prefix + '-card-desc';
      desc.textContent = item.description || "";
      card.appendChild(desc);

      if (!isSoon && counters[item.id]) {
        const counts = document.createElement('span');
        counts.className = prefix + '-counts';
        card.append(counts);
        counters[item.id].then(rows => {
          for (const [n, one, few, many] of rows) {
            if (!Number.isSafeInteger(n) || n < 1) continue;
            const badge = document.createElement('span');
            badge.classList.add(prefix + '-card-badge', prefix + '-card-badge--live');
            badge.textContent = n + ' ' + pluralize(n, one, few, many);
            counts.append(badge);
          }
        });
      }
      grid.appendChild(card);
    });
  }

  read(ASSET_BASE + 'materials.json').then(data => {
    if (Array.isArray(data?.materials)) render(data.materials);
    else if (guestGrid) grid.textContent = 'Не удалось загрузить разделы. Обновите страницу.';
    else console.error('JM Hub: failed to load materials.json');
  });
})();

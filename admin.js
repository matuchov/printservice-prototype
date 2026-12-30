/*
 * PrintService — демо-админка.
 * Прототип без сервера: данные читаются и сохраняются через PS (store.js) в localStorage.
 * В продакшене этот слой заменяется на API (Laravel + Filament / PostgreSQL) с авторизацией, RBAC и аудитом.
 */
(function () {
  'use strict';

  var PS = window.PS;
  var esc = PS.escapeHtml;

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var SESSION_KEY = 'ps_admin_session';
  var DEMO_LOGIN = 'admin';
  var DEMO_PASS = 'demo';

  var SECTIONS = {
    overview: { title: 'Обзор', subtitle: 'Сводка по сайту, последние заявки и журнал действий' },
    prices: { title: 'Цены и услуги', subtitle: 'Карточки неисправностей, калькулятор и микроразметка JSON-LD' },
    contacts: { title: 'Контакты', subtitle: 'Телефон, адрес, соцсети и реквизиты для сайта' },
    leads: { title: 'Заявки', subtitle: 'Обращения из калькулятора и формы обратного звонка' },
    settings: { title: 'Настройки', subtitle: 'Канал доставки заявок, калькулятор и данные прототипа' }
  };

  var STATUS = {
    new: 'Новая',
    in_progress: 'В работе',
    done: 'Обработана',
    spam: 'Спам'
  };

  var CHANNELS = { max: 'MAX', email: 'Email', telegram: 'Telegram' };

  var SERVICE_IMAGES = [
    { value: 'assets/img/issue-jam.svg', label: 'Замятие бумаги' },
    { value: 'assets/img/issue-pickup.svg', label: 'Не захватывает бумагу' },
    { value: 'assets/img/issue-stripes.svg', label: 'Полосы при печати' },
    { value: 'assets/img/issue-error.svg', label: 'Ошибка устройства' }
  ];

  var data = PS.loadData();
  var working = PS.clone(data);
  var state = { section: 'overview', leadsFilter: 'all', leadsQuery: '', adminBound: false, appStarted: false };

  /* ------------------------------------------------------------------ */
  /* Общие утилиты                                                       */
  /* ------------------------------------------------------------------ */

  function clone(v) { return PS.clone(v); }
  function icon(name) { return '<svg class="icon" aria-hidden="true"><use href="#a-' + esc(name) + '"></use></svg>'; }
  function currency() { return (working.meta && working.meta.currency) || '₽'; }

  function snapshot(obj) {
    var c = clone(obj);
    delete c.meta;
    return JSON.stringify(c);
  }
  function isDirty() { return snapshot(working) !== snapshot(data); }

  function activeList(list) {
    return (list || []).filter(function (s) { return s && s.active !== false; });
  }

  function hasPrice(s) {
    return !s.priceOnRequest && s.priceFrom !== null && s.priceFrom !== undefined && s.priceFrom !== '' && !isNaN(Number(s.priceFrom));
  }

  function priceLabel(s) {
    if (!s || !hasPrice(s)) return 'по запросу';
    return 'от ' + PS.formatPrice(Math.max(0, Number(s.priceFrom))) + ' ' + currency();
  }

  function minPriceLabel(list) {
    var priced = (list || []).filter(function (s) { return s && s.active !== false && hasPrice(s); });
    if (!priced.length) return 'по запросу';
    var min = Math.min.apply(null, priced.map(function (s) { return Number(s.priceFrom); }));
    return 'от ' + PS.formatPrice(min) + ' ' + currency();
  }

  function describeServiceChanges(beforeList, afterList) {
    var prev = {};
    var next = {};
    var parts = [];
    (beforeList || []).forEach(function (s) { if (s) prev[s.id] = s; });
    (afterList || []).forEach(function (s) {
      if (!s) return;
      next[s.id] = s;
      var old = prev[s.id];
      if (!old) { parts.push('Добавлена услуга «' + s.name + '»'); return; }
      if (old.name !== s.name) parts.push('Переименовано: «' + old.name + '» → «' + s.name + '»');
      var oldPrice = priceLabel(old);
      var newPrice = priceLabel(s);
      if (oldPrice !== newPrice) parts.push(s.name + ': ' + oldPrice + ' → ' + newPrice);
      var oldShown = old.active !== false;
      var newShown = s.active !== false;
      if (oldShown !== newShown) parts.push(s.name + ': ' + (newShown ? 'показана на сайте' : 'скрыта с сайта'));
    });
    (beforeList || []).forEach(function (s) { if (s && !next[s.id]) parts.push('Удалена услуга «' + s.name + '»'); });
    return parts;
  }

  function isValidEmail(v) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '').trim());
  }

  function cssEscape(v) {
    if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(String(v));
    return String(v).replace(/["\\]/g, '\\$&');
  }

  function sortByDateDesc(list) {
    return (list || []).slice().sort(function (a, b) {
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
  }

  /* ------------------------------------------------------------------ */
  /* Тосты                                                               */
  /* ------------------------------------------------------------------ */
  var toastTimer = null;
  function toast(message, type) {
    var root = $('#admin-toasts');
    if (!root) return;
    root.innerHTML = '';
    var item = document.createElement('div');
    item.className = 'toast' + (type === 'error' ? ' toast--error' : '');
    item.setAttribute('role', 'status');
    item.innerHTML = icon(type === 'error' ? 'alert' : 'check-circle');
    var span = document.createElement('span');
    span.textContent = message;
    item.appendChild(span);
    root.appendChild(item);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      item.classList.add('is-hiding');
      setTimeout(function () { if (item.parentNode) item.parentNode.removeChild(item); }, 260);
    }, type === 'error' ? 5200 : 3600);
  }

  /* ------------------------------------------------------------------ */
  /* Диалог подтверждения                                                */
  /* ------------------------------------------------------------------ */
  var confirmResolver = null;
  function askConfirm(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var dlg = $('#confirm-dialog');
      if (!dlg || typeof dlg.showModal !== 'function') {
        resolve(window.confirm((opts.title || 'Подтвердите действие') + '\n\n' + (opts.text || '')));
        return;
      }
      confirmResolver = resolve;
      $('#confirm-title').textContent = opts.title || 'Подтвердите действие';
      $('#confirm-text').textContent = opts.text || '';
      var yes = $('#confirm-yes');
      yes.textContent = opts.confirmLabel || 'Подтвердить';
      yes.className = 'btn btn--sm ' + (opts.danger === false ? 'btn--primary' : 'btn--danger');
      var iconWrap = $('#confirm-icon');
      if (iconWrap) iconWrap.classList.toggle('is-danger', opts.danger !== false);
      dlg.showModal();
      setTimeout(function () { yes.focus(); }, 40);
    });
  }
  function resolveConfirm(value) {
    if (!confirmResolver) return;
    var r = confirmResolver;
    confirmResolver = null;
    var dlg = $('#confirm-dialog');
    if (dlg && dlg.open) dlg.close();
    r(value);
  }

  /* ------------------------------------------------------------------ */
  /* Навигация                                                           */
  /* ------------------------------------------------------------------ */
  function showSection(name) {
    if (!SECTIONS[name]) name = 'overview';
    state.section = name;
    $$('.admin-section').forEach(function (sec) {
      sec.hidden = sec.getAttribute('data-section') !== name;
    });
    $$('.side-link[data-section]').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-section') === name);
    });
    $('#page-title').textContent = SECTIONS[name].title;
    $('#page-subtitle').textContent = SECTIONS[name].subtitle;
    try { history.replaceState(null, '', '#' + name); } catch (err) { /* file:// */ }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function updateSidebarCounts() {
    var cs = $('#count-services');
    if (cs) cs.textContent = String(activeList(working.services).length);
    var cn = $('#count-new-leads');
    if (cn) {
      var n = (working.leads || []).filter(function (l) { return (l.status || 'new') === 'new'; }).length;
      cn.textContent = String(n);
      cn.hidden = n === 0;
    }
  }

  function updateDirtyUi() {
    var dirty = isDirty();
    var pill = $('#dirty-pill');
    var btn = $('#top-save');
    if (pill) pill.hidden = !dirty;
    if (btn) btn.hidden = !dirty;
  }

  /* ------------------------------------------------------------------ */
  /* Обзор                                                               */
  /* ------------------------------------------------------------------ */
  function leadSummary(l) {
    if (l.type === 'calculator') {
      return [l.serviceName || 'Калькулятор', l.device, l.brand].filter(Boolean).join(' · ');
    }
    return l.comment ? l.comment : 'Обратный звонок';
  }

  function renderOverview() {
    var wrap = $('#overview-section');
    if (!wrap) return;

    var services = data.services || [];
    var active = activeList(services);
    var leads = data.leads || [];
    var newCount = leads.filter(function (l) { return (l.status || 'new') === 'new'; }).length;
    var inProgress = leads.filter(function (l) { return l.status === 'in_progress'; }).length;
    var priced = active.filter(hasPrice);
    var minPrice = minPriceLabel(services);
    var updatedIso = data.meta && data.meta.pricesUpdatedAt;
    var updDate = updatedIso ? new Date(updatedIso) : new Date();
    var updDay = isNaN(updDate.getTime()) ? '—' : updDate.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
    var updTime = isNaN(updDate.getTime()) ? '' : updDate.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

    var recentLeads = sortByDateDesc(leads).slice(0, 4);
    var audit = (data.audit || []).slice(0, 7);

    var statsHtml =
      '<div class="stat-grid">' +
        '<div class="stat-card">' +
          '<span class="stat-card__icon">' + icon('tag') + '</span>' +
          '<div class="stat-card__label">Минимальная цена</div>' +
          '<div class="stat-card__value">' + esc(minPrice) + '</div>' +
          '<div class="stat-card__hint">' + (priced.length ? 'Среди ' + active.length + ' опубликованных услуг' : 'Нет услуг с ценой «от»') + '</div>' +
        '</div>' +
        '<div class="stat-card' + (newCount ? ' stat-card--amber' : '') + '">' +
          '<span class="stat-card__icon">' + icon('inbox') + '</span>' +
          '<div class="stat-card__label">Новые заявки</div>' +
          '<div class="stat-card__value">' + newCount + ' <small>из ' + leads.length + '</small></div>' +
          '<div class="stat-card__hint">' + (inProgress ? 'Ещё ' + inProgress + ' в работе' : 'Нет заявок в работе') + '</div>' +
        '</div>' +
        '<div class="stat-card stat-card--green">' +
          '<span class="stat-card__icon">' + icon('check-circle') + '</span>' +
          '<div class="stat-card__label">Услуг на сайте</div>' +
          '<div class="stat-card__value">' + active.length + ' <small>из ' + services.length + '</small></div>' +
          '<div class="stat-card__hint">Карточки, калькулятор и JSON-LD</div>' +
        '</div>' +
        '<div class="stat-card">' +
          '<span class="stat-card__icon">' + icon('clock') + '</span>' +
          '<div class="stat-card__label">Цены обновлены</div>' +
          '<div class="stat-card__value">' + esc(updDay) + '</div>' +
          '<div class="stat-card__hint">' + esc(updTime) + ' · ' + esc(updDate.getFullYear ? updDate.getFullYear() : '2026') + '</div>' +
        '</div>' +
      '</div>';

    var leadsHtml = recentLeads.length
      ? recentLeads.map(function (l) {
          var st = STATUS[l.status] ? l.status : 'new';
          return '<div class="ov-row">' +
            '<div class="ov-row__main"><strong>' + esc((l.name || 'Без имени') + ' · ' + (l.phone || '—')) + '</strong><span>' + esc(leadSummary(l)) + '</span></div>' +
            '<div class="ov-row__side"><span class="status-badge status-badge--' + st + '">' + esc(STATUS[st]) + '</span><time>' + esc(PS.formatDateTime(l.createdAt, 'short')) + '</time></div>' +
          '</div>';
        }).join('')
      : '<div class="aempty aempty--slim"><span class="aempty__icon">' + icon('inbox') + '</span><strong>Заявок пока нет</strong><p>Отправьте тестовую заявку с сайта — она сразу появится здесь.</p></div>';

    var auditHtml = audit.length
      ? audit.map(function (a) {
          return '<div class="audit-row">' +
            '<span class="audit-row__icon">' + icon('check') + '</span>' +
            '<div class="audit-row__body"><strong>' + esc(a.action || 'Изменение') + '</strong>' +
              (a.detail ? '<span>' + esc(a.detail) + '</span>' : '') +
              '<time>' + esc(PS.formatDateTime(a.at, 'short')) + ' · ' + esc(a.actor || 'Владелец') + '</time>' +
            '</div>' +
          '</div>';
        }).join('')
      : '<p class="ahint">Записей пока нет — они появятся после первых сохранений.</p>';

    wrap.innerHTML =
      '<div class="ov-banner">' +
        '<span class="ov-banner__icon">' + icon('shield') + '</span>' +
        '<div><strong>Прототип в демо-режиме.</strong><p>Цены, контакты и заявки сохраняются только в этом браузере (localStorage). Откройте сайт в соседней вкладке: после сохранения правки появятся на лендинге, а новые заявки — в разделе «Заявки».</p></div>' +
      '</div>' +
      statsHtml +
      '<div class="ov-cols">' +
        '<div>' +
          '<div class="apanel">' +
            '<div class="apanel__head"><div><h2>Последние заявки</h2><p>Сортировка по времени поступления. Статусы меняются в разделе «Заявки».</p></div>' +
              '<button class="panel-link" type="button" data-goto="leads">Все заявки ' + icon('external') + '</button></div>' +
            '<div class="apanel__body"><div class="ov-list">' + leadsHtml + '</div></div>' +
          '</div>' +
          '<div class="apanel">' +
            '<div class="apanel__head"><div><h2>Быстрые действия</h2></div></div>' +
            '<div class="apanel__body"><div class="quick-grid">' +
              '<button class="quick-card" type="button" data-goto="prices"><span class="quick-card__icon">' + icon('tag') + '</span><strong>Изменить цены</strong><small>Карточки услуг, калькулятор, цена «от» в разметке</small><span class="quick-card__go">Перейти ' + icon('external') + '</span></button>' +
              '<button class="quick-card" type="button" data-goto="prices" data-quick="add-service"><span class="quick-card__icon">' + icon('plus') + '</span><strong>Добавить услугу</strong><small>Новая карточка создаётся черновиком</small><span class="quick-card__go">Создать ' + icon('external') + '</span></button>' +
              '<button class="quick-card" type="button" data-goto="leads"><span class="quick-card__icon">' + icon('inbox') + '</span><strong>Обработать заявки</strong><small>' + (newCount ? newCount + ' новых ждут ответа' : 'Новых заявок нет') + '</small><span class="quick-card__go">Открыть ' + icon('external') + '</span></button>' +
            '</div></div>' +
          '</div>' +
        '</div>' +
        '<div>' +
          '<div class="apanel">' +
            '<div class="apanel__head"><div><h2>Журнал действий</h2><p>В продакшене — неизменяемый аудит с ролями и возможностью отката.</p></div></div>' +
            '<div class="apanel__body">' + auditHtml + '</div>' +
          '</div>' +
          '<div class="apanel">' +
            '<div class="apanel__head"><div><h2>Чек-лист перед запуском</h2></div></div>' +
            '<div class="apanel__body"><ul class="launch-list">' +
              '<li>' + icon('check-circle') + '<span>Заменить демо-телефон, адрес, MAX/VK и реквизиты «Рога и копыта» на реальные.</span></li>' +
              '<li>' + icon('check-circle') + '<span>Загрузить настоящие фото работ и отзывы с согласия клиентов (без выдуманных оценок).</span></li>' +
              '<li>' + icon('check-circle') + '<span>Перенести сайт на сервер в РФ, подключить БД, почту и уведомления в MAX.</span></li>' +
              '<li>' + icon('check-circle') + '<span>Проверить политику, согласие на ПДн и уведомление в РКН вместе с юристом.</span></li>' +
              '<li>' + icon('check-circle') + '<span>Подключить Яндекс Метрику с маскированием полей, Вебмастер, Карты и 2ГИС.</span></li>' +
            '</ul></div>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  /* ------------------------------------------------------------------ */
  /* Цены и услуги                                                       */
  /* ------------------------------------------------------------------ */
  function pricesMetaHtml() {
    var services = working.services || [];
    var active = activeList(services);
    var updated = working.meta && working.meta.pricesUpdatedAt ? PS.formatDateTime(working.meta.pricesUpdatedAt, 'short') : '—';
    return '<div class="prices-meta" id="prices-meta">' +
      '<span class="meta-chip">' + icon('clock') + ' Цены обновлены: <strong>' + esc(updated) + '</strong></span>' +
      '<span class="meta-chip">' + icon('eye') + ' На сайте: <strong>' + active.length + ' из ' + services.length + '</strong></span>' +
      '<span class="meta-chip">' + icon('tag') + ' Минимальная цена: <strong>' + esc(minPriceLabel(services)) + '</strong></span>' +
    '</div>';
  }

  function serviceCardHtml(s) {
    var img = s.image || SERVICE_IMAGES[0].value;
    var known = SERVICE_IMAGES.some(function (i) { return i.value === img; });
    var options = SERVICE_IMAGES.map(function (i) {
      return '<option value="' + esc(i.value) + '"' + (i.value === img ? ' selected' : '') + '>' + esc(i.label) + '</option>';
    }).join('');
    if (!known) options += '<option value="' + esc(img) + '" selected>Другое изображение</option>';
    var priceVal = (s.priceFrom === null || s.priceFrom === undefined || s.priceFrom === '') ? '' : String(s.priceFrom);
    var onRequest = !!s.priceOnRequest;
    var active = s.active !== false;

    return '<div class="edit-card' + (active ? '' : ' is-off') + '" data-service-id="' + esc(s.id) + '">' +
      '<div class="edit-card__media">' +
        '<img src="' + esc(img) + '" alt="" data-service-preview>' +
        '<select data-field="image" aria-label="Изображение услуги">' + options + '</select>' +
      '</div>' +
      '<div class="edit-card__fields">' +
        '<div class="afield">' +
          '<label>Название</label>' +
          '<input type="text" maxlength="60" data-field="name" value="' + esc(s.name || '') + '" placeholder="Например, Замятие бумаги">' +
        '</div>' +
        '<div class="afield">' +
          '<label>Цена</label>' +
          '<div class="price-row">' +
            '<input class="price-input" type="number" min="0" step="50" inputmode="numeric" data-field="priceFrom" value="' + esc(priceVal) + '" placeholder="800"' + (onRequest ? ' disabled' : '') + '>' +
            '<label class="check"><input type="checkbox" data-field="priceOnRequest"' + (onRequest ? ' checked' : '') + '><span>По запросу</span></label>' +
            '<span class="price-preview" data-price-preview>' + esc(priceLabel(s)) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="afield afield--wide">' +
          '<label>Короткое описание для карточки на главной</label>' +
          '<textarea rows="2" maxlength="160" data-field="short" placeholder="Что входит в работу">' + esc(s.short || '') + '</textarea>' +
        '</div>' +
        '<div class="afield afield--wide">' +
          '<label>Подробное описание для окна «Все услуги» и микроразметки</label>' +
          '<textarea rows="2" maxlength="360" data-field="description" placeholder="Подробности для клиента">' + esc(s.description || '') + '</textarea>' +
        '</div>' +
      '</div>' +
      '<div class="edit-card__foot">' +
        '<label class="check"><input type="checkbox" data-field="active"' + (active ? ' checked' : '') + '><span>Показывать на сайте и в калькуляторе</span></label>' +
        '<button class="btn--ghost-danger" type="button" data-delete-service>' + icon('trash') + ' Удалить услугу</button>' +
      '</div>' +
    '</div>';
  }

  function renderPrices() {
    var wrap = $('#prices-section');
    if (!wrap) return;
    var services = working.services || [];
    var cards = services.length
      ? services.map(serviceCardHtml).join('')
      : '<div class="aempty"><span class="aempty__icon">' + icon('tag') + '</span><strong>Услуг пока нет</strong><p>Добавьте первую услугу — она появится в карточках на главной, в списке «Все услуги» и в калькуляторе после сохранения.</p></div>';

    wrap.innerHTML =
      '<div class="apanel">' +
        '<div class="apanel__head">' +
          '<div><h2>Цены и услуги</h2><p>После сохранения изменения попадут в карточки неисправностей, окно «Все услуги», калькулятор стоимости и микроразметку JSON-LD. Цена «от» — нижняя граница, итог мастер подтверждает после бесплатной диагностики.</p></div>' +
          '<div class="apanel__head-actions">' +
            '<button class="btn btn--outline btn--sm" type="button" data-add-service>' + icon('plus') + ' Добавить услугу</button>' +
            '<button class="btn btn--primary btn--sm" type="button" data-save-prices>' + icon('save') + ' Сохранить цены</button>' +
          '</div>' +
        '</div>' +
        '<div class="apanel__body">' +
          pricesMetaHtml() +
          '<div class="edit-list">' + cards + '</div>' +
          '<button class="add-service" type="button" data-add-service>' + icon('plus') + ' Добавить услугу</button>' +
        '</div>' +
      '</div>' +
      '<div class="save-bar">' +
        '<span class="save-bar__hint">' + icon('eye') + ' Пустые названия и услуги без цены (если не отмечено «По запросу») не сохранятся — мы подскажем, что исправить.</span>' +
        '<div class="save-bar__actions">' +
          '<button class="btn btn--outline btn--sm" type="button" data-reset-section="prices">Отменить</button>' +
          '<button class="btn btn--primary btn--sm" type="button" data-save-prices>' + icon('save') + ' Сохранить цены</button>' +
        '</div>' +
      '</div>';
  }

  function findService(id) {
    return (working.services || []).find(function (s) { return s.id === id; });
  }

  function updatePricesMeta() {
    var holder = $('#prices-meta');
    if (holder) holder.outerHTML = pricesMetaHtml();
  }

  function addService() {
    if (state.section !== 'prices') showSection('prices');
    working.services = working.services || [];
    var svc = {
      id: PS.uid('s'),
      name: 'Новая услуга',
      short: '',
      description: '',
      priceFrom: 1000,
      priceOnRequest: false,
      active: false,
      image: 'assets/img/issue-jam.svg',
      alt: 'Новая услуга'
    };
    working.services.push(svc);
    renderPrices();
    updateDirtyUi();
    updateSidebarCounts();
    var card = $('#prices-section .edit-card[data-service-id="' + cssEscape(svc.id) + '"]');
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      var nameInput = $('[data-field="name"]', card);
      if (nameInput) {
        setTimeout(function () {
          nameInput.focus({ preventScroll: true });
          nameInput.select();
        }, 120);
      }
    }
    toast('Черновик услуги добавлен. Заполните поля и нажмите «Сохранить цены».');
  }

  function handleDeleteService(card) {
    if (!card) return;
    var id = card.getAttribute('data-service-id');
    var s = findService(id);
    if (!s) return;
    askConfirm({
      title: 'Удалить услугу?',
      text: 'Услуга «' + (s.name || 'Без названия') + '» будет удалена из редактора. На сайте изменение применится только после нажатия «Сохранить цены».',
      confirmLabel: 'Удалить',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      working.services = (working.services || []).filter(function (item) { return item.id !== id; });
      renderPrices();
      updateDirtyUi();
      updateSidebarCounts();
      toast('Услуга удалена из черновика. Нажмите «Сохранить цены», чтобы применить на сайте.');
    });
  }

  function normalizeService(s) {
    s.name = String(s.name || '').trim();
    s.short = String(s.short || '').trim();
    s.description = String(s.description || '').trim();
    if (!String(s.alt || '').trim()) s.alt = s.name;
    if (s.priceOnRequest) {
      s.priceFrom = (s.priceFrom === null || s.priceFrom === undefined || s.priceFrom === '' || isNaN(Number(s.priceFrom))) ? null : Math.max(0, Number(s.priceFrom));
    } else {
      s.priceFrom = (s.priceFrom === null || s.priceFrom === undefined || s.priceFrom === '') ? null : Number(s.priceFrom);
    }
    s.active = s.active !== false;
    s.priceOnRequest = !!s.priceOnRequest;
  }

  function validateServices() {
    var wrap = $('#prices-section');
    if (wrap) $$('.edit-card', wrap).forEach(function (c) { c.classList.remove('is-invalid'); });
    var list = working.services || [];
    if (!list.length) {
      return { ok: false, message: 'Добавьте хотя бы одну услугу — иначе на сайте не останется карточек, а калькулятор будет пустым.' };
    }
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      var card = wrap ? wrap.querySelector('.edit-card[data-service-id="' + cssEscape(s.id) + '"]') : null;
      if (!String(s.name || '').trim()) {
        if (card) card.classList.add('is-invalid');
        return { ok: false, message: 'У каждой услуги должно быть название.', card: card, field: 'name' };
      }
      if (s.active !== false && !s.priceOnRequest) {
        var p = s.priceFrom;
        if (p === null || p === undefined || p === '' || isNaN(Number(p)) || Number(p) < 0) {
          if (card) card.classList.add('is-invalid');
          return { ok: false, message: 'Услуга «' + s.name + '»: укажите цену от 0 ₽ или отметьте «По запросу».', card: card, field: 'priceFrom' };
        }
      }
    }
    return { ok: true };
  }

  function focusInvalidService(v) {
    if (!v.card) return;
    v.card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    var input = v.field ? $('[data-field="' + v.field + '"]', v.card) : null;
    if (input && !input.disabled) {
      setTimeout(function () { input.focus({ preventScroll: true }); if (input.select) input.select(); }, 260);
    }
  }

  function onServiceFieldChange(event) {
    var target = event.target;
    var field = target.getAttribute && target.getAttribute('data-field');
    if (!field) return;
    var card = target.closest('.edit-card[data-service-id]');
    if (!card) return;
    var s = findService(card.getAttribute('data-service-id'));
    if (!s) return;

    var value;
    if (target.type === 'checkbox') value = target.checked;
    else if (field === 'priceFrom') value = target.value === '' ? null : Number(target.value);
    else value = target.value;

    s[field] = value;

    if (field === 'priceOnRequest') {
      var priceInput = $('[data-field="priceFrom"]', card);
      if (priceInput) priceInput.disabled = !!value;
    }
    if (field === 'priceFrom' && target.type === 'number' && target.value !== '' && Number(target.value) < 0) {
      s.priceFrom = 0;
      target.value = '0';
    }
    if (field === 'name') {
      s.alt = value;
    }
    if (field === 'image') {
      var preview = $('[data-service-preview]', card);
      if (preview) preview.src = value || SERVICE_IMAGES[0].value;
    }
    if (field === 'active') {
      card.classList.toggle('is-off', !value);
    }
    if (field === 'priceFrom' || field === 'priceOnRequest') {
      var label = $('[data-price-preview]', card);
      if (label) label.textContent = priceLabel(s);
      card.classList.remove('is-invalid');
    }
    if (field === 'name') card.classList.remove('is-invalid');

    updatePricesMeta();
    updateSidebarCounts();
    updateDirtyUi();
  }

  function handleSavePrices() {
    (working.services || []).forEach(normalizeService);
    var v = validateServices();
    if (!v.ok) {
      toast(v.message, 'error');
      focusInvalidService(v);
      return false;
    }
    if (!isDirty()) {
      toast('Изменений нет — всё уже сохранено.');
      return true;
    }
    var payload = clone(working);
    var changes = describeServiceChanges(data.services, payload.services);
    var summary = changes.length
      ? changes.slice(0, 3).join('; ') + (changes.length > 3 ? '; ещё изменений: ' + (changes.length - 3) : '')
      : 'Состав услуг и цены не изменились';
    var detail = summary + ' · мин. цена ' + minPriceLabel(payload.services) + ' · услуг на сайте: ' + activeList(payload.services).length;
    PS.addAudit(payload, 'Обновлены цены и услуги', detail);
    var saved = PS.saveData(payload, { touchPrices: true });
    data = saved;
    working = clone(saved);
    renderAll();
    toast('Цены сохранены: карточки, калькулятор и JSON-LD обновлены.');
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Контакты                                                            */
  /* ------------------------------------------------------------------ */
  function getContactValue(path) {
    var c = working.contacts;
    if (path === 'geo.lat') return c.geo && c.geo.lat !== undefined && c.geo.lat !== null ? String(c.geo.lat) : '';
    if (path === 'geo.lng') return c.geo && c.geo.lng !== undefined && c.geo.lng !== null ? String(c.geo.lng) : '';
    if (path === 'legal.name' || path === 'legal.inn' || path === 'legal.ogrn' || path === 'legal.address') {
      return (c.legal && c.legal[path.split('.')[1]]) || '';
    }
    if (path === 'social.max' || path === 'social.vk') {
      var id = path.split('.')[1];
      var s = (c.socials || []).find(function (x) { return x.id === id; });
      return s ? s.url || '' : '';
    }
    return c[path] !== undefined && c[path] !== null ? String(c[path]) : '';
  }

  function setContactValue(path, value) {
    var c = working.contacts;
    if (path === 'geo.lat') { c.geo = c.geo || {}; c.geo.lat = value === '' ? null : Number(value); return; }
    if (path === 'geo.lng') { c.geo = c.geo || {}; c.geo.lng = value === '' ? null : Number(value); return; }
    if (path.indexOf('legal.') === 0) {
      c.legal = c.legal || {};
      c.legal[path.split('.')[1]] = value;
      return;
    }
    if (path.indexOf('social.') === 0) {
      var id = path.split('.')[1];
      c.socials = c.socials || [];
      var s = c.socials.find(function (x) { return x.id === id; });
      if (!s) {
        s = { id: id, name: id === 'max' ? 'MAX' : 'VK', label: id === 'max' ? 'Написать в MAX' : 'Мы во ВКонтакте', url: '', enabled: true };
        c.socials.push(s);
      }
      s.url = value;
      return;
    }
    c[path] = value;
  }

  function fillContacts() {
    $$('#contacts-form [data-cfield]').forEach(function (el) {
      el.value = getContactValue(el.getAttribute('data-cfield'));
      el.classList.remove('is-invalid');
    });
  }

  function normalizeContactsWorking() {
    var c = working.contacts;
    ['phone', 'email', 'address', 'addressShort', 'landmark', 'hours', 'hoursShort', 'mapUrl', 'routeUrl', 'mapLabel'].forEach(function (k) {
      c[k] = String(c[k] === undefined || c[k] === null ? '' : c[k]).trim();
    });
    c.legal = c.legal || {};
    ['name', 'inn', 'ogrn', 'address'].forEach(function (k) {
      c.legal[k] = String(c.legal[k] === undefined || c.legal[k] === null ? '' : c.legal[k]).trim();
    });
    c.socials = (c.socials || []).map(function (s) {
      return Object.assign({}, s, { url: String(s.url || '').trim(), enabled: true });
    });
    ['max', 'vk'].forEach(function (id) {
      if (!c.socials.some(function (s) { return s.id === id; })) {
        c.socials.push({ id: id, name: id === 'max' ? 'MAX' : 'VK', label: id === 'max' ? 'Написать в MAX' : 'Мы во ВКонтакте', url: '', enabled: true });
      }
    });
    var coord = function (v) {
      if (v === null || v === undefined || String(v).trim() === '') return null;
      return Number(v);
    };
    c.geo = { lat: coord(c.geo && c.geo.lat), lng: coord(c.geo && c.geo.lng) };
    c.phoneRaw = PS.normalizeRuPhone(c.phone) || '';
  }

  function validateContacts() {
    var form = $('#contacts-form');
    if (form) $$('[data-cfield]', form).forEach(function (el) { el.classList.remove('is-invalid'); });
    function fail(field, message) {
      var el = form ? form.querySelector('[data-cfield="' + field + '"]') : null;
      if (el) {
        el.classList.add('is-invalid');
        el.focus();
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return { ok: false, message: message };
    }
    var c = working.contacts;
    if (!PS.normalizeRuPhone(c.phone)) return fail('phone', 'Укажите телефон в формате +7 (861) 123-45-67.');
    if (!isValidEmail(c.email)) return fail('email', 'Укажите корректный email, например info@printservice-krd.ru.');
    if (!c.address) return fail('address', 'Заполните адрес сервисного центра.');
    if (!c.addressShort) return fail('addressShort', 'Заполните краткий адрес для карты и микроразметки.');
    if (!c.hours) return fail('hours', 'Укажите режим работы.');
    if (!c.hoursShort) return fail('hoursShort', 'Укажите короткий режим работы для шапки.');
    if (c.mapUrl && !PS.isValidUrl(c.mapUrl)) return fail('mapUrl', 'Ссылка на Яндекс Карты должна начинаться с https://');
    if (c.routeUrl && !PS.isValidUrl(c.routeUrl)) return fail('routeUrl', 'Ссылка «Построить маршрут» должна начинаться с https://');
    var lat = c.geo.lat, lng = c.geo.lng;
    if (lat === null || lng === null || isNaN(lat) || isNaN(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return fail('geo.lat', 'Укажите корректные координаты: широта от −90 до 90, долгота от −180 до 180.');
    }
    if (!c.legal.name) return fail('legal.name', 'Укажите наименование юридического лица (или ИП).');
    var cfields = {};
    ['max', 'vk'].forEach(function (id) {
      var url = c.socials.find(function (s) { return s.id === id; });
      cfields[id] = url ? url.url : '';
    });
    if (cfields.max && !PS.isValidUrl(cfields.max)) return fail('social.max', 'Ссылка MAX должна начинаться с https://');
    if (cfields.vk && !PS.isValidUrl(cfields.vk)) return fail('social.vk', 'Ссылка VK должна начинаться с https://');
    return { ok: true };
  }

  function contactChanges(oldC, newC) {
    var labels = [];
    if (oldC.phone !== newC.phone) labels.push('телефон');
    if (oldC.email !== newC.email) labels.push('email');
    if (oldC.address !== newC.address || oldC.addressShort !== newC.addressShort || oldC.landmark !== newC.landmark) labels.push('адрес');
    if (oldC.hours !== newC.hours || oldC.hoursShort !== newC.hoursShort) labels.push('режим работы');
    if (JSON.stringify(oldC.socials || []) !== JSON.stringify(newC.socials || [])) labels.push('соцсети MAX/VK');
    if (JSON.stringify(oldC.legal || {}) !== JSON.stringify(newC.legal || {})) labels.push('реквизиты');
    if (oldC.mapUrl !== newC.mapUrl || oldC.routeUrl !== newC.routeUrl || oldC.mapLabel !== newC.mapLabel || JSON.stringify(oldC.geo || {}) !== JSON.stringify(newC.geo || {})) labels.push('карта и координаты');
    return labels;
  }

  function handleSaveContacts() {
    normalizeContactsWorking();
    var v = validateContacts();
    if (!v.ok) {
      toast(v.message, 'error');
      return false;
    }
    var changes = contactChanges(data.contacts, working.contacts);
    if (!changes.length && !isDirty()) {
      toast('Изменений нет — всё уже сохранено.');
      return true;
    }
    var payload = clone(working);
    var detail = changes.length ? 'Изменены: ' + changes.join(', ') : 'Контакты подтверждены без изменений';
    PS.addAudit(payload, 'Обновлены контакты', detail);
    var saved = PS.saveData(payload);
    data = saved;
    working = clone(saved);
    renderAll();
    toast('Контакты сохранены и уже отображаются на сайте.');
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Заявки                                                              */
  /* ------------------------------------------------------------------ */
  function leadCounts(leads) {
    var c = { all: 0, new: 0, in_progress: 0, done: 0, spam: 0 };
    (leads || []).forEach(function (l) {
      var st = STATUS[l.status] ? l.status : 'new';
      c.all += 1;
      c[st] += 1;
    });
    return c;
  }

  function filterChipHtml(value, label, count) {
    return '<button class="filter-chip' + (state.leadsFilter === value ? ' is-active' : '') + '" type="button" data-lead-filter="' + esc(value) + '" aria-pressed="' + (state.leadsFilter === value ? 'true' : 'false') + '">' +
      esc(label) + ' <b>' + count + '</b></button>';
  }

  function leadFilterChipsHtml() {
    var c = leadCounts(working.leads);
    return filterChipHtml('all', 'Все', c.all) +
      filterChipHtml('new', 'Новые', c.new) +
      filterChipHtml('in_progress', 'В работе', c.in_progress) +
      filterChipHtml('done', 'Обработаны', c.done) +
      filterChipHtml('spam', 'Спам', c.spam);
  }

  function updateLeadFilterChips() {
    var holder = $('#leads-filters');
    if (holder) holder.innerHTML = leadFilterChipsHtml();
  }

  function filteredLeads() {
    var list = sortByDateDesc(working.leads || []);
    var q = String(state.leadsQuery || '').trim().toLowerCase();
    var qDigits = q.replace(/\D/g, '');
    return list.filter(function (l) {
      var st = STATUS[l.status] ? l.status : 'new';
      if (state.leadsFilter !== 'all' && st !== state.leadsFilter) return false;
      if (!q) return true;
      var hay = [l.name, l.phone, l.serviceName, l.device, l.brand, l.location, l.comment, l.source, l.email].filter(Boolean).join(' ').toLowerCase();
      var hayDigits = String(l.phone || '').replace(/\D/g, '');
      if (hay.indexOf(q) !== -1) return true;
      if (qDigits && qDigits.length >= 3 && hayDigits.indexOf(qDigits) !== -1) return true;
      return false;
    });
  }

  function leadCardHtml(l) {
    var isCalc = l.type === 'calculator';
    var st = STATUS[l.status] ? l.status : 'new';
    var svc = isCalc && l.serviceId ? (data.services || []).find(function (s) { return s.id === l.serviceId; }) : null;
    var serviceName = l.serviceName || (svc ? svc.name : '') || 'Расчёт стоимости';
    var normalized = PS.normalizeRuPhone(l.phone || '');
    var phoneHtml = normalized
      ? '<a class="lead-card__phone" href="tel:' + esc(normalized) + '">' + esc(PS.formatPhoneInput(normalized)) + '</a>'
      : '<span class="lead-card__phone">' + esc(l.phone || 'Телефон не указан') + '</span>';

    var detailsHtml = '';
    if (isCalc) {
      detailsHtml += '<div class="lead-card__service">' + esc(serviceName) +
        (svc && svc.active !== false ? '<span class="price-hint">' + esc(priceLabel(svc)) + '</span>' : '') + '</div>';
      var equip = [l.device, l.brand].filter(Boolean).join(' · ');
      if (equip) detailsHtml += '<div class="lead-detail"><b>Техника:</b> ' + esc(equip) + '</div>';
      if (l.location) detailsHtml += '<div class="lead-detail"><b>Где нужен ремонт:</b> ' + esc(l.location) + '</div>';
    } else {
      detailsHtml += '<div class="lead-card__service">Обратный звонок</div>';
    }
    if (l.comment) detailsHtml += '<div class="lead-detail lead-detail--comment">' + esc(l.comment) + '</div>';
    if (l.consent && l.consent.given) {
      detailsHtml += '<div class="lead-consent">' + icon('check-circle') + ' Согласие на обработку ПДн получено' +
        (l.consent.at ? ' · ' + esc(PS.formatDateTime(l.consent.at, 'short')) : '') + '</div>';
    }

    var statusSelect = '<select data-lead-status aria-label="Статус заявки">' + Object.keys(STATUS).map(function (key) {
      return '<option value="' + key + '"' + (key === st ? ' selected' : '') + '>' + esc(STATUS[key]) + '</option>';
    }).join('') + '</select>';

    return '<article class="lead-card lead-card--' + st + '" data-lead-id="' + esc(l.id) + '">' +
      '<div class="lead-card__main">' +
        '<span class="lead-type-icon' + (isCalc ? '' : ' lead-type-icon--callback') + '">' + icon(isCalc ? 'tag' : 'phone') + '</span>' +
        '<div class="lead-card__who">' +
          '<strong>' + esc(l.name || 'Без имени') + '</strong>' +
          phoneHtml +
          '<div class="lead-card__meta">' +
            '<span class="tag tag--blue">' + esc(l.source || (isCalc ? 'Калькулятор' : 'Обратный звонок')) + '</span>' +
            '<time>' + esc(PS.formatDateTime(l.createdAt, 'short')) + '</time>' +
            (l.demo ? '<span class="tag tag--demo">демо</span>' : '') +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="lead-card__details">' + detailsHtml + '</div>' +
      '<div class="lead-card__side">' +
        statusSelect +
        '<button class="lead-del" type="button" data-lead-delete aria-label="Удалить заявку" title="Удалить заявку">' + icon('trash') + '</button>' +
      '</div>' +
    '</article>';
  }

  function renderLeadsList() {
    var holder = $('#leads-list');
    if (!holder) return;
    var all = working.leads || [];
    if (!all.length) {
      holder.innerHTML = '<div class="aempty"><span class="aempty__icon">' + icon('inbox') + '</span><strong>Заявок пока нет</strong><p>Они появятся здесь, как только посетитель отправит расчёт или форму обратного звонка на сайте. В демо-режиме заявка сохраняется в этом браузере.</p></div>';
      return;
    }
    var list = filteredLeads();
    if (!list.length) {
      holder.innerHTML = '<div class="aempty"><span class="aempty__icon">' + icon('search') + '</span><strong>Ничего не найдено</strong><p>Попробуйте изменить фильтр или поисковый запрос.</p></div>';
      return;
    }
    holder.innerHTML = list.map(leadCardHtml).join('');
  }

  function renderLeads() {
    var wrap = $('#leads-section');
    if (!wrap) return;
    wrap.innerHTML =
      '<div class="filter-chips" id="leads-filters" role="group" aria-label="Фильтр заявок по статусу">' + leadFilterChipsHtml() + '</div>' +
      '<div class="leads-toolbar">' +
        '<div class="search-box">' + icon('search') + '<input id="leads-search" type="search" placeholder="Поиск: имя, телефон, услуга, комментарий…" value="' + esc(state.leadsQuery) + '" aria-label="Поиск по заявкам"></div>' +
        '<button class="btn btn--outline btn--sm" type="button" id="leads-export">' + icon('download') + ' Скачать CSV</button>' +
        '<button class="btn btn--danger-outline btn--sm" type="button" id="leads-clear">' + icon('trash') + ' Удалить все</button>' +
      '</div>' +
      '<div class="lead-list" id="leads-list"></div>';
    renderLeadsList();
  }

  function syncAfterLeadOp(saved) {
    data = saved;
    working.leads = clone(saved.leads || []);
    working.audit = clone(saved.audit || []);
    working.meta = clone(saved.meta || {});
    if (!isDirty()) working = clone(saved);
    renderOverview();
    updateSidebarCounts();
    updateDirtyUi();
  }

  function changeLeadStatus(id, status) {
    if (!STATUS[status]) return;
    var fresh = PS.loadData();
    var lead = (fresh.leads || []).find(function (l) { return l.id === id; });
    if (!lead) return;
    var old = STATUS[lead.status] ? lead.status : 'new';
    if (old === status) return;
    lead.status = status;
    PS.addAudit(fresh, 'Изменён статус заявки', (lead.phone || lead.name || 'Заявка') + ': ' + STATUS[old] + ' → ' + STATUS[status]);
    var saved = PS.saveData(fresh);
    syncAfterLeadOp(saved);
    updateLeadFilterChips();
    renderLeadsList();
    toast('Статус заявки: ' + STATUS[status] + '.');
  }

  function handleDeleteLead(id) {
    var lead = (working.leads || []).find(function (l) { return l.id === id; });
    if (!lead) return;
    askConfirm({
      title: 'Удалить заявку?',
      text: 'Заявка от ' + (lead.name || 'без имени') + ' (' + (lead.phone || '—') + ') будет удалена без возможности восстановления.',
      confirmLabel: 'Удалить',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      var fresh = PS.loadData();
      fresh.leads = (fresh.leads || []).filter(function (l) { return l.id !== id; });
      PS.addAudit(fresh, 'Удалена заявка', (lead.phone || lead.name || id));
      var saved = PS.saveData(fresh);
      syncAfterLeadOp(saved);
      updateLeadFilterChips();
      renderLeadsList();
      toast('Заявка удалена.');
    });
  }

  function handleClearLeads() {
    var count = (working.leads || []).length;
    if (!count) { toast('Список заявок уже пуст.'); return; }
    askConfirm({
      title: 'Удалить все заявки?',
      text: 'Будут удалены все заявки (' + count + ' шт.), включая демо-примеры. Действие нельзя отменить.',
      confirmLabel: 'Удалить все',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      var fresh = PS.loadData();
      fresh.leads = [];
      PS.addAudit(fresh, 'Очищен список заявок', 'Удалено заявок: ' + count);
      var saved = PS.saveData(fresh);
      syncAfterLeadOp(saved);
      updateLeadFilterChips();
      renderLeadsList();
      toast('Все заявки удалены.');
    });
  }

  function csvCell(v) {
    return '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"';
  }

  function handleExportCsv() {
    var leads = sortByDateDesc(working.leads || []);
    if (!leads.length) { toast('Нет заявок для экспорта.', 'error'); return; }
    var header = ['Дата', 'Тип', 'Источник', 'Имя', 'Телефон', 'Услуга', 'Техника', 'Бренд', 'Где ремонт', 'Комментарий', 'Статус', 'Согласие ПДн', 'Демо'];
    var rows = [header.map(csvCell).join(';')];
    leads.forEach(function (l) {
      var st = STATUS[l.status] ? l.status : 'new';
      rows.push([
        PS.formatDateTime(l.createdAt, 'short'),
        l.type === 'calculator' ? 'Калькулятор' : 'Обратный звонок',
        l.source || '',
        l.name || '',
        PS.normalizeRuPhone(l.phone || '') ? PS.formatPhoneInput(l.phone) : (l.phone || ''),
        l.serviceName || '',
        l.device || '',
        l.brand || '',
        l.location || '',
        l.comment || '',
        STATUS[st],
        l.consent && l.consent.given ? 'да' : 'нет',
        l.demo ? 'да' : 'нет'
      ].map(csvCell).join(';'));
    });
    var csv = '\uFEFF' + rows.join('\r\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    var d = new Date();
    var stamp = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    a.href = url;
    a.download = 'printservice-leads-' + stamp + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast('CSV сформирован: ' + leads.length + ' заявок. Экспорт работает в демо-режиме.');
  }

  /* ------------------------------------------------------------------ */
  /* Настройки                                                           */
  /* ------------------------------------------------------------------ */
  function syncChannelCards() {
    var channel = (working.notification && working.notification.channel) || 'max';
    $$('#settings-form .channel-card').forEach(function (card) {
      var val = card.getAttribute('data-channel-card');
      var selected = val === channel;
      card.classList.toggle('is-selected', selected);
      var input = $('input[type="radio"]', card);
      if (input) input.checked = selected;
    });
    var tgInput = $('#settings-form [data-settings="telegramDestination"]');
    if (tgInput) tgInput.disabled = channel !== 'telegram';
    var warn = $('#tg-warning');
    if (warn) warn.hidden = channel !== 'telegram';
  }

  function fillSettings() {
    var n = working.notification || {};
    syncChannelCards();
    $$('#settings-form [data-settings]').forEach(function (el) {
      var key = el.getAttribute('data-settings');
      el.classList.remove('is-invalid');
      if (key === 'disclaimer') el.value = (working.calculator && working.calculator.disclaimer) || '';
      else el.value = n[key] !== undefined && n[key] !== null ? String(n[key]) : '';
    });
  }

  function validateSettings() {
    var form = $('#settings-form');
    if (form) $$('[data-settings]', form).forEach(function (el) { el.classList.remove('is-invalid'); });
    var n = working.notification || {};
    function fail(key, message) {
      var el = form ? form.querySelector('[data-settings="' + key + '"]') : null;
      if (el) {
        el.classList.add('is-invalid');
        el.focus();
      }
      return { ok: false, message: message };
    }
    if (!CHANNELS[n.channel]) return fail('email', 'Выберите канал доставки заявок.');
    if (!isValidEmail(n.email)) return fail('email', 'Укажите корректный email для заявок.');
    if (n.channel === 'max' && !String(n.maxDestination || '').trim()) return fail('maxDestination', 'Укажите получателя в MAX или выберите другой канал.');
    if (n.channel === 'telegram' && !String(n.telegramDestination || '').trim()) return fail('telegramDestination', 'Укажите чат или бота Telegram либо выберите MAX / Email.');
    if (!String((working.calculator && working.calculator.disclaimer) || '').trim()) {
      var d = form ? form.querySelector('[data-settings="disclaimer"]') : null;
      if (d) { d.classList.add('is-invalid'); d.focus(); }
      return { ok: false, message: 'Заполните примечание под расчётом калькулятора.' };
    }
    return { ok: true };
  }

  function saveSettingsNow() {
    if (!isDirty()) {
      toast('Изменений нет — всё уже сохранено.');
      return;
    }
    var payload = clone(working);
    payload.notification.channel = working.notification.channel;
    payload.notification.email = String(working.notification.email || '').trim();
    payload.notification.maxDestination = String(working.notification.maxDestination || '').trim();
    payload.notification.telegramDestination = String(working.notification.telegramDestination || '').trim();
    payload.calculator.disclaimer = String(working.calculator.disclaimer || '').trim();
    PS.addAudit(payload, 'Изменены настройки', 'Канал доставки заявок: ' + CHANNELS[payload.notification.channel] + ' (мок, без реальной отправки)');
    var saved = PS.saveData(payload);
    data = saved;
    working = clone(saved);
    renderAll();
    toast('Настройки сохранены. В прототипе уведомления не отправляются — заявки видны в разделе «Заявки».');
  }

  function handleSaveSettings() {
    var n = working.notification || {};
    n.email = String(n.email || '').trim();
    n.maxDestination = String(n.maxDestination || '').trim();
    n.telegramDestination = String(n.telegramDestination || '').trim();
    working.calculator.disclaimer = String((working.calculator && working.calculator.disclaimer) || '').trim();
    var v = validateSettings();
    if (!v.ok) {
      toast(v.message, 'error');
      return;
    }
    if (!isDirty()) {
      toast('Изменений нет — всё уже сохранено.');
      return;
    }
    if (n.channel === 'telegram') {
      askConfirm({
        title: 'Telegram ограничен в РФ',
        text: 'Мы не рекомендуем использовать Telegram для заявок с персональными данными: мессенджер ограничен в России, возможны перебои с доставкой и вопросы по 152-ФЗ. Сохранить настройки с Telegram всё равно?',
        confirmLabel: 'Сохранить с Telegram',
        danger: true
      }).then(function (ok) { if (ok) saveSettingsNow(); });
      return;
    }
    saveSettingsNow();
  }

  /* ------------------------------------------------------------------ */
  /* Сброс, резервная копия, верхняя кнопка «Сохранить»                  */
  /* ------------------------------------------------------------------ */
  function resetSection(name) {
    if (name === 'prices') {
      working.services = clone(data.services || []);
      working.meta = clone(data.meta || working.meta);
      renderPrices();
      toast('Несохранённые изменения цен отменены.');
    } else if (name === 'contacts') {
      working.contacts = clone(data.contacts);
      fillContacts();
      toast('Несохранённые изменения контактов отменены.');
    } else if (name === 'settings') {
      working.notification = clone(data.notification || {});
      working.calculator.disclaimer = data.calculator ? data.calculator.disclaimer : '';
      fillSettings();
      toast('Несохранённые изменения настроек отменены.');
    }
    updateDirtyUi();
    updateSidebarCounts();
  }

  function handleTopSave() {
    if (!isDirty()) { toast('Изменений нет — всё уже сохранено.'); return; }
    var parts = [];
    var pricesDirty = snapshot(working.services || []) !== snapshot(data.services || []);
    var contactsDirty = snapshot(working.contacts || {}) !== snapshot(data.contacts || {});
    var settingsDirty = JSON.stringify([working.notification || {}, (working.calculator || {}).disclaimer || '']) !== JSON.stringify([data.notification || {}, (data.calculator || {}).disclaimer || '']);

    if (pricesDirty) {
      (working.services || []).forEach(normalizeService);
      var pv = validateServices();
      if (!pv.ok) { showSection('prices'); toast(pv.message, 'error'); focusInvalidService(pv); return; }
      parts.push('Цены и услуги');
    }
    if (contactsDirty) {
      normalizeContactsWorking();
      var cv = validateContacts();
      if (!cv.ok) { showSection('contacts'); toast(cv.message, 'error'); return; }
      parts.push('Контакты');
    }
    if (settingsDirty) {
      working.notification.email = String(working.notification.email || '').trim();
      working.notification.maxDestination = String(working.notification.maxDestination || '').trim();
      working.notification.telegramDestination = String(working.notification.telegramDestination || '').trim();
      working.calculator.disclaimer = String((working.calculator && working.calculator.disclaimer) || '').trim();
      var sv = validateSettings();
      if (!sv.ok) { showSection('settings'); toast(sv.message, 'error'); return; }
      parts.push('Настройки');
    }
    if (!parts.length) {
      // изменились только заявки/аудит — синхронизируем рабочий снимок
      working = clone(data);
      updateDirtyUi();
      toast('Все изменения уже сохранены.');
      return;
    }
    var payload = clone(working);
    PS.addAudit(payload, 'Сохранены изменения', 'Разделы: ' + parts.join(', '));
    var saved = PS.saveData(payload, { touchPrices: pricesDirty });
    data = saved;
    working = clone(saved);
    renderAll();
    toast('Изменения сохранены и применены на сайте.');
  }

  function handleBackup() {
    var json = JSON.stringify(data, null, 2);
    var blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    var d = new Date();
    var stamp = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    a.href = url;
    a.download = 'printservice-backup-' + stamp + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast('Резервная копия сохранённых данных скачана (JSON).');
  }

  function handleResetDemo() {
    askConfirm({
      title: 'Сбросить демо-данные?',
      text: 'Все правки цен, контактов, настроек и заявки в этом браузере будут удалены. Вернутся исходные демо-цены, контакты, отзывы и примеры заявок.',
      confirmLabel: 'Сбросить всё',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      PS.resetData();
      data = PS.loadData();
      working = clone(data);
      state.leadsFilter = 'all';
      state.leadsQuery = '';
      renderAll();
      toast('Демо-данные восстановлены. Сайт в соседней вкладке тоже обновится.');
    });
  }

  /* ------------------------------------------------------------------ */
  /* Общая отрисовка                                                     */
  /* ------------------------------------------------------------------ */
  function renderAll() {
    renderOverview();
    renderPrices();
    fillContacts();
    renderLeads();
    fillSettings();
    updateSidebarCounts();
    updateDirtyUi();
  }

  /* ------------------------------------------------------------------ */
  /* Авторизация (демо)                                                  */
  /* ------------------------------------------------------------------ */
  function hasSession() {
    try { return window.sessionStorage.getItem(SESSION_KEY) === 'ok'; } catch (err) { return false; }
  }
  function setSession(on) {
    try {
      if (on) window.sessionStorage.setItem(SESSION_KEY, 'ok');
      else window.sessionStorage.removeItem(SESSION_KEY);
    } catch (err) { /* noop */ }
  }

  function startApp() {
    if (state.appStarted) return;
    state.appStarted = true;
    $('#login-screen').hidden = true;
    $('#admin-app').hidden = false;
    data = PS.loadData();
    working = clone(data);
    bindAdminEvents();
    renderAll();
    var initial = String(location.hash || '').replace('#', '');
    showSection(SECTIONS[initial] ? initial : 'overview');
  }

  function bindLoginEvents() {
    var form = $('#login-form');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var user = $('#login-user');
      var pass = $('#login-pass');
      var err = $('#login-error');
      var okUser = user.value.trim().toLowerCase() === DEMO_LOGIN;
      var okPass = pass.value === DEMO_PASS;
      user.classList.toggle('is-invalid', !okUser);
      pass.classList.toggle('is-invalid', !okPass);
      if (okUser && okPass) {
        err.hidden = true;
        setSession(true);
        startApp();
      } else {
        err.textContent = 'Неверный логин или пароль. Демо-доступ: логин admin, пароль demo.';
        err.hidden = false;
        (okUser ? pass : user).focus();
      }
    });
    $$('#login-form input').forEach(function (el) {
      el.addEventListener('input', function () {
        el.classList.remove('is-invalid');
        var err = $('#login-error');
        if (err) err.hidden = true;
      });
    });
    var fill = $('[data-fill-login]');
    if (fill) {
      fill.addEventListener('click', function () {
        $('#login-user').value = DEMO_LOGIN;
        $('#login-pass').value = DEMO_PASS;
        $('#login-error').hidden = true;
        $('#login-user').classList.remove('is-invalid');
        $('#login-pass').classList.remove('is-invalid');
        $('#login-form button[type="submit"]').focus();
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* События приложения                                                  */
  /* ------------------------------------------------------------------ */
  function bindAdminEvents() {
    if (state.adminBound) return;
    state.adminBound = true;

    // Выход
    var logout = $('#logout-btn');
    if (logout) {
      logout.addEventListener('click', function () {
        setSession(false);
        state.appStarted = false;
        state.adminBound = false;
        location.hash = '';
        location.reload();
      });
    }

    // Верхняя кнопка «Сохранить»
    var topSave = $('#top-save');
    if (topSave) topSave.addEventListener('click', handleTopSave);

    // Делегированные клики
    document.addEventListener('click', function (event) {
      var side = event.target.closest('.side-link[data-section]');
      if (side) { showSection(side.getAttribute('data-section')); return; }

      var goto = event.target.closest('[data-goto]');
      if (goto) {
        var target = goto.getAttribute('data-goto');
        showSection(target);
        if (goto.getAttribute('data-quick') === 'add-service') addService();
        return;
      }

      if (event.target.closest('[data-add-service]')) { addService(); return; }
      if (event.target.closest('[data-save-prices]')) { handleSavePrices(); return; }

      var reset = event.target.closest('[data-reset-section]');
      if (reset) { resetSection(reset.getAttribute('data-reset-section')); return; }

      var delSvc = event.target.closest('[data-delete-service]');
      if (delSvc) { handleDeleteService(delSvc.closest('.edit-card[data-service-id]')); return; }

      // Заявки
      var filter = event.target.closest('[data-lead-filter]');
      if (filter) {
        state.leadsFilter = filter.getAttribute('data-lead-filter') || 'all';
        updateLeadFilterChips();
        renderLeadsList();
        return;
      }
      if (event.target.closest('#leads-export')) { handleExportCsv(); return; }
      if (event.target.closest('#leads-clear')) { handleClearLeads(); return; }

      var delLead = event.target.closest('[data-lead-delete]');
      if (delLead) {
        var leadCard = delLead.closest('.lead-card[data-lead-id]');
        if (leadCard) handleDeleteLead(leadCard.getAttribute('data-lead-id'));
        return;
      }
    });

    // Изменение статуса заявки
    document.addEventListener('change', function (event) {
      var sel = event.target.closest('select[data-lead-status]');
      if (sel) {
        var card = sel.closest('.lead-card[data-lead-id]');
        if (card) changeLeadStatus(card.getAttribute('data-lead-id'), sel.value);
      }
    });

    // Поиск по заявкам
    document.addEventListener('input', function (event) {
      if (event.target && event.target.id === 'leads-search') {
        state.leadsQuery = event.target.value || '';
        renderLeadsList();
      }
    });

    // Редактор услуг
    var prices = $('#prices-section');
    if (prices) {
      prices.addEventListener('input', onServiceFieldChange);
      prices.addEventListener('change', onServiceFieldChange);
    }

    // Контакты
    var contactsForm = $('#contacts-form');
    if (contactsForm) {
      contactsForm.addEventListener('input', function (event) {
        var el = event.target.closest('[data-cfield]');
        if (!el) return;
        setContactValue(el.getAttribute('data-cfield'), el.value);
        el.classList.remove('is-invalid');
        updateDirtyUi();
      });
      contactsForm.addEventListener('submit', function (event) {
        event.preventDefault();
        handleSaveContacts();
      });
    }

    // Настройки
    var settingsForm = $('#settings-form');
    if (settingsForm) {
      var onSettingsChange = function (event) {
        var target = event.target;
        if (!target) return;
        if (target.name === 'notify-channel') {
          working.notification.channel = target.value;
          syncChannelCards();
          updateDirtyUi();
          return;
        }
        var key = target.getAttribute('data-settings');
        if (!key) return;
        target.classList.remove('is-invalid');
        if (key === 'disclaimer') working.calculator.disclaimer = target.value;
        else working.notification[key] = target.value;
        updateDirtyUi();
      };
      settingsForm.addEventListener('input', onSettingsChange);
      settingsForm.addEventListener('change', onSettingsChange);
      settingsForm.addEventListener('submit', function (event) {
        event.preventDefault();
        handleSaveSettings();
      });
    }

    // Данные прототипа
    var backup = $('#backup-btn');
    if (backup) backup.addEventListener('click', handleBackup);
    var resetDemo = $('#reset-demo-btn');
    if (resetDemo) resetDemo.addEventListener('click', handleResetDemo);

    // Диалог подтверждения
    var dlg = $('#confirm-dialog');
    if (dlg) {
      $('[data-confirm-yes]', dlg).addEventListener('click', function () { resolveConfirm(true); });
      $('[data-confirm-no]', dlg).addEventListener('click', function () { resolveConfirm(false); });
      dlg.addEventListener('cancel', function (event) { event.preventDefault(); resolveConfirm(false); });
      dlg.addEventListener('click', function (event) { if (event.target === dlg) resolveConfirm(false); });
      dlg.addEventListener('close', function () { resolveConfirm(false); });
    }

    // Синхронизация с другими вкладками
    window.addEventListener('storage', function (event) {
      if (event.key !== PS.KEY) return;
      var prevCount = (data.leads || []).length;
      data = PS.loadData();
      if (!isDirty()) {
        working = clone(data);
        renderAll();
        if ((data.leads || []).length > prevCount) {
          toast('Поступила новая заявка — проверьте раздел «Заявки».');
        }
      } else {
        working.leads = clone(data.leads || []);
        working.audit = clone(data.audit || []);
        working.meta = clone(data.meta || {});
        renderLeads();
        updateSidebarCounts();
        updateDirtyUi();
        if ((data.leads || []).length > prevCount) {
          toast('Новая заявка добавлена в список. Несохранённые правки в редакторе сохранены.');
        }
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Старт                                                               */
  /* ------------------------------------------------------------------ */
  bindLoginEvents();
  if (hasSession()) {
    startApp();
  } else {
    var loginUser = $('#login-user');
    if (loginUser) setTimeout(function () { loginUser.focus({ preventScroll: true }); }, 80);
  }
})();

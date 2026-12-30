/*
 * PrintService — логика лендинга.
 * Данные берутся из PS (store.js + data.js), поэтому правки в админ-панели
 * сразу отражаются в карточках услуг, калькуляторе и микроразметке.
 */
(function () {
  'use strict';

  var PS = window.PS;
  var esc = PS.escapeHtml;
  document.documentElement.classList.add('js');

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var data = PS.loadData();
  var state = {
    reviewIndex: 0,
    calcServiceId: null
  };

  /* ------------------------------------------------------------------ */
  /* Утилиты                                                             */
  /* ------------------------------------------------------------------ */

  function currency() {
    return (data.meta && data.meta.currency) || '₽';
  }

  function parseOpeningDays(text) {
    var ALL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    var s = String(text || '').toLowerCase().replace(/ё/g, 'е').trim();
    if (!s) return ALL;
    var keys = { 'пн': 0, 'вт': 1, 'ср': 2, 'чт': 3, 'пт': 4, 'сб': 5, 'вс': 6 };
    var m = s.match(/(пн|вт|ср|чт|пт|сб|вс)[а-я.]*\s*[-–—]\s*(пн|вт|ср|чт|пт|сб|вс)[а-я.]*/);
    if (m && keys[m[1]] <= keys[m[2]]) return ALL.slice(keys[m[1]], keys[m[2]] + 1);
    if (/будн|рабоч/.test(s)) return ALL.slice(0, 5);
    return ALL;
  }

  function priceLabel(service) {
    if (!service || service.priceOnRequest || service.priceFrom === null || service.priceFrom === undefined || isNaN(Number(service.priceFrom))) {
      return 'по запросу';
    }
    return 'от ' + PS.formatPrice(service.priceFrom) + ' ' + currency();
  }

  function activeServices() {
    return (data.services || []).filter(function (s) { return s.active !== false; });
  }

  function findService(id) {
    return (data.services || []).find(function (s) { return s.id === id; });
  }

  function telHref() {
    var normalized = PS.normalizeRuPhone(data.contacts.phone);
    if (normalized) return 'tel:' + normalized;
    var raw = String(data.contacts.phoneRaw || '').replace(/[^\d+]/g, '');
    return raw ? 'tel:' + raw : '#';
  }

  function safeUrl(url) {
    return PS.isValidUrl(url) ? url : '#';
  }

  function icon(name, extraClass) {
    return '<svg class="icon' + (extraClass ? ' ' + extraClass : '') + '" aria-hidden="true"><use href="#i-' + esc(name) + '"></use></svg>';
  }

  var toastTimer = null;
  function toast(message, type) {
    var root = $('#toast-root');
    if (!root) return;
    root.innerHTML = '';
    var item = document.createElement('div');
    item.className = 'toast' + (type === 'error' ? ' toast--error' : '');
    item.setAttribute('role', 'status');
    item.innerHTML = icon(type === 'error' ? 'x' : 'check-circle');
    var span = document.createElement('span');
    span.textContent = message;
    item.appendChild(span);
    root.appendChild(item);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      item.classList.add('is-hiding');
      setTimeout(function () { if (item.parentNode) item.parentNode.removeChild(item); }, 260);
    }, 3800);
  }

  /* ------------------------------------------------------------------ */
  /* Отрисовка данных                                                    */
  /* ------------------------------------------------------------------ */

  function applyCommon() {
    var c = data.contacts;

    // Телефоны
    $$('[data-phone-link]').forEach(function (el) { el.setAttribute('href', telHref()); });

    // Тексты (телефон, адрес, часы и т.д.)
    $$('[data-text]').forEach(function (el) {
      var key = el.getAttribute('data-text');
      if (key === 'phone') el.textContent = c.phone;
      else if (key === 'hours') el.textContent = c.hours;
      else if (key === 'hoursShort') el.textContent = c.hoursShort;
      else if (key === 'address') el.textContent = c.address;
      else if (key === 'addressShort') el.textContent = c.addressShort || c.address;
      else if (key === 'landmark') el.textContent = c.landmark || '';
      else if (key === 'email') el.textContent = c.email;
    });
    $$('[data-email-link]').forEach(function (el) {
      el.setAttribute('href', 'mailto:' + String(c.email || '').replace(/[\r\n]/g, ''));
    });

    // Юридическая строка
    var legal = c.legal || {};
    $$('[data-legal-line]').forEach(function (el) {
      var parts = [];
      if (legal.name) parts.push(legal.name);
      if (legal.inn) parts.push('ИНН ' + legal.inn);
      if (legal.ogrn) parts.push('ОГРН ' + legal.ogrn);
      el.textContent = parts.join(' · ');
    });

    // Ссылки на карты
    var mapUrl = safeUrl(c.mapUrl);
    var routeUrl = safeUrl(c.routeUrl || c.mapUrl);
    var mapLink = $('#map-link');
    if (mapLink) {
      mapLink.href = mapUrl;
      mapLink.setAttribute('aria-label', 'Открыть ' + (c.mapLabel || 'адрес') + ' в Яндекс Картах');
    }
    $$('[data-route-link]').forEach(function (el) { el.href = routeUrl; });

    // Соцсети: только MAX и VK
    var socialsHtml = (c.socials || []).filter(function (s) { return s.enabled !== false && (s.id === 'max' || s.id === 'vk'); }).map(function (s) {
      return '<a class="social-pill social-pill--' + esc(s.id) + '" href="' + esc(safeUrl(s.url)) + '" target="_blank" rel="noopener noreferrer" aria-label="' + esc(s.label || s.name) + '">' +
        '<svg class="icon" aria-hidden="true"><use href="#i-' + esc(s.id) + '"></use></svg><span>' + esc(s.name) + '</span></a>';
    }).join('');
    $$('[data-socials]').forEach(function (el) { el.innerHTML = socialsHtml; });

    // Год в футере
    var yearEl = $('#year');
    if (yearEl) yearEl.textContent = String(new Date().getFullYear());

    // Title/описание не трогаем — они статичны и уникальны для страницы.
  }

  function renderServices() {
    var grid = $('#services-grid');
    var list = activeServices();
    if (grid) {
      if (!list.length) {
        grid.innerHTML = '<div class="issues__empty">Список услуг пока пуст. Добавьте услуги в админ-панели.</div>';
      } else {
        grid.innerHTML = list.map(function (s) {
          return '<article class="issue-card reveal" data-service-card="' + esc(s.id) + '">' +
            '<div class="issue-card__media">' +
              '<img src="' + esc(s.image || 'assets/img/issue-jam.svg') + '" alt="' + esc(s.alt || s.name) + '" width="400" height="250" loading="lazy" decoding="async">' +
              '<span class="issue-card__badge">' + esc(priceLabel(s)) + '</span>' +
            '</div>' +
            '<div class="issue-card__body">' +
              '<h3 class="issue-card__title">' + esc(s.name) + '</h3>' +
              '<p class="issue-card__price">' + esc(priceLabel(s)) + '</p>' +
              '<p class="issue-card__text">' + esc(s.short || '') + '</p>' +
              '<button class="issue-card__link" type="button" data-calc-service="' + esc(s.id) + '">Рассчитать стоимость ' + icon('arrow-right') + '</button>' +
            '</div>' +
          '</article>';
        }).join('');
      }
    }

    var dialogList = $('#services-dialog-list');
    if (dialogList) {
      if (!list.length) {
        dialogList.innerHTML = '<div class="issues__empty">Пока нет опубликованных услуг.</div>';
      } else {
        dialogList.innerHTML = list.map(function (s) {
          return '<div class="service-row">' +
            '<div class="service-row__thumb"><img src="' + esc(s.image || 'assets/img/issue-jam.svg') + '" alt="" width="76" height="58" loading="lazy"></div>' +
            '<div class="service-row__body"><strong>' + esc(s.name) + '</strong><span>' + esc(s.description || s.short || '') + '</span></div>' +
            '<div class="service-row__side"><span class="service-row__price">' + esc(priceLabel(s)) + '</span>' +
            '<button class="btn btn--primary" type="button" data-calc-service="' + esc(s.id) + '">Рассчитать</button></div>' +
          '</div>';
        }).join('');
      }
    }
  }

  var PROCESS_ICONS = { phone: 'phone', search: 'search', wrench: 'wrench', check: 'check-circle' };

  function renderProcess() {
    var stepsEl = $('#process-steps');
    var items = data.process || [];
    if (stepsEl) {
      stepsEl.innerHTML = items.map(function (p, i) {
        return '<li class="step reveal">' +
          '<div class="step__top">' +
            '<span class="step__icon">' + icon(PROCESS_ICONS[p.icon] || 'check-circle') + '</span>' +
            '<span class="step__num">0' + (i + 1) + '</span>' +
          '</div>' +
          '<div class="step__content">' +
            '<h3>' + esc(p.title) + '</h3>' +
            '<p>' + esc(p.text) + '</p>' +
          '</div>' +
        '</li>';
      }).join('');
    }

    var dialogList = $('#process-dialog-list');
    if (dialogList) {
      dialogList.innerHTML = items.map(function (p, i) {
        return '<div class="process-detail">' +
          '<span class="process-detail__num">0' + (i + 1) + '</span>' +
          '<div><strong>' + esc(p.title) + '</strong><p>' + esc(p.description || p.text) + '</p></div>' +
        '</div>';
      }).join('');
    }
  }

  var TRUST_ICONS = { award: 'award', gear: 'gear', shield: 'shield', building: 'building' };

  function renderTrust() {
    var el = $('#trust-list');
    if (!el) return;
    el.innerHTML = (data.trust || []).map(function (t) {
      return '<li class="trust-item">' +
        '<span class="trust-item__icon">' + icon(TRUST_ICONS[t.icon] || 'award') + '</span>' +
        '<div><strong>' + esc(t.title) + '</strong><small>' + esc(t.text) + '</small></div>' +
      '</li>';
    }).join('');
  }

  function renderB2b() {
    var b = data.b2b || {};
    $$('[data-b2b]').forEach(function (el) {
      var key = el.getAttribute('data-b2b');
      if (b[key] !== undefined) el.textContent = b[key];
    });
    var list = $('#b2b-bullets');
    if (list) {
      list.innerHTML = (b.bullets || []).map(function (item) {
        return '<li>' + esc(item) + '</li>';
      }).join('');
    }
  }

  function starsHtml(rating) {
    var html = '';
    for (var i = 1; i <= 5; i++) {
      html += '<svg class="icon' + (i <= rating ? '' : ' is-off') + '" aria-hidden="true"><use href="#i-star"></use></svg>';
    }
    return html;
  }

  function renderReview(index, animate) {
    var reviews = data.reviews || [];
    var view = $('#review-view');
    var author = $('#review-author');
    var dots = $('#review-dots');
    var prev = $('[data-review-prev]');
    var next = $('[data-review-next]');
    var allBtn = $('[data-open-reviews]');
    if (!view || !author) return;

    if (!reviews.length) {
      view.innerHTML = '<div class="reviews-empty">Отзывов пока нет. Добавим реальные отзывы с Яндекс Карт и 2ГИС после запуска.</div>';
      author.innerHTML = '';
      if (dots) dots.innerHTML = '';
      if (prev) prev.disabled = true;
      if (next) next.disabled = true;
      if (allBtn) allBtn.hidden = true;
      return;
    }
    if (allBtn) allBtn.hidden = false;

    state.reviewIndex = ((index % reviews.length) + reviews.length) % reviews.length;
    var r = reviews[state.reviewIndex];

    if (animate && view.animate) {
      view.style.animation = 'none';
      void view.offsetWidth;
      view.style.animation = '';
    }

    view.innerHTML =
      '<svg class="review-quote__icon icon" aria-hidden="true"><use href="#i-quote"></use></svg>' +
      '<p class="review-quote__text">' + esc(r.text) + '</p>' +
      '<div class="review-quote__meta">' +
        '<span class="review-stars" aria-label="Оценка ' + esc(r.rating) + ' из 5">' + starsHtml(Number(r.rating) || 5) + '</span>' +
        '<span class="review-source">Демо-отзыв' + (r.source ? ' · ' + esc(r.source) : '') + '</span>' +
      '</div>';

    author.innerHTML =
      '<span class="review-author__avatar" aria-hidden="true">' + esc(r.initials || (r.name || 'Клиент').slice(0, 1)) + '</span>' +
      '<span><strong>' + esc(r.name) + '</strong><small>' + esc(r.role || 'Клиент') + '</small></span>';

    if (dots) {
      dots.innerHTML = reviews.map(function (item, i) {
        return '<button class="review-dot' + (i === state.reviewIndex ? ' is-active' : '') + '" type="button" data-review-dot="' + i + '" aria-label="Отзыв ' + (i + 1) + ': ' + esc(item.name) + '"' + (i === state.reviewIndex ? ' aria-current="true"' : '') + '></button>';
      }).join('');
    }
    if (prev) prev.disabled = reviews.length < 2;
    if (next) next.disabled = reviews.length < 2;
  }

  function renderReviewsDialog() {
    var el = $('#reviews-dialog-list');
    if (!el) return;
    var reviews = data.reviews || [];
    if (!reviews.length) {
      el.innerHTML = '<div class="issues__empty">Отзывов пока нет.</div>';
      return;
    }
    el.innerHTML = reviews.map(function (r) {
      return '<article class="review-detail">' +
        '<span class="review-detail__stars" aria-label="Оценка ' + esc(r.rating) + ' из 5">' + starsHtml(Number(r.rating) || 5) + '</span>' +
        '<p class="review-detail__text">' + esc(r.text) + '</p>' +
        '<div class="review-detail__author"><strong>' + esc(r.name) + '</strong><span>' + esc(r.role || 'Клиент') + '</span>' +
          (r.source ? '<span>· ' + esc(r.source) + '</span>' : '') +
        '</div>' +
      '</article>';
    }).join('');
  }

  function fillSelect(select, options, selectedValue) {
    if (!select) return;
    select.innerHTML = options.map(function (o) {
      var selected = String(o.value) === String(selectedValue) ? ' selected' : '';
      return '<option value="' + esc(o.value) + '"' + selected + '>' + esc(o.label) + '</option>';
    }).join('');
  }

  function renderCalculatorOptions() {
    var calc = data.calculator || {};
    var deviceSel = $('#calc-device');
    var brandSel = $('#calc-brand');
    var problemSel = $('#calc-problem');
    var locationSel = $('#calc-location');

    var prevDevice = deviceSel ? deviceSel.value : '';
    var prevBrand = brandSel ? brandSel.value : '';
    var prevProblem = problemSel ? problemSel.value : '';
    var prevLocation = locationSel ? locationSel.value : '';

    fillSelect(deviceSel, (calc.devices || []).map(function (d) { return { value: d.value, label: d.label }; }), prevDevice || 'printer');
    fillSelect(brandSel, (calc.brands || []).map(function (b) { return { value: b, label: b }; }), prevBrand || (calc.brands || [])[0]);
    fillSelect(locationSel, (calc.locations || []).map(function (l) { return { value: l.value, label: l.label }; }), prevLocation || 'office');

    if (problemSel) {
      var opts = [{ value: '', label: 'Выберите проблему' }].concat(activeServices().map(function (s) {
        return { value: s.id, label: s.name + ' — ' + priceLabel(s) };
      }));
      fillSelect(problemSel, opts, prevProblem);
    }
  }

  function updateJsonLd() {
    var holder = $('#structured-data');
    if (!holder) return;
    var c = data.contacts;
    var list = activeServices();
    var offers = list.map(function (s) {
      var offer = {
        '@type': 'Offer',
        itemOffered: {
          '@type': 'Service',
          name: s.name,
          description: s.description || s.short || ''
        },
        areaServed: { '@type': 'City', name: data.brand.city }
      };
      if (!s.priceOnRequest && s.priceFrom !== null && s.priceFrom !== undefined && !isNaN(Number(s.priceFrom))) {
        offer.priceSpecification = {
          '@type': 'PriceSpecification',
          minPrice: Number(s.priceFrom),
          priceCurrency: 'RUB'
        };
      }
      return offer;
    });

    var priced = list.filter(function (s) { return !s.priceOnRequest && s.priceFrom !== null && s.priceFrom !== undefined && !isNaN(Number(s.priceFrom)); });
    var minPrice = priced.length ? Math.min.apply(null, priced.map(function (s) { return Number(s.priceFrom); })) : null;

    var hoursMatch = String(c.hours || '').match(/(\d{1,2}):(\d{2})\D+(\d{1,2}):(\d{2})/);
    var opens = hoursMatch ? ('0' + hoursMatch[1]).slice(-2) + ':' + hoursMatch[2] : '09:00';
    var closes = hoursMatch ? ('0' + hoursMatch[3]).slice(-2) + ':' + hoursMatch[4] : '21:00';

    var ld = {
      '@context': 'https://schema.org',
      '@type': 'ProfessionalService',
      '@id': 'https://printservice-krd.ru/#organization',
      name: data.brand.name + ' — ' + data.brand.tagline,
      alternateName: data.brand.name,
      description: 'Ремонт принтеров и МФУ в Краснодаре: бесплатная диагностика, выезд мастера, гарантия до 12 месяцев.',
      url: 'https://printservice-krd.ru/',
      image: 'https://printservice-krd.ru/assets/img/og-cover.png',
      telephone: c.phone,
      email: c.email,
      priceRange: minPrice !== null ? 'от ' + PS.formatPrice(minPrice) + ' ' + currency() : 'по запросу',
      address: {
        '@type': 'PostalAddress',
        streetAddress: c.addressShort || c.address,
        addressLocality: data.brand.city,
        addressCountry: 'RU'
      },
      geo: {
        '@type': 'GeoCoordinates',
        latitude: c.geo && c.geo.lat,
        longitude: c.geo && c.geo.lng
      },
      areaServed: { '@type': 'City', name: data.brand.city },
      openingHoursSpecification: [{
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: parseOpeningDays(c.hours),
        opens: opens,
        closes: closes
      }],
      makesOffer: offers
    };
    holder.textContent = JSON.stringify(ld, null, 2).replace(/</g, '\\u003c');
  }

  var revealObserver = null;
  function setupReveal() {
    if (!('IntersectionObserver' in window)) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!revealObserver) {
      revealObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            revealObserver.unobserve(entry.target);
          }
        });
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
    }
  }

  function bindReveal(root) {
    if (!revealObserver) return;
    $$('.reveal:not(.is-visible)', root || document).forEach(function (el) {
      revealObserver.observe(el);
    });
  }

  function markRevealTargets() {
    setupReveal();
    if (!revealObserver) return;
    $$('.issues__intro, .process__intro, .process__photo, .trust-card, .b2b-card, .reviews-card, .contacts__intro, .contact-list, .map-card, .callback-card').forEach(function (el) {
      el.classList.add('reveal');
    });
    bindReveal(document);
  }

  function applyData(animate) {
    applyCommon();
    renderServices();
    renderProcess();
    renderTrust();
    renderB2b();
    renderReviewsDialog();
    renderCalculatorOptions();
    if (state.reviewIndex >= (data.reviews || []).length) state.reviewIndex = 0;
    renderReview(state.reviewIndex, !!animate);
    updateJsonLd();
    bindReveal(document);
    // Если открыт результат расчёта — обновим цену под актуальные данные
    var result = $('#calc-result');
    if (result && !result.hidden) refreshEstimate();
  }

  /* ------------------------------------------------------------------ */
  /* Калькулятор                                                         */
  /* ------------------------------------------------------------------ */

  var calcForm = $('#calc-form');
  var calcResult = $('#calc-result');
  var calcLeadForm = $('#calc-lead-form');
  var calcSuccess = $('#calc-success');

  function calcValues() {
    var deviceSel = $('#calc-device');
    var brandSel = $('#calc-brand');
    var problemSel = $('#calc-problem');
    var locationSel = $('#calc-location');
    var device = (data.calculator.devices || []).find(function (d) { return d.value === (deviceSel && deviceSel.value); });
    var location = (data.calculator.locations || []).find(function (l) { return l.value === (locationSel && locationSel.value); });
    return {
      device: device ? device.label : '',
      brand: brandSel ? brandSel.value : '',
      problemId: problemSel ? problemSel.value : '',
      location: location || null
    };
  }

  function refreshEstimate() {
    var v = calcValues();
    var service = findService(v.problemId);
    if (!service) return false;

    state.calcServiceId = service.id;
    $('#calc-price').textContent = priceLabel(service);
    $('#calc-result-meta').textContent = [service.name, v.device, v.brand].filter(Boolean).join(' · ');
    $('#calc-disclaimer').textContent = (data.calculator && data.calculator.disclaimer) || 'Расчёт предварительный. Точная стоимость — после бесплатной диагностики.';

    var locNote = $('#calc-location-note');
    if (locNote) {
      if (v.location && v.location.value === 'onsite') {
        locNote.textContent = (v.location.label || 'Выезд мастера') + (v.location.hint ? ' — ' + v.location.hint.replace(/^Стоимость выезда\s*/i, 'стоимость выезда ') : '');
        locNote.hidden = false;
      } else if (v.location && v.location.value === 'office') {
        locNote.textContent = 'Ремонт в сервисном центре: ' + (v.location.hint || 'диагностика бесплатно');
        locNote.hidden = false;
      } else {
        locNote.hidden = true;
      }
    }
    return true;
  }

  function resetCalcView(fullReset) {
    if (!calcForm || !calcResult) return;
    calcForm.hidden = false;
    calcResult.hidden = true;
    if (calcLeadForm) {
      calcLeadForm.hidden = false;
      calcLeadForm.reset();
      clearFieldError($('#calc-phone'));
      clearConsentError($('input[name="consent"]', calcLeadForm));
      setLeadError('');
    }
    if (calcSuccess) calcSuccess.hidden = true;
    if (fullReset) {
      var problemSel = $('#calc-problem');
      if (problemSel) problemSel.value = '';
      clearFieldError(problemSel);
      var problemError = $('#calc-problem-error');
      if (problemError) problemError.hidden = true;
    }
    state.calcServiceId = null;
  }

  function clearFieldError(input) {
    if (!input) return;
    input.classList.remove('is-invalid');
    input.removeAttribute('aria-invalid');
  }

  function markFieldError(input) {
    if (!input) return;
    input.classList.add('is-invalid');
    input.setAttribute('aria-invalid', 'true');
  }

  function clearConsentError(checkbox) {
    if (checkbox) checkbox.classList.remove('is-invalid');
  }

  function setLeadError(message) {
    var el = $('#calc-lead-error');
    if (!el) return;
    if (message) {
      el.textContent = message;
      el.hidden = false;
    } else {
      el.textContent = '';
      el.hidden = true;
    }
  }

  if (calcForm) {
    calcForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var problemSel = $('#calc-problem');
      var errorEl = $('#calc-problem-error');
      if (!problemSel.value || !findService(problemSel.value)) {
        markFieldError(problemSel);
        if (errorEl) errorEl.hidden = false;
        problemSel.focus();
        return;
      }
      clearFieldError(problemSel);
      if (errorEl) errorEl.hidden = true;

      if (!refreshEstimate()) return;

      calcForm.hidden = true;
      calcResult.hidden = false;
      // Сброс формы заявки к исходному состоянию
      if (calcLeadForm) {
        calcLeadForm.hidden = false;
        calcLeadForm.reset();
        clearFieldError($('#calc-phone'));
        clearConsentError($('input[name="consent"]', calcLeadForm));
        setLeadError('');
      }
      if (calcSuccess) calcSuccess.hidden = true;

      var priceEl = $('#calc-price');
      if (priceEl) {
        priceEl.setAttribute('tabindex', '-1');
        priceEl.focus({ preventScroll: true });
      }
    });

    var problemSelect = $('#calc-problem');
    if (problemSelect) {
      problemSelect.addEventListener('change', function () {
        if (problemSelect.value) {
          clearFieldError(problemSelect);
          var errorEl = $('#calc-problem-error');
          if (errorEl) errorEl.hidden = true;
        }
      });
    }
  }

  if (calcLeadForm) {
    calcLeadForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var phoneInput = $('#calc-phone');
      var consent = $('input[name="consent"]', calcLeadForm);
      var phone = PS.normalizeRuPhone(phoneInput.value);
      clearFieldError(phoneInput);
      clearConsentError(consent);
      setLeadError('');

      if (!phone) {
        markFieldError(phoneInput);
        if (consent && !consent.checked) consent.classList.add('is-invalid');
        setLeadError('Укажите телефон в формате +7 (999) 123-45-67 и отметьте согласие на обработку данных.');
        phoneInput.focus();
        return;
      }
      if (!consent || !consent.checked) {
        if (consent) consent.classList.add('is-invalid');
        setLeadError('Отметьте согласие на обработку персональных данных — без него мы не можем принять заявку.');
        if (consent) consent.focus();
        return;
      }

      var v = calcValues();
      var service = findService(v.problemId);
      var fresh = PS.loadData();
      var res = PS.addLead(fresh, {
        name: '',
        phone: phone,
        type: 'calculator',
        source: 'Калькулятор',
        serviceId: service ? service.id : '',
        serviceName: service ? service.name : '',
        device: v.device,
        brand: v.brand,
        location: v.location ? v.location.label : '',
        comment: '',
        page: location.pathname,
        consent: {
          given: true,
          at: new Date().toISOString(),
          version: 'demo-1'
        }
      });
      data = res.data;

      calcLeadForm.hidden = true;
      if (calcSuccess) {
        calcSuccess.hidden = false;
        var strong = calcSuccess.querySelector('strong');
        if (strong) {
          strong.setAttribute('tabindex', '-1');
          strong.focus({ preventScroll: true });
        }
      }
      toast('Заявка сохранена в демо-режиме и появилась в админ-панели.');
    });

    var calcPhone = $('#calc-phone');
    if (calcPhone) attachPhoneMask(calcPhone);
  }

  document.addEventListener('click', function (event) {
    var resetBtn = event.target.closest('[data-calc-reset]');
    if (resetBtn) {
      var isNew = /новый расчёт/i.test(resetBtn.textContent || '');
      resetCalcView(isNew);
      var target = $('#calc-problem');
      if (target) target.focus({ preventScroll: true });
      return;
    }

    var serviceBtn = event.target.closest('[data-calc-service]');
    if (serviceBtn) {
      var id = serviceBtn.getAttribute('data-calc-service');
      var service = findService(id);
      if (!service || service.active === false) {
        toast('Эта услуга сейчас скрыта в админ-панели.', 'error');
        return;
      }
      var openDialogEl = serviceBtn.closest('dialog');
      if (openDialogEl) openDialogEl.close();

      resetCalcView(false);
      var problemSel = $('#calc-problem');
      if (problemSel) {
        problemSel.value = service.id;
        clearFieldError(problemSel);
        var problemError = $('#calc-problem-error');
        if (problemError) problemError.hidden = true;
      }

      var card = $('#calculator');
      if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        card.classList.remove('is-pulsing');
        void card.offsetWidth;
        card.classList.add('is-pulsing');
        setTimeout(function () { card.classList.remove('is-pulsing'); }, 1200);
      }
      var submitBtn = $('.calc-form__submit');
      if (submitBtn) {
        setTimeout(function () { submitBtn.focus({ preventScroll: true }); }, 350);
      }
      toast('Услуга «' + service.name + '» выбрана в калькуляторе. Нажмите «Узнать стоимость».');
      return;
    }

    if (event.target.closest('[data-scroll-calc]')) {
      var calc = $('#calculator');
      if (calc) {
        calc.scrollIntoView({ behavior: 'smooth', block: 'center' });
        var submit = $('.calc-form__submit');
        if (submit && calcForm && !calcForm.hidden) {
          setTimeout(function () { submit.focus({ preventScroll: true }); }, 420);
        }
      }
    }
  });

  /* ------------------------------------------------------------------ */
  /* Маска телефона                                                      */
  /* ------------------------------------------------------------------ */
  function attachPhoneMask(input) {
    if (!input || input.dataset.maskAttached) return;
    input.dataset.maskAttached = '1';
    input.setAttribute('maxlength', '18');
    input.addEventListener('input', function () {
      var digits = PS.digitsOnly(input.value);
      if (!digits || (digits === '7' && input.value.length <= 4)) {
        input.value = '';
        return;
      }
      input.value = PS.formatPhoneInput(input.value);
      clearFieldError(input);
    });
    input.addEventListener('focus', function () {
      if (!input.value) input.value = '+7 (';
    });
    input.addEventListener('blur', function () {
      if (input.value === '+7 (' || input.value === '+7') input.value = '';
    });
  }
  $$('input[type="tel"]').forEach(attachPhoneMask);

  /* ------------------------------------------------------------------ */
  /* Отзывы                                                              */
  /* ------------------------------------------------------------------ */
  document.addEventListener('click', function (event) {
    var prev = event.target.closest('[data-review-prev]');
    var next = event.target.closest('[data-review-next]');
    var dot = event.target.closest('[data-review-dot]');
    if (prev) { renderReview(state.reviewIndex - 1, true); return; }
    if (next) { renderReview(state.reviewIndex + 1, true); return; }
    if (dot) { renderReview(Number(dot.getAttribute('data-review-dot')) || 0, true); }
  });

  var reviewsCard = $('.reviews-card');
  if (reviewsCard) {
    var touchStart = null;
    reviewsCard.addEventListener('pointerdown', function (event) {
      if (event.target.closest('button, a')) return;
      touchStart = { x: event.clientX, y: event.clientY, id: event.pointerId };
    });
    reviewsCard.addEventListener('pointerup', function (event) {
      if (!touchStart || event.pointerId !== touchStart.id) return;
      var dx = event.clientX - touchStart.x;
      var dy = event.clientY - touchStart.y;
      touchStart = null;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        renderReview(state.reviewIndex + (dx < 0 ? 1 : -1), true);
      }
    });
    reviewsCard.addEventListener('pointercancel', function () { touchStart = null; });
    reviewsCard.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowLeft') { renderReview(state.reviewIndex - 1, true); }
      if (event.key === 'ArrowRight') { renderReview(state.reviewIndex + 1, true); }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Мобильное меню                                                      */
  /* ------------------------------------------------------------------ */
  var menu = $('#mobile-menu');
  var menuBackdrop = $('.menu-backdrop');
  var burger = $('[data-menu-open]');

  function openMenu() {
    if (!menu) return;
    menu.classList.add('is-open');
    if (menuBackdrop) menuBackdrop.classList.add('is-open');
    menu.setAttribute('aria-hidden', 'false');
    document.body.classList.add('menu-open');
    if (burger) burger.setAttribute('aria-expanded', 'true');
    var closeBtn = $('[data-menu-close].icon-btn', menu);
    if (closeBtn) setTimeout(function () { closeBtn.focus(); }, 60);
  }

  function closeMenu(returnFocus) {
    if (!menu) return;
    menu.classList.remove('is-open');
    if (menuBackdrop) menuBackdrop.classList.remove('is-open');
    menu.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('menu-open');
    if (burger) {
      burger.setAttribute('aria-expanded', 'false');
      if (returnFocus) burger.focus();
    }
  }

  if (burger) burger.addEventListener('click', openMenu);
  document.addEventListener('click', function (event) {
    if (event.target.closest('[data-menu-close]')) { closeMenu(true); return; }
    if (event.target.closest('[data-menu-link]') && menu && menu.classList.contains('is-open')) {
      var href = event.target.closest('a') && event.target.closest('a').getAttribute('href');
      closeMenu(false);
      if (href && href.charAt(0) === '#') {
        var target = document.querySelector(href);
        if (target) {
          event.preventDefault();
          setTimeout(function () { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); history.replaceState(null, '', href); }, 180);
        }
      }
    }
  });

  /* ------------------------------------------------------------------ */
  /* Диалоги                                                             */
  /* ------------------------------------------------------------------ */
  var callbackDialog = $('#callback-dialog');
  var callbackWrap = $('#callback-form-wrap');
  var callbackSuccess = $('#callback-success');
  var callbackForm = $('#callback-form');

  function openDialog(dialog) {
    if (!dialog) return;
    $$('dialog[open]').forEach(function (d) { if (d !== dialog) d.close(); });
    if (!dialog.open) dialog.showModal();
  }

  function openCallback(source) {
    if (!callbackDialog) return;
    if (callbackForm) {
      callbackForm.reset();
      clearFieldError($('#callback-phone'));
      var consent = $('input[name="consent"]', callbackForm);
      clearConsentError(consent);
      var err = $('#callback-error');
      if (err) { err.textContent = ''; err.hidden = true; }
      var srcInput = $('input[name="source"]', callbackForm);
      if (srcInput) srcInput.value = source || 'Заказать звонок';
    }
    if (callbackWrap) callbackWrap.hidden = false;
    if (callbackSuccess) callbackSuccess.hidden = true;
    openDialog(callbackDialog);
    setTimeout(function () {
      var phone = $('#callback-phone');
      if (phone) phone.focus({ preventScroll: true });
    }, 80);
  }

  document.addEventListener('click', function (event) {
    var opener = event.target.closest('[data-open-callback]');
    if (opener) {
      event.preventDefault();
      openCallback(opener.getAttribute('data-source') || 'Заказать звонок');
      return;
    }

    if (event.target.closest('[data-open-services]')) {
      openDialog($('#services-dialog'));
      return;
    }
    if (event.target.closest('[data-open-process]')) {
      openDialog($('#process-dialog'));
      return;
    }
    if (event.target.closest('[data-open-reviews]')) {
      openDialog($('#reviews-dialog'));
      return;
    }

    var closer = event.target.closest('[data-dialog-close]');
    if (closer) {
      var dlg = closer.closest('dialog');
      if (dlg) dlg.close();
    }
  });

  $$('dialog').forEach(function (dialog) {
    // Клик по подложке
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog) dialog.close();
    });
    // Закрытие по Esc — возвращаем фокус
    dialog.addEventListener('close', function () {
      if (dialog === callbackDialog) {
        // Сброс на форму при следующем открытии произойдёт в openCallback
      }
    });
  });

  if (callbackForm) {
    callbackForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var nameInput = $('#callback-name');
      var phoneInput = $('#callback-phone');
      var commentInput = $('#callback-comment');
      var consent = $('input[name="consent"]', callbackForm);
      var errorEl = $('#callback-error');
      var phone = PS.normalizeRuPhone(phoneInput.value);

      clearFieldError(phoneInput);
      clearConsentError(consent);
      if (errorEl) { errorEl.textContent = ''; errorEl.hidden = true; }

      if (!phone) {
        markFieldError(phoneInput);
        if (consent && !consent.checked) consent.classList.add('is-invalid');
        if (errorEl) {
          errorEl.textContent = 'Укажите телефон в формате +7 (999) 123-45-67 и отметьте согласие на обработку данных.';
          errorEl.hidden = false;
        }
        phoneInput.focus();
        return;
      }
      if (!consent || !consent.checked) {
        if (consent) consent.classList.add('is-invalid');
        if (errorEl) {
          errorEl.textContent = 'Отметьте согласие на обработку персональных данных — без него мы не можем принять заявку.';
          errorEl.hidden = false;
        }
        if (consent) consent.focus();
        return;
      }

      var fresh = PS.loadData();
      var res = PS.addLead(fresh, {
        name: (nameInput.value || '').trim().slice(0, 60),
        phone: phone,
        type: 'callback',
        source: (callbackForm.elements.source && callbackForm.elements.source.value) || 'Заказать звонок',
        comment: (commentInput.value || '').trim().slice(0, 300),
        page: location.pathname,
        consent: {
          given: true,
          at: new Date().toISOString(),
          version: 'demo-1'
        }
      });
      data = res.data;

      if (callbackWrap) callbackWrap.hidden = true;
      if (callbackSuccess) {
        callbackSuccess.hidden = false;
        var title = callbackSuccess.querySelector('h2');
        if (title) { title.setAttribute('tabindex', '-1'); title.focus({ preventScroll: true }); }
      }
      toast('Заявка сохранена в демо-режиме и появилась в админ-панели.');
    });

    var cbConsent = $('input[name="consent"]', callbackForm);
    if (cbConsent) cbConsent.addEventListener('change', function () { clearConsentError(cbConsent); });
  }
  if (calcLeadForm) {
    var calcConsent = $('input[name="consent"]', calcLeadForm);
    if (calcConsent) calcConsent.addEventListener('change', function () { clearConsentError(calcConsent); });
  }

  /* ------------------------------------------------------------------ */
  /* Шапка при скролле                                                   */
  /* ------------------------------------------------------------------ */
  var header = $('.site-header');
  function onScroll() {
    if (!header) return;
    header.classList.toggle('is-scrolled', window.scrollY > 8);
  }
  window.addEventListener('scroll', onScroll, { passive: true });

  /* ------------------------------------------------------------------ */
  /* Синхронизация между вкладками                                       */
  /* ------------------------------------------------------------------ */
  window.addEventListener('storage', function (event) {
    if (event.key !== PS.KEY) return;
    data = PS.loadData();
    applyData(false);
    toast('Данные обновлены из админ-панели.');
  });

  /* ------------------------------------------------------------------ */
  /* Старт                                                               */
  /* ------------------------------------------------------------------ */
  applyData(false);
  markRevealTargets();
  onScroll();

  window.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && menu && menu.classList.contains('is-open')) closeMenu(true);
  });
})();

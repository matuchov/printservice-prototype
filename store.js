/*
 * PrintService — общий слой данных для лендинга и демо-админки.
 * Прототип: localStorage вместо API. Все изменения на сайте и в админке идут через PS.*
 */
(function () {
  'use strict';

  var KEY = 'printservice_data_v1';
  var listeners = [];

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function getDefault() {
    return clone(window.PRINTSERVICE_DEFAULT_DATA);
  }

  function mergeData(raw) {
    var base = getDefault();
    if (!raw || typeof raw !== 'object') return base;

    var out = Object.assign({}, base, raw);
    out.meta = Object.assign({}, base.meta, raw.meta || {});
    out.brand = Object.assign({}, base.brand, raw.brand || {});
    out.contacts = Object.assign({}, base.contacts, raw.contacts || {});
    out.contacts.legal = Object.assign({}, base.contacts.legal, (raw.contacts && raw.contacts.legal) || {});

    if (raw.contacts && Array.isArray(raw.contacts.socials)) {
      out.contacts.socials = raw.contacts.socials
        .filter(function (s) { return s && (s.id === 'max' || s.id === 'vk'); })
        .map(function (s) {
          var fallback = base.contacts.socials.find(function (b) { return b.id === s.id; }) || {};
          return Object.assign({}, fallback, s);
        });
      // гарантируем, что оба разрешённых канала присутствуют
      base.contacts.socials.forEach(function (b) {
        if (!out.contacts.socials.some(function (s) { return s.id === b.id; })) {
          out.contacts.socials.push(b);
        }
      });
    }

    out.calculator = Object.assign({}, base.calculator, raw.calculator || {});
    out.notification = Object.assign({}, base.notification, raw.notification || {});
    out.b2b = Object.assign({}, base.b2b, raw.b2b || {});

    if (Array.isArray(raw.services) && raw.services.length) {
      out.services = raw.services.map(function (s) {
        return Object.assign({}, s, {
          priceFrom: s.priceFrom === null || s.priceFrom === undefined || s.priceFrom === '' ? null : Number(s.priceFrom),
          priceOnRequest: !!s.priceOnRequest,
          active: s.active !== false
        });
      });
    }
    if (Array.isArray(raw.process)) out.process = raw.process;
    if (Array.isArray(raw.trust)) out.trust = raw.trust;
    if (Array.isArray(raw.reviews)) out.reviews = raw.reviews;
    if (Array.isArray(raw.leads)) out.leads = raw.leads;
    if (Array.isArray(raw.audit)) out.audit = raw.audit;
    return out;
  }

  function loadData() {
    try {
      var raw = window.localStorage.getItem(KEY);
      if (!raw) return getDefault();
      return mergeData(JSON.parse(raw));
    } catch (err) {
      return getDefault();
    }
  }

  function notify(data) {
    listeners.forEach(function (fn) {
      try { fn(data); } catch (err) { console.error(err); }
    });
    window.dispatchEvent(new CustomEvent('ps:datachange', { detail: data }));
  }

  function persist(data) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(data));
    } catch (err) {
      console.warn('Не удалось сохранить данные в localStorage', err);
    }
  }

  function saveData(data, options) {
    options = options || {};
    var next = clone(data);
    next.meta = Object.assign({}, next.meta, {
      updatedAt: new Date().toISOString()
    });
    if (options.touchPrices) next.meta.pricesUpdatedAt = next.meta.updatedAt;
    persist(next);
    notify(next);
    return next;
  }

  function addLead(data, lead) {
    var next = clone(data);
    next.leads = Array.isArray(next.leads) ? next.leads : [];
    var item = Object.assign({
      id: uid('lead'),
      createdAt: new Date().toISOString(),
      status: 'new',
      demo: false
    }, lead);
    next.leads.unshift(item);
    persist(next);
    notify(next);
    return { data: next, lead: item };
  }

  function updateLeadStatus(data, leadId, status) {
    var next = clone(data);
    var lead = (next.leads || []).find(function (l) { return l.id === leadId; });
    if (lead) lead.status = status;
    next.meta.updatedAt = new Date().toISOString();
    persist(next);
    notify(next);
    return next;
  }

  function addAudit(data, action, detail, actor) {
    if (!data.audit) data.audit = [];
    data.audit.unshift({
      id: uid('audit'),
      at: new Date().toISOString(),
      actor: actor || 'Владелец',
      action: action,
      detail: detail || ''
    });
    if (data.audit.length > 40) data.audit.length = 40;
    return data;
  }

  function resetData() {
    try { window.localStorage.removeItem(KEY); } catch (err) { /* noop */ }
    var data = getDefault();
    notify(data);
    return data;
  }

  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function digitsOnly(value) {
    return String(value || '').replace(/\D/g, '');
  }

  function normalizeRuPhone(value) {
    var d = digitsOnly(value);
    if (d.length === 10 && d[0] === '9') d = '7' + d;
    if (d.length === 11 && d[0] === '8') d = '7' + d.slice(1);
    if (d.length === 11 && d[0] === '7') return '+' + d;
    return null;
  }

  function formatPhoneInput(value) {
    var d = digitsOnly(value);
    if (!d) return '';
    if (d[0] === '8') d = '7' + d.slice(1);
    if (d[0] !== '7') d = '7' + d;
    d = d.slice(0, 11);
    var res = '+7';
    if (d.length > 1) res += ' (' + d.slice(1, 4);
    if (d.length >= 5) res += ') ' + d.slice(4, 7);
    if (d.length >= 8) res += '-' + d.slice(7, 9);
    if (d.length >= 10) res += '-' + d.slice(9, 11);
    return res;
  }

  function isValidRuPhone(value) {
    return !!normalizeRuPhone(value);
  }

  function formatPrice(value) {
    var num = Number(value);
    if (!isFinite(num)) return '0';
    return num.toLocaleString('ru-RU');
  }

  function formatDateTime(iso, style) {
    var date = iso ? new Date(iso) : new Date();
    if (isNaN(date.getTime())) return '—';
    if (style === 'short') {
      return date.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    }
    if (style === 'date') {
      return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
    }
    if (style === 'time') {
      return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    }
    return date.toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  }

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isValidUrl(value) {
    if (!value) return false;
    try {
      var url = new URL(value);
      return url.protocol === 'https:';
    } catch (err) {
      return false;
    }
  }

  function subscribe(fn) {
    listeners.push(fn);
    return function () {
      listeners = listeners.filter(function (item) { return item !== fn; });
    };
  }

  window.PS = {
    KEY: KEY,
    clone: clone,
    getDefault: getDefault,
    loadData: loadData,
    saveData: saveData,
    addLead: addLead,
    updateLeadStatus: updateLeadStatus,
    addAudit: addAudit,
    resetData: resetData,
    persist: persist,
    uid: uid,
    digitsOnly: digitsOnly,
    normalizeRuPhone: normalizeRuPhone,
    formatPhoneInput: formatPhoneInput,
    isValidRuPhone: isValidRuPhone,
    formatPrice: formatPrice,
    formatDateTime: formatDateTime,
    escapeHtml: escapeHtml,
    isValidUrl: isValidUrl,
    subscribe: subscribe
  };
})();

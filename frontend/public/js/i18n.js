'use strict';

/**
 * Клієнтська локалізація «Бункера»: uk (за замовчуванням), en, de.
 *
 * Можливості:
 *  - тексти у /locales/<lang>.json з однаковим набором ключів;
 *  - t(key, params) — підстановка {param}, множина та вибір у стилі ICU:
 *      "{count, plural, one {# гравець} few {# гравці} many {# гравців} other {# гравця}}"
 *      "{count, plural, =0 {нікого} other {# осіб}}", "{gender, select, male {…} female {…} other {…}}";
 *  - параметр може бути:
 *      рядком / числом / Date (числа та дати форматуються під мову),
 *      масивом (з'єднується через Intl.ListFormat),
 *      ключем перекладу { key: 'attributes.profession', params: {…} } або { t: 'attributes.profession' },
 *      локалізованим об'єктом { uk, en, de } (наприклад, знімок картки з БД);
 *  - HTML: data-i18n="key" (textContent), data-i18n-params='{"n":1}',
 *    data-i18n-<attr>="key" (placeholder, title, aria-label, alt, value тощо);
 *  - автопідстановка: нові елементи з data-i18n, додані у DOM пізніше, перекладаються самі (MutationObserver);
 *  - миттєве перемикання мови без перезавантаження: кнопки [data-lang="uk|en|de"] або <select data-lang-select>;
 *  - синхронізація: localStorage (між вкладками теж) і профіль користувача (PATCH /api/auth/me { locale });
 *  - ігровий контент з БД: localize(entity, 'name') → entity.name_<locale> з відкатом на uk;
 *  - системні повідомлення чату: formatChatMessage({ type, content, metadata: { key, params } }).
 *
 * Події: window 'i18n:change' (detail: { locale, previous }), 'i18n:profile-sync-error' (detail: { locale, error }).
 */
(function initI18n(global) {
  const document = global.document;
  const SUPPORTED = Object.freeze(['uk', 'en', 'de']);
  const DEFAULT = 'uk';
  const STORAGE_KEY = 'bunker.locale';
  const INTL_LOCALES = Object.freeze({ uk: 'uk-UA', en: 'en-GB', de: 'de-DE' });
  const OBSERVED_ATTRIBUTES = Object.freeze([
    'data-i18n',
    'data-i18n-params',
    'data-i18n-placeholder',
    'data-i18n-title',
    'data-i18n-aria-label',
    'data-i18n-alt',
    'data-i18n-value',
    'data-i18n-content',
    'data-i18n-label',
  ]);

  const config = {
    basePath: '/locales/',
    profileEndpoint: '/api/auth/me',
    tokenStorageKey: 'bunker.token',
    /** Повертає JWT або null. Модуль api може підмінити через configure({ getToken }). */
    getToken() {
      try {
        return global.localStorage.getItem(config.tokenStorageKey);
      } catch (err) {
        return null;
      }
    },
    /**
     * Збереження мови в профілі. За замовчуванням — PATCH /api/auth/me.
     * Модуль api може передати власну функцію configure({ saveProfileLocale: (locale) => api.patch(...) }).
     */
    saveProfileLocale: null,
    debug: false,
  };

  const dictionaries = {};
  const loading = {};
  const listeners = new Set();
  const warnedKeys = new Set();
  const pluralRulesCache = {};
  let current = DEFAULT;
  let switchSeq = 0;
  let observer = null;
  /** Мову змінено вручну, коли користувач ще не увійшов: після входу цей вибір має перевагу над профілем. */
  let pendingGuestChoice = false;

  // ---------------------------------------------------------------- utils

  function normalize(locale) {
    if (typeof locale !== 'string') return null;
    const short = locale.trim().slice(0, 2).toLowerCase();
    return SUPPORTED.includes(short) ? short : null;
  }

  function lookup(dict, key) {
    if (!dict || typeof key !== 'string' || key === '') return undefined;
    if (Object.prototype.hasOwnProperty.call(dict, key) && typeof dict[key] === 'string') return dict[key];
    return key.split('.').reduce(
      (node, part) => (node && typeof node === 'object' && Object.prototype.hasOwnProperty.call(node, part) ? node[part] : undefined),
      dict
    );
  }

  function readStorage() {
    try {
      return global.localStorage.getItem(STORAGE_KEY);
    } catch (err) {
      return null;
    }
  }

  function writeStorage(locale) {
    try {
      global.localStorage.setItem(STORAGE_KEY, locale);
    } catch (err) {
      // localStorage недоступний (приватний режим або заборона) — мова діє до перезавантаження сторінки
    }
  }

  function intlLocale(locale = current) {
    return INTL_LOCALES[locale] || INTL_LOCALES[DEFAULT];
  }

  function pluralCategory(count, locale = current) {
    const loc = intlLocale(locale);
    if (!pluralRulesCache[loc]) pluralRulesCache[loc] = new Intl.PluralRules(loc);
    return pluralRulesCache[loc].select(count);
  }

  function isLocalizedObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value) && SUPPORTED.some((loc) => typeof value[loc] === 'string');
  }

  // ---------------------------------------------------------------- formatting

  function formatNumber(value, options) {
    const num = Number(value);
    if (!Number.isFinite(num)) return String(value);
    return new Intl.NumberFormat(intlLocale(), options).format(num);
  }

  function formatDate(value, options = { dateStyle: 'medium', timeStyle: 'short' }) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat(intlLocale(), options).format(date);
  }

  function formatTime(value) {
    return formatDate(value, { hour: '2-digit', minute: '2-digit' });
  }

  function formatList(items, type = 'conjunction') {
    const list = (items || []).map((item) => resolveParam(item));
    if (typeof Intl.ListFormat === 'function') {
      return new Intl.ListFormat(intlLocale(), { style: 'long', type }).format(list);
    }
    return list.join(', ');
  }

  /** Зворотний відлік таймера: 75 → "1:15", 3725 → "1:02:05". */
  function formatCountdown(totalSeconds) {
    const total = Math.max(0, Math.ceil(Number(totalSeconds) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  }

  /** Тривалість словами: 90 → "1 хвилина 30 секунд". */
  function formatDuration(totalSeconds) {
    const total = Math.max(0, Math.round(Number(totalSeconds) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const parts = [];
    if (h) parts.push(t('time.hours', { count: h }));
    if (m) parts.push(t('time.minutes', { count: m }));
    if (s || parts.length === 0) parts.push(t('time.seconds', { count: s }));
    return parts.join(' ');
  }

  function formatRelative(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const diffSeconds = Math.round((date.getTime() - Date.now()) / 1000);
    if (Math.abs(diffSeconds) < 30) return t('time.just_now');
    const rtf = new Intl.RelativeTimeFormat(intlLocale(), { numeric: 'auto' });
    const units = [
      ['day', 86400],
      ['hour', 3600],
      ['minute', 60],
      ['second', 1],
    ];
    for (const [unit, size] of units) {
      if (Math.abs(diffSeconds) >= size || unit === 'second') return rtf.format(Math.round(diffSeconds / size), unit);
    }
    return '';
  }

  /** Перетворює параметр на рядок поточною мовою. */
  function resolveParam(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'number') return formatNumber(value);
    if (typeof value === 'string') return value;
    if (typeof value === 'boolean') return t(value ? 'common.yes' : 'common.no');
    if (value instanceof Date) return formatDate(value);
    if (Array.isArray(value)) return formatList(value);
    if (typeof value === 'object') {
      if (typeof value.key === 'string') return t(value.key, value.params || {});
      if (typeof value.t === 'string') return t(value.t, value.params || {});
      if (isLocalizedObject(value)) return localize(value);
    }
    return String(value);
  }

  // ---------------------------------------------------------------- ICU-lite message format

  /** Знаходить індекс закривної дужки для відкривної на позиції start. */
  function findClosing(str, start) {
    let depth = 0;
    for (let i = start; i < str.length; i += 1) {
      if (str[i] === '{') depth += 1;
      else if (str[i] === '}') {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
    return -1;
  }

  /** Розбирає "one {…} few {…} other {…}" у мапу селектор → повідомлення. */
  function parseOptions(body) {
    const options = {};
    let i = 0;
    while (i < body.length) {
      while (i < body.length && /\s/.test(body[i])) i += 1;
      if (i >= body.length) break;
      let selector = '';
      while (i < body.length && !/[\s{]/.test(body[i])) {
        selector += body[i];
        i += 1;
      }
      while (i < body.length && /\s/.test(body[i])) i += 1;
      if (body[i] !== '{') break;
      const end = findClosing(body, i);
      if (end === -1) break;
      options[selector] = body.slice(i + 1, end);
      i = end + 1;
    }
    return options;
  }

  /** Замінює # на число лише на верхньому рівні гілки (вкладені plural мають власний #). */
  function replaceHash(message, formatted) {
    let depth = 0;
    let out = '';
    for (const ch of message) {
      if (ch === '{') depth += 1;
      if (ch === '}') depth -= 1;
      out += ch === '#' && depth === 0 ? formatted : ch;
    }
    return out;
  }

  function formatMessage(template, params) {
    if (typeof template !== 'string' || template.indexOf('{') === -1) return template;
    let out = '';
    let i = 0;
    while (i < template.length) {
      const open = template.indexOf('{', i);
      if (open === -1) {
        out += template.slice(i);
        break;
      }
      out += template.slice(i, open);
      const close = findClosing(template, open);
      if (close === -1) {
        out += template.slice(open);
        break;
      }
      const inner = template.slice(open + 1, close);
      const complex = /^\s*(\w+)\s*,\s*(plural|select)\s*,([\s\S]*)$/.exec(inner);
      if (complex) {
        const [, name, kind, body] = complex;
        const options = parseOptions(body);
        const raw = params[name];
        let chosen;
        if (kind === 'plural') {
          const num = Number(raw);
          const value = Number.isFinite(num) ? num : 0;
          chosen = options[`=${value}`] ?? options[pluralCategory(value)] ?? options.other ?? '';
          chosen = replaceHash(chosen, formatNumber(value));
        } else {
          const key = raw === null || raw === undefined ? 'other' : String(raw);
          chosen = options[key] ?? options.other ?? '';
        }
        out += formatMessage(chosen, params);
      } else {
        const name = inner.trim();
        if (/^\w+$/.test(name) && Object.prototype.hasOwnProperty.call(params, name)) out += resolveParam(params[name]);
        else out += template.slice(open, close + 1);
      }
      i = close + 1;
    }
    return out;
  }

  // ---------------------------------------------------------------- t()

  function has(key, locale = current) {
    return typeof lookup(dictionaries[locale], key) === 'string';
  }

  /**
   * Переклад ключа поточною мовою з відкатом на uk.
   * params.default — текст, якщо ключа немає в жодному словнику (інакше повертається сам ключ).
   */
  function t(key, params = {}) {
    if (typeof key !== 'string' || key === '') return '';
    const safeParams = params && typeof params === 'object' ? params : {};
    let template = lookup(dictionaries[current], key);
    if (typeof template !== 'string') template = lookup(dictionaries[DEFAULT], key);
    if (typeof template !== 'string') {
      if (config.debug && !warnedKeys.has(key) && Object.keys(dictionaries).length) {
        warnedKeys.add(key);
        global.console.warn(`[i18n] missing key "${key}"`);
      }
      return typeof safeParams.default === 'string' ? safeParams.default : key;
    }
    return formatMessage(template, safeParams);
  }

  /**
   * Текст ігрового контенту з БД поточною мовою.
   *  localize(card, 'name') → card.name_de || card.name.de || card.name_uk …
   *  localize({ uk, en, de }) → значення для поточної мови.
   */
  function localize(entity, field) {
    if (entity === null || entity === undefined) return '';
    if (typeof entity === 'string') return entity;
    const order = [current, DEFAULT, ...SUPPORTED.filter((loc) => loc !== current && loc !== DEFAULT)];
    if (!field) {
      for (const loc of order) if (typeof entity[loc] === 'string' && entity[loc] !== '') return entity[loc];
      return '';
    }
    for (const loc of order) {
      const flat = entity[`${field}_${loc}`];
      if (typeof flat === 'string' && flat !== '') return flat;
    }
    const nested = entity[field];
    if (isLocalizedObject(nested)) return localize(nested);
    return typeof nested === 'string' ? nested : '';
  }

  /** Текст повідомлення чату: гравцеві — як є, системному/події/голосуванню — переклад ключа з параметрами. */
  function formatChatMessage(message) {
    if (!message) return '';
    if (!message.type || message.type === 'chat') return message.content || '';
    const meta = message.metadata || {};
    const key = typeof meta.key === 'string' ? meta.key : message.content;
    const params = meta.params && typeof meta.params === 'object' ? meta.params : meta;
    return t(key, params);
  }

  /**
   * Текст помилки API або Socket.IO ack.
   * Приймає { success:false, error:{ code, details } }, { code }, Error з полем code або рядок-ключ.
   */
  function errorMessage(error) {
    let code = null;
    let details = {};
    if (typeof error === 'string') code = error;
    else if (error && typeof error === 'object') {
      if (typeof error.error === 'string') code = error.error;
      const payload = error.error && typeof error.error === 'object' ? error.error : error;
      if (!code && typeof payload.code === 'string') code = payload.code;
      if (Array.isArray(payload.details)) {
        // Помилки валідації: details = [{ field, code: 'validation.*', params }]
        const messages = payload.details
          .filter((item) => item && typeof item.code === 'string' && (has(item.code) || has(item.code, DEFAULT)))
          .map((item) => t(item.code, item.params || {}));
        const unique = Array.from(new Set(messages));
        if (unique.length) return unique.join('\n');
      } else if (payload.details && typeof payload.details === 'object') {
        details = payload.details;
      }
      if (!code && error.name === 'TypeError') code = 'errors.network';
    }
    if (code && !code.includes('.')) code = `errors.${code}`;
    if (code && (has(code) || has(code, DEFAULT))) return t(code, details);
    return t('errors.unknown');
  }

  // ---------------------------------------------------------------- DOM

  function readParams(el) {
    const raw = el.getAttribute('data-i18n-params');
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (err) {
      return {};
    }
  }

  function translateElement(el) {
    if (!el || el.nodeType !== 1) return;
    const params = readParams(el);
    const key = el.getAttribute('data-i18n');
    if (key) {
      const text = t(key, params);
      if (el.textContent !== text) el.textContent = text;
    }
    for (const attr of Array.from(el.attributes)) {
      if (!attr.name.startsWith('data-i18n-') || attr.name === 'data-i18n-params') continue;
      const target = attr.name.slice('data-i18n-'.length);
      const value = t(attr.value, params);
      if (target === 'value' && 'value' in el) el.value = value;
      if (el.getAttribute(target) !== value) el.setAttribute(target, value);
    }
  }

  function hasI18nAttributes(el) {
    if (el.hasAttribute('data-i18n')) return true;
    for (const attr of el.attributes) if (attr.name.startsWith('data-i18n-')) return true;
    return false;
  }

  /** Перекладає root (документ або елемент) з усіма нащадками. */
  function apply(root = document) {
    if (!root) return;
    if (root.nodeType === 1 && hasI18nAttributes(root)) translateElement(root);
    if (typeof root.querySelectorAll !== 'function') return;
    root.querySelectorAll('*').forEach((el) => {
      if (hasI18nAttributes(el)) translateElement(el);
    });
    if (root === document) updateChrome();
  }

  function updateChrome() {
    document.documentElement.lang = current;
    document.documentElement.dir = 'ltr';
    document.querySelectorAll('[data-lang]').forEach((btn) => {
      const active = btn.dataset.lang === current;
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('is-active', active);
      btn.setAttribute('title', t('lang.switch_to', { language: t(`lang.${btn.dataset.lang}`) }));
      btn.setAttribute('lang', btn.dataset.lang);
    });
    document.querySelectorAll('select[data-lang-select]').forEach((select) => {
      if (select.value !== current) select.value = current;
    });
  }

  function startObserver() {
    if (observer || typeof global.MutationObserver !== 'function' || !document.documentElement) return;
    observer = new global.MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'childList') {
          mutation.addedNodes.forEach((node) => {
            if (node.nodeType === 1) apply(node);
          });
        } else if (mutation.type === 'attributes') {
          translateElement(mutation.target);
        }
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: OBSERVED_ATTRIBUTES.slice(),
    });
  }

  // ---------------------------------------------------------------- loading & switching

  function load(locale) {
    if (dictionaries[locale]) return Promise.resolve(dictionaries[locale]);
    if (!loading[locale]) {
      loading[locale] = global
        .fetch(`${config.basePath}${locale}.json`, { cache: 'no-cache', credentials: 'same-origin' })
        .then((response) => {
          if (!response.ok) throw new Error(`Cannot load locale ${locale}: HTTP ${response.status}`);
          return response.json();
        })
        .then((dict) => {
          dictionaries[locale] = dict;
          return dict;
        })
        .finally(() => {
          delete loading[locale];
        });
    }
    return loading[locale];
  }

  async function saveToProfile(locale) {
    const token = config.getToken();
    if (!token) return false;
    if (typeof config.saveProfileLocale === 'function') {
      await config.saveProfileLocale(locale);
      return true;
    }
    const response = await global.fetch(config.profileEndpoint, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ locale }),
    });
    if (!response.ok) throw new Error(`PATCH ${config.profileEndpoint} failed: HTTP ${response.status}`);
    return true;
  }

  function emit(locale, previous) {
    listeners.forEach((fn) => {
      try {
        fn(locale, previous);
      } catch (err) {
        global.console.error('[i18n] listener error', err);
      }
    });
    global.dispatchEvent(new global.CustomEvent('i18n:change', { detail: { locale, previous } }));
  }

  /**
   * Перемикає мову без перезавантаження сторінки і без скидання стану гри:
   * перекладається лише текст (data-i18n) та викликаються підписники onChange для JS-рендеру.
   * options.persist — записати в localStorage (true);
   * options.syncProfile — зберегти в профілі через PATCH /api/auth/me (true);
   * options.source — 'user' для ручного вибору.
   */
  async function setLocale(locale, options = {}) {
    const { persist = true, syncProfile = true, source = 'api' } = options;
    const next = normalize(locale) || DEFAULT;
    const seq = ++switchSeq;
    try {
      await Promise.all([load(DEFAULT), load(next)]);
    } catch (err) {
      global.console.error('[i18n]', err);
      if (!dictionaries[DEFAULT]) throw err;
      if (!dictionaries[next]) {
        global.dispatchEvent(new global.CustomEvent('i18n:load-error', { detail: { locale: next, error: err } }));
        return current;
      }
    }
    if (seq !== switchSeq) return current; // поки вантажився словник, користувач обрав іншу мову
    const previous = current;
    current = next;
    if (persist) writeStorage(next);
    apply(document);
    if (previous !== next || source === 'init') emit(next, previous);

    if (source === 'user' && !config.getToken()) pendingGuestChoice = true;
    if (syncProfile && source !== 'init') {
      saveToProfile(next)
        .then((saved) => {
          if (saved) pendingGuestChoice = false;
        })
        .catch((error) => {
          global.dispatchEvent(new global.CustomEvent('i18n:profile-sync-error', { detail: { locale: next, error } }));
        });
    }
    return next;
  }

  /**
   * Викликається модулем auth після входу / GET /api/auth/me.
   * Якщо до входу користувач вручну обрав мову — вона записується в профіль;
   * інакше застосовується мова з профілю (і зберігається в localStorage).
   */
  async function syncWithProfile(user) {
    if (!user) return current;
    if (pendingGuestChoice) {
      if (normalize(user.locale) === current) {
        pendingGuestChoice = false;
        return current;
      }
      try {
        if (await saveToProfile(current)) pendingGuestChoice = false;
      } catch (error) {
        global.dispatchEvent(new global.CustomEvent('i18n:profile-sync-error', { detail: { locale: current, error } }));
      }
      return current;
    }
    const profileLocale = normalize(user.locale);
    if (profileLocale && profileLocale !== current) return setLocale(profileLocale, { syncProfile: false, source: 'profile' });
    return current;
  }

  function detectInitial() {
    const saved = normalize(readStorage());
    if (saved) return saved;
    const browserLanguages = global.navigator.languages && global.navigator.languages.length
      ? global.navigator.languages
      : [global.navigator.language || ''];
    for (const lang of browserLanguages) {
      const match = normalize(lang);
      if (match) return match;
    }
    return DEFAULT;
  }

  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function configure(options = {}) {
    Object.keys(options).forEach((key) => {
      if (key in config) config[key] = options[key];
    });
    return api;
  }

  // ---------------------------------------------------------------- wiring

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-lang]');
    if (!button || button.tagName === 'SELECT') return;
    event.preventDefault();
    setLocale(button.dataset.lang, { source: 'user' });
  });

  document.addEventListener('change', (event) => {
    const select = event.target.closest('select[data-lang-select]');
    if (select) setLocale(select.value, { source: 'user' });
  });

  // Інша вкладка змінила мову — підхоплюємо без повторного запису й без PATCH.
  global.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    const next = normalize(event.newValue);
    if (next && next !== current) setLocale(next, { persist: false, syncProfile: false, source: 'storage' });
  });

  const api = {
    t,
    has,
    setLocale,
    apply,
    translateElement,
    onChange,
    configure,
    syncWithProfile,
    localize,
    formatChatMessage,
    errorMessage,
    formatNumber,
    formatDate,
    formatTime,
    formatList,
    formatCountdown,
    formatDuration,
    formatRelative,
    pluralCategory,
    SUPPORTED,
    DEFAULT,
    STORAGE_KEY,
    get locale() {
      return current;
    },
    ready: null,
  };

  api.ready = setLocale(detectInitial(), { syncProfile: false, source: 'init' }).then(
    (locale) => {
      startObserver();
      return locale;
    },
    (err) => {
      startObserver();
      throw err;
    }
  );

  global.i18n = api;
  global.t = t;
})(window);

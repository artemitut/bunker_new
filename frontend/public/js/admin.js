'use strict';

/**
 * Адмін-панель «Бункера» (/admin).
 *
 *  - окремий вхід (лише role = admin), власний JWT у localStorage `bunker.admin.token`;
 *  - миттєве перемикання мови UK / EN / DE без перезавантаження: інтерфейсні тексти — data-i18n,
 *    тексти з БД — атрибути data-l10n-uk/en/de, дати й числа — data-date / data-num (оновлюються при i18n:change);
 *  - довідники: таблиця, пошук, фільтри, сортування, пагінація, вмикання/вимикання, вага й рідкість у рядку,
 *    модальна форма створення/редагування з усіма текстами трьома мовами одночасно;
 *  - налаштування гри, лобі, користувачі, статистика.
 *
 * Тексти з БД вставляються лише через textContent / value (захист від XSS).
 */
(function adminApp(global) {
  const document = global.document;
  const i18n = global.i18n;
  const t = global.t;

  const TOKEN_KEY = 'bunker.admin.token';
  const API_BASE = '/api';
  const LOCALES = ['uk', 'en', 'de'];
  const LOBBY_REFRESH_SECONDS = 10;
  const SEARCH_DEBOUNCE_MS = 300;

  const state = {
    token: readToken(),
    user: null,
    meta: null,
    schemas: {},
    route: null,
    lists: {},
    skills: null,
    lobbyTimer: null,
    lobbyExpanded: new Set(),
    lobbyFilters: { status: 'active', search: '' },
    userFilters: { search: '', role: '', status: '', guests: '', page: 1, sort: 'created_at', order: 'desc' },
    settings: null,
    settingsDraft: {},
    formDirty: false,
  };

  // Модуль i18n зберігатиме мову в профілі адміністратора
  i18n.configure({ tokenStorageKey: TOKEN_KEY, getToken: () => state.token });

  // ───────────────────────────── утиліти ─────────────────────────────

  function readToken() {
    try {
      return global.localStorage.getItem(TOKEN_KEY);
    } catch (err) {
      return null;
    }
  }

  function writeToken(token) {
    state.token = token;
    try {
      if (token) global.localStorage.setItem(TOKEN_KEY, token);
      else global.localStorage.removeItem(TOKEN_KEY);
    } catch (err) {
      // localStorage недоступний — токен живе до перезавантаження сторінки
    }
  }

  const $ = (selector, root = document) => root.querySelector(selector);

  /**
   * Створення елемента: el('button', { class: 'btn', i18n: 'common.save', on: { click } }, [children]).
   * Ключі: class, text, i18n, i18nParams, i18nAttrs { 'aria-label': key }, attrs, dataset, on, props.
   */
  function el(tag, options = {}, children = []) {
    const node = document.createElement(tag);
    const o = options || {};
    if (o.class) node.className = o.class;
    if (o.text !== undefined && o.text !== null) node.textContent = String(o.text);
    if (o.i18n) node.setAttribute('data-i18n', o.i18n);
    if (o.i18nParams) node.setAttribute('data-i18n-params', JSON.stringify(o.i18nParams));
    if (o.i18nAttrs) {
      Object.entries(o.i18nAttrs).forEach(([attr, key]) => node.setAttribute(`data-i18n-${attr}`, key));
    }
    if (o.attrs) {
      Object.entries(o.attrs).forEach(([name, value]) => {
        if (value === false || value === null || value === undefined) return;
        node.setAttribute(name, value === true ? '' : String(value));
      });
    }
    if (o.dataset) Object.entries(o.dataset).forEach(([name, value]) => { node.dataset[name] = value; });
    if (o.props) Object.assign(node, o.props);
    if (o.on) Object.entries(o.on).forEach(([event, handler]) => node.addEventListener(event, handler));
    const list = Array.isArray(children) ? children : [children];
    list.forEach((child) => {
      if (child === null || child === undefined || child === false) return;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    });
    if (o.i18n || o.i18nAttrs) i18n.translateElement(node);
    return node;
  }

  /** Текст ігрового контенту трьома мовами; перемикається разом з мовою інтерфейсу. */
  function locText(entity, field, tag = 'span', className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    LOCALES.forEach((locale) => {
      node.setAttribute(`data-l10n-${locale}`, (entity && entity[`${field}_${locale}`]) || '');
    });
    updateLocText(node);
    return node;
  }

  function updateLocText(node) {
    const order = [i18n.locale, 'uk', 'en', 'de'];
    for (const locale of order) {
      const value = node.getAttribute(`data-l10n-${locale}`);
      if (value) {
        node.textContent = value;
        return;
      }
    }
    node.textContent = '—';
  }

  /** Дата, яка переформатовується при зміні мови. mode: full | relative | date. */
  function dateText(value, mode = 'full', templateKey = null) {
    const node = document.createElement('time');
    if (templateKey) node.dataset.dateKey = templateKey;
    if (!value) {
      node.textContent = '—';
      return node;
    }
    node.dateTime = new Date(value).toISOString();
    node.dataset.date = node.dateTime;
    node.dataset.dateMode = mode;
    updateDateText(node);
    return node;
  }

  function updateDateText(node) {
    const value = node.dataset.date;
    if (node.dataset.dateMode === 'relative') {
      node.textContent = i18n.formatRelative(value);
      node.title = i18n.formatDate(value);
    } else if (node.dataset.dateMode === 'date') {
      node.textContent = i18n.formatDate(value, { dateStyle: 'medium' });
    } else {
      node.textContent = i18n.formatDate(value);
    }
    if (node.dataset.dateKey) node.textContent = t(node.dataset.dateKey, { time: node.textContent });
  }

  function numText(value) {
    const node = document.createElement('span');
    node.dataset.num = String(value);
    node.textContent = i18n.formatNumber(value);
    return node;
  }

  /** Текст значення поля, яке залежить від мови (для назви запису в тостах і підтвердженнях). */
  function entityName(entity) {
    return i18n.localize(entity, 'name') || (entity && entity.code) || '';
  }

  function debounce(fn, ms) {
    let timer = null;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    };
  }

  function dictKeyToI18n(key) {
    return key.replace(/-/g, '_');
  }

  function optionLabelKey(field, value) {
    return `${field.labelPrefix}.${value}`;
  }

  // ───────────────────────────── сповіщення та діалоги ─────────────────────────────

  function toast(message, type = 'success', { key, params } = {}) {
    const container = $('#toasts');
    const node = el('div', { class: `toast toast-${type}`, attrs: { role: type === 'error' ? 'alert' : 'status' } });
    const text = key ? el('span', { i18n: key, i18nParams: params }) : el('span', { text: message });
    const close = el('button', {
      class: 'icon-btn toast-close',
      attrs: { type: 'button' },
      i18nAttrs: { 'aria-label': 'toast.dismiss' },
      on: { click: () => node.remove() },
    }, el('span', { text: '✕', attrs: { 'aria-hidden': 'true' } }));
    node.append(text, close);
    container.append(node);
    setTimeout(() => node.remove(), type === 'error' ? 8000 : 4000);
  }

  function toastError(err) {
    toast(i18n.errorMessage(err && err.payload ? err.payload : err), 'error');
  }

  /** Діалог підтвердження. Повертає Promise<boolean>. */
  function confirmDialog({ key, params, danger = true, confirmKey = 'common.confirm' }) {
    const dialog = $('#confirm-modal');
    const text = $('#confirm-modal-text');
    const ok = $('#confirm-modal-ok');
    text.setAttribute('data-i18n', key);
    text.setAttribute('data-i18n-params', JSON.stringify(params || {}));
    i18n.translateElement(text);
    ok.setAttribute('data-i18n', confirmKey);
    i18n.translateElement(ok);
    ok.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
    dialog.returnValue = 'cancel';
    return new Promise((resolve) => {
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
      dialog.showModal();
      ok.focus();
    });
  }

  // ───────────────────────────── API ─────────────────────────────

  class ApiError extends Error {
    constructor(status, payload) {
      super((payload && payload.error && payload.error.code) || `HTTP ${status}`);
      this.status = status;
      this.payload = payload;
      this.code = payload && payload.error ? payload.error.code : null;
    }
  }

  async function api(method, path, body, { query } = {}) {
    let url = `${API_BASE}${path}`;
    if (query) {
      const params = new URLSearchParams();
      Object.entries(query).forEach(([name, value]) => {
        if (value !== undefined && value !== null && value !== '') params.set(name, String(value));
      });
      const qs = params.toString();
      if (qs) url += `?${qs}`;
    }
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (state.token) headers.Authorization = `Bearer ${state.token}`;

    let response;
    try {
      response = await global.fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (err) {
      throw new ApiError(0, { success: false, error: { code: 'errors.network' } });
    }
    let payload = null;
    try {
      payload = await response.json();
    } catch (err) {
      payload = null;
    }
    if (!response.ok || !payload || payload.success === false) {
      const error = new ApiError(response.status, payload || { success: false, error: { code: 'errors.unknown' } });
      if (response.status === 401 || (response.status === 403 && ['errors.forbidden', 'errors.account_disabled'].includes(error.code))) {
        handleSessionLost(error);
      }
      throw error;
    }
    return payload.data;
  }

  function handleSessionLost(error) {
    if (!state.user) return;
    writeToken(null);
    state.user = null;
    showLogin(error.code === 'errors.forbidden' ? 'admin.login.not_admin' : error.code || 'auth.session_expired');
  }

  // ───────────────────────────── вхід / вихід ─────────────────────────────

  function showLogin(messageKey) {
    stopLobbyRefresh();
    $('#admin-app').hidden = true;
    $('#login-screen').hidden = false;
    $('#logout-btn').hidden = true;
    $('#admin-user').hidden = true;
    $('#nav-toggle').classList.add('is-hidden');
    document.body.classList.remove('is-loading');
    const error = $('#login-error');
    if (messageKey) {
      error.setAttribute('data-i18n', messageKey);
      i18n.translateElement(error);
      error.hidden = false;
    } else {
      error.hidden = true;
    }
    setTimeout(() => $('#login-username').focus(), 0);
  }

  async function showApp() {
    $('#login-screen').hidden = true;
    $('#admin-app').hidden = false;
    $('#logout-btn').hidden = false;
    $('#nav-toggle').classList.remove('is-hidden');
    const userNode = $('#admin-user');
    userNode.hidden = false;
    userNode.setAttribute('data-i18n', 'admin.logged_in_as');
    userNode.setAttribute('data-i18n-params', JSON.stringify({ username: state.user.username }));
    i18n.translateElement(userNode);
    document.body.classList.remove('is-loading');

    if (!state.meta) {
      state.meta = await api('GET', '/admin/meta');
      state.meta.dictionaries.forEach((schema) => { state.schemas[schema.key] = schema; });
    }
    handleRoute();
  }

  async function login(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const loginValue = form.elements.login.value.trim();
    const password = form.elements.password.value;
    const error = $('#login-error');
    error.hidden = true;
    if (!loginValue || !password) {
      error.setAttribute('data-i18n', !loginValue ? 'auth.validation.username_required' : 'auth.validation.password_required');
      i18n.translateElement(error);
      error.hidden = false;
      return;
    }
    const submit = $('#login-submit');
    submit.disabled = true;
    submit.setAttribute('data-i18n', 'auth.submitting');
    try {
      const response = await global.fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ login: loginValue, password }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || !payload.success) throw new ApiError(response.status, payload);
      if (payload.data.user.role !== 'admin') {
        error.setAttribute('data-i18n', 'admin.login.not_admin');
        i18n.translateElement(error);
        error.hidden = false;
        return;
      }
      writeToken(payload.data.token);
      state.user = payload.data.user;
      form.reset();
      await i18n.syncWithProfile(state.user);
      await showApp();
    } catch (err) {
      error.removeAttribute('data-i18n');
      error.textContent = i18n.errorMessage(err.payload || err);
      error.hidden = false;
    } finally {
      submit.disabled = false;
      submit.setAttribute('data-i18n', 'admin.login.submit');
    }
  }

  function logout() {
    writeToken(null);
    state.user = null;
    state.meta = null;
    state.lists = {};
    state.skills = null;
    closeRecordModal(true);
    showLogin(null);
    toast(null, 'info', { key: 'auth.logged_out' });
  }

  async function restoreSession() {
    await i18n.ready.catch(() => null);
    if (!state.token) {
      showLogin(null);
      return;
    }
    try {
      const data = await api('GET', '/auth/me');
      if (data.user.role !== 'admin') {
        writeToken(null);
        showLogin('admin.login.not_admin');
        return;
      }
      state.user = data.user;
      await i18n.syncWithProfile(state.user);
      await showApp();
    } catch (err) {
      writeToken(null);
      showLogin(err.status === 401 ? 'auth.session_expired' : null);
    }
  }

  // ───────────────────────────── маршрутизація ─────────────────────────────

  function parseRoute() {
    const hash = global.location.hash.replace(/^#\/?/, '');
    const [section, sub] = hash.split('/');
    if (section === 'dict' && sub && state.schemas[sub]) return { name: 'dict', key: sub, path: `dict/${sub}` };
    if (['settings', 'lobbies', 'users', 'stats'].includes(section)) return { name: section, path: section };
    return { name: 'dict', key: 'professions', path: 'dict/professions' };
  }

  async function handleRoute() {
    if (!state.user || !state.meta) return;
    if (state.route && state.route.name === 'settings' && hasSettingsChanges()) {
      const leave = await confirmDialog({ key: 'admin.form.unsaved_changes', danger: false });
      if (!leave) {
        global.history.replaceState(null, '', `#/${state.route.path}`);
        return;
      }
    }
    stopLobbyRefresh();
    state.route = parseRoute();
    document.querySelectorAll('[data-route]').forEach((link) => {
      const active = link.dataset.route === state.route.path;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    setNavOpen(false);
    const main = $('#admin-main');
    main.replaceChildren(el('p', { class: 'muted', i18n: 'common.loading' }));
    try {
      if (state.route.name === 'dict') await renderDictionary(state.route.key);
      else if (state.route.name === 'settings') await renderSettings();
      else if (state.route.name === 'lobbies') await renderLobbies();
      else if (state.route.name === 'users') await renderUsers();
      else if (state.route.name === 'stats') await renderStats();
    } catch (err) {
      if (!state.user) return;
      main.replaceChildren(
        el('div', { class: 'empty-state' }, [
          el('p', { class: 'form-error', text: i18n.errorMessage(err.payload || err) }),
          el('button', { class: 'btn', attrs: { type: 'button' }, i18n: 'common.retry', on: { click: handleRoute } }),
        ])
      );
    }
  }

  function setNavOpen(open) {
    $('#admin-nav').classList.toggle('is-open', open);
    const toggle = $('#nav-toggle');
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('data-i18n-aria-label', open ? 'nav.close_menu' : 'nav.open_menu');
  }

  function pageHeader(titleKey, titleParams, actions = []) {
    return el('div', { class: 'page-header' }, [
      el('h1', { i18n: titleKey, i18nParams: titleParams }),
      el('div', { class: 'page-actions' }, actions),
    ]);
  }

  function selectControl({ labelKey, value, options, onChange, id }) {
    const select = el('select', { attrs: { id }, on: { change: (e) => onChange(e.target.value) } });
    options.forEach((option) => {
      const node = el('option', { attrs: { value: option.value }, i18n: option.key, i18nParams: option.params });
      if (option.text !== undefined) node.textContent = option.text;
      if (String(option.value) === String(value)) node.selected = true;
      select.append(node);
    });
    return el('label', { class: 'filter' }, [el('span', { class: 'filter-label', i18n: labelKey }), select]);
  }

  function pagination(data, onPage) {
    if (!data || data.pages <= 1) return document.createDocumentFragment();
    return el('nav', { class: 'pagination', attrs: { 'aria-label': 'pagination' } }, [
      el('button', {
        class: 'btn btn-sm',
        attrs: { type: 'button', disabled: data.page <= 1 },
        i18n: 'common.previous',
        on: { click: () => onPage(data.page - 1) },
      }),
      el('span', { i18n: 'common.page_of', i18nParams: { page: data.page, pages: data.pages } }),
      el('button', {
        class: 'btn btn-sm',
        attrs: { type: 'button', disabled: data.page >= data.pages },
        i18n: 'common.next',
        on: { click: () => onPage(data.page + 1) },
      }),
    ]);
  }

  // ───────────────────────────── довідники ─────────────────────────────

  function listState(key) {
    if (!state.lists[key]) {
      state.lists[key] = { search: '', is_active: '', filters: {}, page: 1, limit: 25, sort: 'id', order: 'asc', data: null };
    }
    return state.lists[key];
  }

  async function loadDictionary(key) {
    const ls = listState(key);
    ls.data = await api('GET', `/admin/${key}`, undefined, {
      query: {
        search: ls.search,
        is_active: ls.is_active,
        page: ls.page,
        limit: ls.limit,
        sort: ls.sort,
        order: ls.order,
        ...ls.filters,
      },
    });
    if (ls.data.page > ls.data.pages && ls.data.total > 0) {
      ls.page = ls.data.pages;
      return loadDictionary(key);
    }
    return ls.data;
  }

  async function renderDictionary(key) {
    const schema = state.schemas[key];
    const ls = listState(key);
    await loadDictionary(key);
    if (!state.route || state.route.key !== key) return;

    const main = $('#admin-main');
    const header = pageHeader(schema.label_key, null, [
      el('button', {
        class: 'btn btn-primary',
        attrs: { type: 'button' },
        i18n: 'admin.table.add',
        on: { click: () => openRecordModal(key, null) },
      }),
    ]);

    const searchInput = el('input', {
      class: 'search-input',
      attrs: { type: 'search', value: ls.search, maxlength: 100, id: `search-${key}` },
      i18nAttrs: { placeholder: 'admin.table.search_placeholder', 'aria-label': 'common.search' },
      on: {
        input: debounce((e) => {
          ls.search = e.target.value;
          ls.page = 1;
          refreshDictionaryTable(key);
        }, SEARCH_DEBOUNCE_MS),
      },
    });

    const filters = el('div', { class: 'toolbar' }, [
      el('div', { class: 'toolbar-search' }, searchInput),
      selectControl({
        labelKey: 'admin.table.filter_active',
        value: ls.is_active,
        options: [
          { value: '', key: 'common.all' },
          { value: 'true', key: 'admin.table.only_active' },
          { value: 'false', key: 'admin.table.only_inactive' },
        ],
        onChange: (value) => {
          ls.is_active = value;
          ls.page = 1;
          refreshDictionaryTable(key);
        },
      }),
      ...schema.fields.filter((field) => field.filter).map((field) =>
        selectControl({
          labelKey: `admin.fields.${field.name}`,
          value: ls.filters[field.name] || '',
          options: [{ value: '', key: 'common.all' }, ...field.options.map((option) => ({ value: option, key: optionLabelKey(field, option) }))],
          onChange: (value) => {
            if (value) ls.filters[field.name] = value;
            else delete ls.filters[field.name];
            ls.page = 1;
            refreshDictionaryTable(key);
          },
        })
      ),
      selectControl({
        labelKey: 'admin.table.per_page',
        value: ls.limit,
        options: [10, 25, 50, 100].map((n) => ({ value: n, text: String(n) })),
        onChange: (value) => {
          ls.limit = Number(value);
          ls.page = 1;
          refreshDictionaryTable(key);
        },
      }),
    ]);

    main.replaceChildren(header, filters, el('div', { attrs: { id: 'dict-table-wrap' } }));
    renderDictionaryTable(key);
  }

  async function refreshDictionaryTable(key) {
    try {
      await loadDictionary(key);
      if (state.route && state.route.key === key) renderDictionaryTable(key);
    } catch (err) {
      toastError(err);
    }
  }

  function tableColumns(schema) {
    const columns = [{ name: 'id', labelKey: 'admin.fields.id', sort: 'id' }];
    const icon = schema.fields.find((field) => field.name === 'icon');
    if (icon) columns.push({ name: 'icon', labelKey: 'admin.fields.icon' });
    columns.push({ name: 'name', labelKey: 'admin.fields.name', sort: `name_${i18n.locale}` });
    columns.push({ name: 'code', labelKey: 'admin.fields.code', sort: 'code' });
    schema.fields
      .filter((field) => field.list && !['code', 'name', 'icon', 'is_active', 'rarity', 'weight'].includes(field.name))
      .forEach((field) => columns.push({ name: field.name, labelKey: `admin.fields.${field.name}`, sort: field.name, field }));
    columns.push({ name: 'rarity', labelKey: 'admin.fields.rarity', sort: 'rarity' });
    columns.push({ name: 'weight', labelKey: 'admin.fields.weight', sort: 'weight' });
    columns.push({ name: 'is_active', labelKey: 'admin.fields.is_active', sort: 'is_active' });
    columns.push({ name: 'actions', labelKey: 'common.actions' });
    return columns;
  }

  function renderDictionaryTable(key) {
    const wrap = $('#dict-table-wrap');
    if (!wrap) return;
    const schema = state.schemas[key];
    const ls = listState(key);
    const data = ls.data;
    const columns = tableColumns(schema);

    const counts = el('p', {
      class: 'muted table-counts',
      i18n: 'admin.table.counts',
      i18nParams: data.counts,
    });

    if (!data.items.length) {
      wrap.replaceChildren(counts, el('div', { class: 'empty-state' }, el('p', { i18n: 'admin.table.empty' })));
      return;
    }

    const headRow = el('tr', {}, columns.map((column) => {
      const th = el('th', { attrs: { scope: 'col' } });
      if (!column.sort) {
        th.append(el('span', { i18n: column.labelKey }));
        return th;
      }
      const sortKey = column.name === 'name' ? `name_${i18n.locale}` : column.sort;
      const active = ls.sort === sortKey || (column.name === 'name' && /^name_/.test(ls.sort));
      if (active) th.setAttribute('aria-sort', ls.order === 'asc' ? 'ascending' : 'descending');
      const button = el('button', {
        class: `th-sort${active ? ' is-active' : ''}`,
        attrs: { type: 'button' },
        on: {
          click: () => {
            if (active) ls.order = ls.order === 'asc' ? 'desc' : 'asc';
            else {
              ls.sort = sortKey;
              ls.order = 'asc';
            }
            refreshDictionaryTable(key);
          },
        },
      }, [
        el('span', { i18n: column.labelKey }),
        el('span', { class: 'sort-indicator', attrs: { 'aria-hidden': 'true' }, text: active ? (ls.order === 'asc' ? '▲' : '▼') : '↕' }),
      ]);
      th.append(button);
      return th;
    }));

    const body = el('tbody');
    data.items.forEach((item) => body.append(dictionaryRow(key, schema, columns, item)));

    const table = el('table', { class: 'data-table' }, [el('thead', {}, headRow), body]);
    wrap.replaceChildren(
      counts,
      el('div', { class: 'table-scroll' }, table),
      pagination(data, (page) => {
        ls.page = page;
        refreshDictionaryTable(key);
      })
    );
  }

  function enumBadge(field, value) {
    return el('span', { class: `badge badge-${field.name}-${value}`, i18n: optionLabelKey(field, value) });
  }

  function formatFieldValue(field, value) {
    if (value === null || value === undefined || value === '') return el('span', { class: 'muted', text: '—' });
    switch (field.type) {
      case 'enum':
        return enumBadge(field, value);
      case 'boolean':
        return el('span', { i18n: value ? 'common.yes' : 'common.no' });
      case 'decimal':
        if (field.name === 'bunker_capacity') {
          return el('span', { text: i18n.formatNumber(value, { style: 'percent' }), dataset: { num: String(value), numStyle: 'percent' } });
        }
        return numText(value);
      case 'integer':
        return numText(value);
      default:
        return el('span', { text: String(value) });
    }
  }

  function dictionaryRow(key, schema, columns, item) {
    const row = el('tr', { class: item.is_active ? '' : 'is-inactive' });
    columns.forEach((column) => {
      const td = el('td', { dataset: { label: column.labelKey } });
      td.setAttribute('data-i18n-data-label', column.labelKey);
      switch (column.name) {
        case 'id':
          td.textContent = String(item.id);
          break;
        case 'icon':
          td.append(el('span', { class: 'card-icon', text: item.icon || '' }));
          break;
        case 'name': {
          td.append(locText(item, 'name', 'strong'));
          if (item.missing_translations && item.missing_translations.length) {
            td.append(el('span', {
              class: 'badge badge-warning',
              i18n: 'admin.table.missing_translation',
              i18nParams: { languages: item.missing_translations.map((l) => l.toUpperCase()).join(', ') },
            }));
          }
          break;
        }
        case 'code':
          td.append(el('code', { text: item.code }));
          break;
        case 'rarity': {
          const rarityField = schema.fields.find((field) => field.name === 'rarity');
          const select = el('select', {
            class: `inline-select rarity-${item.rarity}`,
            i18nAttrs: { 'aria-label': 'admin.fields.rarity' },
            on: {
              change: async (e) => {
                const value = e.target.value;
                try {
                  const updated = await api('PATCH', `/admin/${key}/${item.id}`, { rarity: value });
                  Object.assign(item, updated);
                  select.className = `inline-select rarity-${value}`;
                  toast(null, 'success', { key: 'admin.table.rarity_saved', params: { name: entityName(item) } });
                } catch (err) {
                  e.target.value = item.rarity;
                  toastError(err);
                }
              },
            },
          });
          rarityField.options.forEach((option) => {
            const node = el('option', { attrs: { value: option }, i18n: `rarity.${option}` });
            if (option === item.rarity) node.selected = true;
            select.append(node);
          });
          td.append(select);
          break;
        }
        case 'weight': {
          const input = el('input', {
            class: 'inline-number',
            attrs: { type: 'number', min: 0, max: 1000, step: 1, value: item.weight },
            i18nAttrs: { 'aria-label': 'admin.fields.weight', title: 'admin.form.weight_hint' },
            on: {
              change: async (e) => {
                const weight = Number(e.target.value);
                if (!Number.isInteger(weight) || weight < 0 || weight > 1000) {
                  e.target.value = item.weight;
                  toast(t('admin.validation.range', { field: { key: 'admin.fields.weight' }, min: 0, max: 1000 }), 'error');
                  return;
                }
                try {
                  const updated = await api('PATCH', `/admin/${key}/${item.id}`, { weight });
                  Object.assign(item, updated);
                  toast(null, 'success', { key: 'admin.table.weight_saved', params: { name: entityName(item), weight } });
                } catch (err) {
                  e.target.value = item.weight;
                  toastError(err);
                }
              },
            },
          });
          td.append(input);
          break;
        }
        case 'is_active': {
          const toggle = el('input', {
            class: 'switch',
            attrs: { type: 'checkbox', role: 'switch' },
            props: { checked: item.is_active },
            i18nAttrs: { 'aria-label': 'admin.table.toggle_active', title: 'admin.table.toggle_active' },
            on: {
              change: async (e) => {
                const isActive = e.target.checked;
                e.target.disabled = true;
                try {
                  const updated = await api('PATCH', `/admin/${key}/${item.id}`, { is_active: isActive });
                  Object.assign(item, updated);
                  row.classList.toggle('is-inactive', !isActive);
                  toast(null, 'success', { key: isActive ? 'admin.table.activated' : 'admin.table.deactivated', params: { name: entityName(item) } });
                  const ls = listState(key);
                  if (ls.data && ls.data.counts) {
                    ls.data.counts.active += isActive ? 1 : -1;
                    ls.data.counts.inactive += isActive ? -1 : 1;
                    const counts = $('#dict-table-wrap .table-counts');
                    if (counts) counts.setAttribute('data-i18n-params', JSON.stringify(ls.data.counts));
                  }
                } catch (err) {
                  e.target.checked = !isActive;
                  toastError(err);
                } finally {
                  e.target.disabled = false;
                }
              },
            },
          });
          td.append(toggle);
          break;
        }
        case 'actions':
          td.append(el('div', { class: 'row-actions' }, [
            el('button', {
              class: 'btn btn-sm',
              attrs: { type: 'button' },
              i18n: 'common.edit',
              on: { click: () => openRecordModal(key, item.id) },
            }),
            el('button', {
              class: 'btn btn-sm btn-danger-ghost',
              attrs: { type: 'button' },
              i18n: 'common.delete',
              on: { click: () => deleteRecord(key, item) },
            }),
          ]));
          break;
        default:
          td.append(formatFieldValue(column.field, item[column.name]));
      }
      row.append(td);
    });
    return row;
  }

  async function deleteRecord(key, item) {
    const ok = await confirmDialog({ key: 'admin.form.delete_confirm', params: { name: entityName(item) }, confirmKey: 'common.delete' });
    if (!ok) return;
    try {
      await api('DELETE', `/admin/${key}/${item.id}`);
      toast(null, 'success', { key: 'admin.form.deleted' });
      if (key === 'skills') state.skills = null;
      refreshDictionaryTable(key);
    } catch (err) {
      toastError(err);
    }
  }

  // ───────────────────────────── форма запису ─────────────────────────────

  const formContext = { key: null, id: null, record: null };

  async function loadSkills() {
    if (state.skills) return state.skills;
    const data = await api('GET', '/admin/skills', undefined, { query: { limit: 500, sort: 'code' } });
    state.skills = data.items;
    return state.skills;
  }

  function fieldId(name) {
    return `field-${name}`;
  }

  function fieldWrapper(name, labelKey, control, { hintKey, required, wide } = {}) {
    const label = el('label', { attrs: { for: fieldId(name) } }, [
      el('span', { i18n: labelKey }),
      required ? el('span', { class: 'required-mark', attrs: { 'aria-hidden': 'true' }, text: ' *' }) : null,
    ]);
    const children = [label, control];
    if (hintKey) children.push(el('small', { class: 'hint', i18n: hintKey, attrs: { id: `${fieldId(name)}-hint` } }));
    children.push(el('small', { class: 'field-error', attrs: { id: `${fieldId(name)}-error`, 'aria-live': 'polite' }, props: { hidden: true } }));
    if (hintKey && control.setAttribute) control.setAttribute('aria-describedby', `${fieldId(name)}-hint ${fieldId(name)}-error`);
    return el('div', { class: `form-row${wide ? ' form-row-wide' : ''}`, dataset: { field: name } }, children);
  }

  function buildControl(field, value, skills) {
    const id = fieldId(field.name);
    switch (field.type) {
      case 'string':
        return el('input', {
          attrs: {
            id,
            name: field.name,
            type: 'text',
            maxlength: field.maxLength,
            pattern: field.pattern,
            required: field.required,
            autocomplete: 'off',
            spellcheck: field.name === 'code' ? 'false' : null,
          },
          props: { value: value ?? field.default ?? '' },
        });
      case 'integer':
      case 'decimal':
        return el('input', {
          attrs: {
            id,
            name: field.name,
            type: 'number',
            min: field.min,
            max: field.max,
            step: field.type === 'decimal' ? field.step || 0.01 : 1,
            required: true,
          },
          props: { value: value ?? field.default ?? '' },
        });
      case 'boolean': {
        const input = el('input', { class: 'switch', attrs: { id, name: field.name, type: 'checkbox', role: 'switch' } });
        input.checked = value !== undefined && value !== null ? Boolean(value) : Boolean(field.default);
        return input;
      }
      case 'enum': {
        const select = el('select', { attrs: { id, name: field.name, required: field.required } });
        const current = value ?? field.default;
        if (current === undefined || current === null) {
          select.append(el('option', { attrs: { value: '' }, i18n: 'common.none' }));
        }
        field.options.forEach((option) => {
          const node = el('option', { attrs: { value: option }, i18n: optionLabelKey(field, option) });
          if (option === current) node.selected = true;
          select.append(node);
        });
        return select;
      }
      case 'json': {
        const area = el('textarea', {
          class: 'code-area',
          attrs: { id, name: field.name, rows: 6, spellcheck: 'false' },
          props: { value: JSON.stringify(value ?? field.default ?? {}, null, 2) },
        });
        return area;
      }
      case 'code_list': {
        const selected = new Set(Array.isArray(value) ? value : []);
        const box = el('fieldset', { class: 'checkbox-grid', attrs: { id } }, [
          el('legend', { class: 'visually-hidden', i18n: `admin.fields.${field.name}` }),
        ]);
        if (!skills.length) box.append(el('p', { class: 'muted', i18n: 'admin.form.skills_none' }));
        skills.forEach((skill) => {
          const checkbox = el('input', { attrs: { type: 'checkbox', name: field.name, value: skill.code } });
          checkbox.checked = selected.has(skill.code);
          box.append(el('label', { class: `checkbox-item${skill.is_active ? '' : ' is-inactive'}` }, [
            checkbox,
            locText(skill, 'name'),
            el('code', { text: skill.code }),
          ]));
        });
        // Коди, яких більше немає серед навичок, залишаються видимими, щоб адмін міг їх зняти
        selected.forEach((code) => {
          if (skills.some((skill) => skill.code === code)) return;
          const checkbox = el('input', { attrs: { type: 'checkbox', name: field.name, value: code } });
          checkbox.checked = true;
          box.append(el('label', { class: 'checkbox-item is-missing' }, [checkbox, el('code', { text: code })]));
        });
        return box;
      }
      default:
        return el('input', { attrs: { id, name: field.name, type: 'text' }, props: { value: value ?? '' } });
    }
  }

  function buildTranslations(schema, record) {
    const localizedFields = schema.fields.filter((field) => field.type === 'localized' || field.type === 'localized_text');
    const columns = LOCALES.map((locale) => {
      const children = [
        el('div', { class: 'lang-column-head' }, [
          el('h4', { i18n: `admin.form.tab_${locale}`, attrs: { lang: locale } }),
          locale !== 'uk'
            ? el('button', {
              class: 'btn btn-sm btn-ghost',
              attrs: { type: 'button' },
              i18n: 'admin.form.copy_from_uk',
              i18nAttrs: { title: 'admin.form.copy_from_uk_hint' },
              on: { click: () => copyFromUk(localizedFields, locale) },
            })
            : null,
        ]),
      ];
      localizedFields.forEach((field) => {
        const name = `${field.name}_${locale}`;
        const value = record ? record[name] ?? '' : '';
        const control = field.type === 'localized_text'
          ? el('textarea', { attrs: { id: fieldId(name), name, rows: 4, maxlength: field.maxLength, lang: locale }, props: { value } })
          : el('input', {
            attrs: { id: fieldId(name), name, type: 'text', maxlength: field.maxLength, required: field.required, lang: locale, autocomplete: 'off' },
            props: { value },
          });
        children.push(fieldWrapper(name, `admin.fields.${name}`, control, { required: field.required }));
      });
      return el('div', { class: 'lang-column', dataset: { locale } }, children);
    });

    return el('section', { class: 'form-section' }, [
      el('h3', { i18n: 'admin.form.translations' }),
      el('p', { class: 'hint', i18n: 'admin.form.translations_hint' }),
      el('div', { class: 'lang-columns' }, columns),
    ]);
  }

  function copyFromUk(fields, locale) {
    const form = $('#record-form');
    fields.forEach((field) => {
      const source = form.elements[`${field.name}_uk`];
      const target = form.elements[`${field.name}_${locale}`];
      if (source && target && !target.value.trim() && source.value.trim()) {
        target.value = source.value;
        target.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
  }

  async function openRecordModal(key, id) {
    const schema = state.schemas[key];
    formContext.key = key;
    formContext.id = id;
    formContext.record = null;
    state.formDirty = false;

    const dialog = $('#record-modal');
    const title = $('#record-modal-title');
    const body = $('#record-form-body');
    const errorBox = $('#record-form-error');
    errorBox.hidden = true;
    body.replaceChildren(el('p', { class: 'muted', i18n: 'common.loading' }));
    if (!dialog.open) dialog.showModal();

    try {
      const [record, skills] = await Promise.all([
        id ? api('GET', `/admin/${key}/${id}`) : Promise.resolve(null),
        schema.fields.some((field) => field.type === 'code_list') ? loadSkills() : Promise.resolve([]),
      ]);
      formContext.record = record;

      if (record) {
        title.replaceChildren(el('span', { i18n: 'admin.form.edit_title', i18nParams: { name: { uk: record.name_uk, en: record.name_en, de: record.name_de } } }));
      } else {
        title.replaceChildren(el('span', { i18n: 'admin.form.create_title', i18nParams: { dictionary: { key: schema.label_key } } }));
      }

      const general = el('div', { class: 'form-grid' });
      ['code', 'rarity', 'weight', 'is_active'].forEach((name) => {
        const field = schema.fields.find((f) => f.name === name);
        const hint = name === 'code' ? 'admin.form.code_hint' : name === 'weight' ? 'admin.form.weight_hint' : null;
        general.append(fieldWrapper(name, `admin.fields.${name}`, buildControl(field, record ? record[name] : undefined, skills), {
          hintKey: hint,
          required: field.required,
        }));
      });

      const params = el('div', { class: 'form-grid' });
      schema.fields
        .filter((field) => !['code', 'rarity', 'weight', 'is_active'].includes(field.name) && field.type !== 'localized' && field.type !== 'localized_text')
        .forEach((field) => {
          const control = buildControl(field, record ? record[field.name] : undefined, skills);
          const wide = field.type === 'json' || field.type === 'code_list';
          const row = fieldWrapper(field.name, `admin.fields.${field.name}`, control, {
            hintKey: field.type === 'json' ? 'admin.form.json_hint' : null,
            required: field.required,
            wide,
          });
          if (field.type === 'json') {
            row.append(el('button', {
              class: 'btn btn-sm btn-ghost json-format',
              attrs: { type: 'button' },
              i18n: 'admin.form.json_format',
              on: {
                click: () => {
                  try {
                    control.value = JSON.stringify(JSON.parse(control.value || '{}'), null, 2);
                    setFieldError(field.name, null);
                  } catch (err) {
                    setFieldError(field.name, t('admin.form.json_invalid'));
                  }
                },
              },
            }));
          }
          params.append(row);
        });

      body.replaceChildren(
        el('section', { class: 'form-section' }, [el('h3', { i18n: 'admin.form.general' }), general]),
        buildTranslations(schema, record),
        el('section', { class: 'form-section' }, [el('h3', { i18n: 'admin.form.parameters' }), params])
      );
      const first = body.querySelector(record ? '#field-name_uk' : '#field-code');
      if (first) first.focus();
    } catch (err) {
      body.replaceChildren(el('p', { class: 'form-error', text: i18n.errorMessage(err.payload || err) }));
    }
  }

  function setFieldError(name, message) {
    const row = document.querySelector(`#record-form [data-field="${CSS.escape(name)}"]`);
    if (!row) return false;
    const box = row.querySelector('.field-error');
    const control = row.querySelector('input, select, textarea, fieldset');
    if (message) {
      box.textContent = message;
      box.hidden = false;
      row.classList.add('has-error');
      if (control) control.setAttribute('aria-invalid', 'true');
    } else {
      box.textContent = '';
      box.hidden = true;
      row.classList.remove('has-error');
      if (control) control.removeAttribute('aria-invalid');
    }
    return true;
  }

  function clearFormErrors() {
    document.querySelectorAll('#record-form [data-field]').forEach((row) => setFieldError(row.dataset.field, null));
    $('#record-form-error').hidden = true;
  }

  /** Шляхи локалізованих ключів у JSON, яким бракує хоча б однієї мови. */
  function missingJsonLocales(value, path = '') {
    const missing = [];
    if (Array.isArray(value)) {
      value.forEach((item, index) => missing.push(...missingJsonLocales(item, `${path}[${index}]`)));
      return missing;
    }
    if (!value || typeof value !== 'object') return missing;
    const bases = new Set();
    Object.keys(value).forEach((key) => {
      const match = /^(.+)_(uk|en|de)$/.exec(key);
      if (match) bases.add(match[1]);
      missing.push(...missingJsonLocales(value[key], path ? `${path}.${key}` : key));
    });
    bases.forEach((base) => {
      LOCALES.forEach((locale) => {
        const text = value[`${base}_${locale}`];
        if (typeof text !== 'string' || !text.trim()) missing.push(`${path ? `${path}.` : ''}${base}_${locale}`);
      });
    });
    return missing;
  }

  /** Збирає значення форми; клієнтська перевірка дублює серверну для швидкого відгуку. */
  function collectForm(schema) {
    const form = $('#record-form');
    const values = {};
    const errors = [];
    schema.fields.forEach((field) => {
      if (field.type === 'localized' || field.type === 'localized_text') {
        LOCALES.forEach((locale) => {
          const name = `${field.name}_${locale}`;
          const value = form.elements[name].value.trim();
          if (field.required && !value) {
            errors.push([name, t('admin.form.field_required_lang', { field: { key: `admin.fields.${field.name}` }, language: locale.toUpperCase() })]);
          }
          values[name] = value;
        });
        return;
      }
      const control = form.elements[field.name];
      switch (field.type) {
        case 'string': {
          const value = control.value.trim();
          if (field.required && !value) errors.push([field.name, t('admin.validation.required', { field: { key: `admin.fields.${field.name}` } })]);
          else if (field.pattern && !new RegExp(field.pattern).test(value)) errors.push([field.name, t('admin.form.code_hint')]);
          values[field.name] = value;
          break;
        }
        case 'integer':
        case 'decimal': {
          const value = Number(control.value);
          const ok = control.value !== '' && Number.isFinite(value) && (field.type === 'decimal' || Number.isInteger(value))
            && (field.min === undefined || value >= field.min) && (field.max === undefined || value <= field.max);
          if (!ok) errors.push([field.name, t('admin.validation.range', { field: { key: `admin.fields.${field.name}` }, min: field.min, max: field.max })]);
          values[field.name] = value;
          break;
        }
        case 'boolean':
          values[field.name] = control.checked;
          break;
        case 'enum':
          if (!control.value) errors.push([field.name, t('admin.validation.one_of', { field: { key: `admin.fields.${field.name}` } })]);
          values[field.name] = control.value;
          break;
        case 'json': {
          try {
            const parsed = control.value.trim() ? JSON.parse(control.value) : {};
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
              errors.push([field.name, t('admin.form.json_not_object')]);
            } else {
              const missing = missingJsonLocales(parsed);
              if (missing.length) errors.push([field.name, t('admin.form.json_missing_locales', { field: { key: `admin.fields.${field.name}` }, keys: missing.slice(0, 10) })]);
            }
            values[field.name] = parsed;
          } catch (err) {
            errors.push([field.name, t('admin.form.json_invalid')]);
          }
          break;
        }
        case 'code_list':
          values[field.name] = Array.from(form.querySelectorAll(`input[name="${field.name}"]:checked`)).map((input) => input.value);
          break;
        default:
          values[field.name] = control.value;
      }
    });
    if (values.age_min !== undefined && values.age_max !== undefined && values.age_min > values.age_max) {
      errors.push(['age_max', t('admin.validation.age_range')]);
    }
    return { values, errors };
  }

  async function submitRecord(event) {
    event.preventDefault();
    const { key, id } = formContext;
    if (!key) return;
    const schema = state.schemas[key];
    clearFormErrors();
    const { values, errors } = collectForm(schema);
    if (errors.length) {
      errors.forEach(([name, message]) => setFieldError(name, message));
      const firstInvalid = $('#record-form [aria-invalid="true"]');
      if (firstInvalid) firstInvalid.focus();
      return;
    }

    const submit = $('#record-form-submit');
    submit.disabled = true;
    submit.setAttribute('data-i18n', 'common.saving');
    try {
      if (id) await api('PUT', `/admin/${key}/${id}`, values);
      else await api('POST', `/admin/${key}`, values);
      toast(null, 'success', { key: id ? 'admin.form.updated' : 'admin.form.created' });
      if (key === 'skills') state.skills = null;
      closeRecordModal(true);
      refreshDictionaryTable(key);
    } catch (err) {
      const details = err.payload && err.payload.error && Array.isArray(err.payload.error.details) ? err.payload.error.details : [];
      let shown = 0;
      details.forEach((detail) => {
        const message = detail.code && (i18n.has(detail.code) || i18n.has(detail.code, 'uk'))
          ? t(detail.code, detail.params || {})
          : err.code === 'errors.conflict'
            ? t('errors.conflict')
            : t('admin.validation.invalid', { field: { key: `admin.fields.${detail.field}` } });
        if (setFieldError(detail.field, message)) shown += 1;
      });
      const box = $('#record-form-error');
      box.textContent = i18n.errorMessage(err.payload || err);
      box.hidden = false;
      if (!shown) toastError(err);
      const firstInvalid = $('#record-form [aria-invalid="true"]');
      if (firstInvalid) firstInvalid.focus();
    } finally {
      submit.disabled = false;
      submit.setAttribute('data-i18n', 'common.save');
    }
  }

  async function closeRecordModal(force = false) {
    const dialog = $('#record-modal');
    if (!dialog.open) return;
    if (!force && state.formDirty) {
      const ok = await confirmDialog({ key: 'admin.form.unsaved_changes', danger: false });
      if (!ok) return;
    }
    state.formDirty = false;
    formContext.key = null;
    dialog.close();
  }

  // ───────────────────────────── налаштування ─────────────────────────────

  function settingLabelKey(key) {
    return `settings.keys.${key}`;
  }

  function hasSettingsChanges() {
    return Object.keys(state.settingsDraft).length > 0;
  }

  function draftChange(item, patch) {
    const current = state.settingsDraft[item.key] || {};
    const next = { ...current, ...patch };
    // Прибираємо поля, що збігаються з початковими
    Object.keys(next).forEach((name) => {
      const original = name === 'value' ? item.value : item[name];
      if (JSON.stringify(next[name]) === JSON.stringify(original)) delete next[name];
    });
    if (Object.keys(next).length) state.settingsDraft[item.key] = next;
    else delete state.settingsDraft[item.key];
    updateSettingsBar();
  }

  function updateSettingsBar() {
    const count = Object.keys(state.settingsDraft).length;
    const info = $('#settings-changes');
    if (info) {
      info.setAttribute('data-i18n', count ? 'admin.settings.changed_count' : 'admin.settings.no_changes');
      info.setAttribute('data-i18n-params', JSON.stringify({ count }));
    }
    const save = $('#settings-save');
    if (save) save.disabled = count === 0;
    const discard = $('#settings-discard');
    if (discard) discard.disabled = count === 0;
    document.querySelectorAll('.setting-row').forEach((row) => {
      row.classList.toggle('is-changed', Boolean(state.settingsDraft[row.dataset.key]));
    });
  }

  function settingValueEditor(item) {
    const disabled = !item.is_editable;
    const draft = state.settingsDraft[item.key] || {};
    const value = Object.prototype.hasOwnProperty.call(draft, 'value') ? draft.value : item.value;
    const id = `setting-${item.key}`;
    const c = item.constraints || {};

    switch (item.value_type) {
      case 'integer': {
        const input = el('input', {
          attrs: { id, type: 'number', step: 1, min: c.min, max: c.max, disabled },
          props: { value },
          on: {
            input: (e) => {
              const num = Number(e.target.value);
              const ok = e.target.value !== '' && Number.isInteger(num) && (c.min === undefined || num >= c.min) && (c.max === undefined || num <= c.max);
              e.target.setAttribute('aria-invalid', String(!ok));
              if (ok) draftChange(item, { value: num });
            },
          },
        });
        const wrap = el('div', { class: 'setting-control' }, [input]);
        if (c.min !== undefined && c.max !== undefined) wrap.append(el('small', { class: 'hint', i18n: 'settings.range', i18nParams: { min: c.min, max: c.max } }));
        return wrap;
      }
      case 'boolean': {
        const input = el('input', {
          class: 'switch',
          attrs: { id, type: 'checkbox', role: 'switch', disabled },
          props: { checked: Boolean(value) },
          on: { change: (e) => draftChange(item, { value: e.target.checked }) },
        });
        return el('div', { class: 'setting-control' }, [input]);
      }
      case 'enum': {
        const select = el('select', { attrs: { id, disabled }, on: { change: (e) => draftChange(item, { value: e.target.value }) } });
        (c.options || []).forEach((option) => {
          const labelKey = item.key === 'tie_rule' ? `settings.tie_rules.${option}` : null;
          const node = el('option', { attrs: { value: option }, i18n: labelKey || undefined });
          if (!labelKey) node.textContent = option;
          if (option === value) node.selected = true;
          select.append(node);
        });
        return el('div', { class: 'setting-control' }, [select]);
      }
      case 'array':
        return arrayEditor(item, Array.isArray(value) ? value : [], disabled);
      case 'string':
      default: {
        const input = el('input', {
          attrs: { id, type: 'text', maxlength: c.maxLength, disabled },
          props: { value: value ?? '' },
          on: { input: (e) => draftChange(item, { value: e.target.value }) },
        });
        return el('div', { class: 'setting-control' }, [input]);
      }
    }
  }

  /** Список з вибором і порядком (наприклад, attribute_reveal_order). */
  function arrayEditor(item, value, disabled) {
    const c = item.constraints || {};
    const all = Array.isArray(c.items) ? c.items : value;
    let order = [...value, ...all.filter((entry) => !value.includes(entry))];
    let selected = new Set(value);
    const list = el('ol', { class: 'order-list' });
    const labelKey = (entry) => (item.key === 'attribute_reveal_order' ? `attributes.${entry}` : null);

    function commit() {
      const next = order.filter((entry) => selected.has(entry));
      const minItems = c.minItems || 0;
      list.setAttribute('aria-invalid', String(next.length < minItems));
      if (next.length >= minItems) draftChange(item, { value: next });
    }

    function render() {
      list.replaceChildren();
      order.forEach((entry, index) => {
        const checkbox = el('input', {
          attrs: { type: 'checkbox', disabled },
          props: { checked: selected.has(entry) },
          on: {
            change: (e) => {
              if (e.target.checked) selected.add(entry);
              else selected.delete(entry);
              commit();
              render();
            },
          },
        });
        const label = labelKey(entry) ? el('span', { i18n: labelKey(entry) }) : el('span', { text: entry });
        const move = (delta) => {
          const target = index + delta;
          if (target < 0 || target >= order.length) return;
          const copy = [...order];
          [copy[index], copy[target]] = [copy[target], copy[index]];
          order = copy;
          commit();
          render();
          const buttons = list.children[target] && list.children[target].querySelectorAll('button');
          if (buttons && buttons.length) buttons[delta < 0 ? 0 : 1].focus();
        };
        list.append(el('li', { class: selected.has(entry) ? '' : 'is-off' }, [
          el('label', { class: 'order-item' }, [checkbox, label]),
          el('span', { class: 'order-buttons' }, [
            el('button', {
              class: 'icon-btn',
              attrs: { type: 'button', disabled: disabled || index === 0 },
              i18nAttrs: { 'aria-label': 'settings.move_up', title: 'settings.move_up' },
              on: { click: () => move(-1) },
            }, el('span', { attrs: { 'aria-hidden': 'true' }, text: '↑' })),
            el('button', {
              class: 'icon-btn',
              attrs: { type: 'button', disabled: disabled || index === order.length - 1 },
              i18nAttrs: { 'aria-label': 'settings.move_down', title: 'settings.move_down' },
              on: { click: () => move(1) },
            }, el('span', { attrs: { 'aria-hidden': 'true' }, text: '↓' })),
          ]),
        ]));
      });
    }

    // Скидання до значення з БД після «Скасувати зміни»
    selected = new Set(value);
    render();
    return el('div', { class: 'setting-control setting-control-wide' }, [
      el('small', { class: 'hint', i18n: 'admin.settings.reveal_hint' }),
      list,
    ]);
  }

  function settingDescriptions(item) {
    const draft = state.settingsDraft[item.key] || {};
    const fields = LOCALES.map((locale) => {
      const name = `description_${locale}`;
      const id = `setting-${item.key}-${name}`;
      return el('div', { class: 'form-row' }, [
        el('label', { attrs: { for: id }, i18n: `admin.settings.${name}` }),
        el('textarea', {
          attrs: { id, rows: 2, maxlength: 1000, lang: locale },
          props: { value: Object.prototype.hasOwnProperty.call(draft, name) ? draft[name] : item[name] || '' },
          on: {
            input: (e) => {
              const text = e.target.value;
              e.target.setAttribute('aria-invalid', String(!text.trim()));
              if (text.trim()) draftChange(item, { [name]: text.trim() });
            },
          },
        }),
      ]);
    });
    return el('details', { class: 'setting-descriptions' }, [
      el('summary', { i18n: 'admin.settings.descriptions' }),
      el('div', { class: 'lang-columns' }, fields),
    ]);
  }

  function renderSettingsContent() {
    const main = $('#admin-main');
    const data = state.settings;
    const header = pageHeader('admin.settings.title', null, []);
    const hint = el('p', { class: 'muted', i18n: 'admin.settings.hint' });

    const groups = data.categories.map((category) => {
      const items = data.items.filter((item) => item.category === category);
      if (!items.length) return null;
      return el('section', { class: 'settings-group card' }, [
        el('h2', { i18n: `settings.categories.${category}` }),
        ...items.map((item) => el('div', { class: 'setting-row', dataset: { key: item.key } }, [
          el('div', { class: 'setting-info' }, [
            el('label', { class: 'setting-title', attrs: { for: `setting-${item.key}` }, i18n: settingLabelKey(item.key) }),
            locText(item, 'description', 'p', 'setting-description muted'),
            el('div', { class: 'setting-meta' }, [
              el('code', { i18n: 'admin.settings.key_label', i18nParams: { key: item.key } }),
              el('span', { class: 'badge', i18n: `settings.value_types.${item.value_type}` }),
              item.is_editable ? null : el('span', { class: 'badge badge-warning', i18n: 'admin.settings.read_only' }),
            ]),
          ]),
          settingValueEditor(item),
          settingDescriptions(item),
        ])),
      ]);
    });

    const bar = el('div', { class: 'sticky-bar' }, [
      el('span', { attrs: { id: 'settings-changes', 'aria-live': 'polite' } }),
      el('div', { class: 'page-actions' }, [
        el('button', {
          class: 'btn btn-ghost',
          attrs: { type: 'button', id: 'settings-discard' },
          i18n: 'admin.settings.discard',
          on: {
            click: () => {
              state.settingsDraft = {};
              renderSettingsContent();
            },
          },
        }),
        el('button', {
          class: 'btn btn-primary',
          attrs: { type: 'button', id: 'settings-save' },
          i18n: 'admin.settings.save_all',
          on: { click: saveSettings },
        }),
      ]),
    ]);

    main.replaceChildren(header, hint, ...groups.filter(Boolean), bar);
    updateSettingsBar();
  }

  async function renderSettings() {
    state.settings = await api('GET', '/admin/settings');
    state.settingsDraft = {};
    if (!state.route || state.route.name !== 'settings') return;
    renderSettingsContent();
  }

  async function saveSettings() {
    const changes = Object.entries(state.settingsDraft).map(([key, patch]) => ({ key, ...patch }));
    if (!changes.length) {
      toast(null, 'info', { key: 'admin.settings.no_changes' });
      return;
    }
    const save = $('#settings-save');
    save.disabled = true;
    save.setAttribute('data-i18n', 'common.saving');
    try {
      const data = await api('PUT', '/admin/settings', { settings: changes });
      state.settings = data;
      state.settingsDraft = {};
      renderSettingsContent();
      toast(null, 'success', { key: 'admin.settings.saved' });
    } catch (err) {
      toastError(err);
      const details = err.payload && err.payload.error && Array.isArray(err.payload.error.details) ? err.payload.error.details : [];
      details.forEach((detail) => {
        const key = String(detail.field || '').split('.')[0];
        const row = document.querySelector(`.setting-row[data-key="${CSS.escape(key)}"]`);
        if (row) row.classList.add('has-error');
      });
      save.disabled = false;
    } finally {
      if (document.body.contains(save)) save.setAttribute('data-i18n', 'admin.settings.save_all');
    }
  }

  // ───────────────────────────── лобі ─────────────────────────────

  function stopLobbyRefresh() {
    if (state.lobbyTimer) {
      clearInterval(state.lobbyTimer);
      state.lobbyTimer = null;
    }
  }

  async function renderLobbies() {
    const main = $('#admin-main');
    const filters = state.lobbyFilters;
    const header = pageHeader('admin.lobbies.title', null, [
      el('button', { class: 'btn', attrs: { type: 'button' }, i18n: 'common.refresh', on: { click: () => refreshLobbies() } }),
    ]);
    const toolbar = el('div', { class: 'toolbar' }, [
      el('div', { class: 'toolbar-search' }, el('input', {
        class: 'search-input',
        attrs: { type: 'search', maxlength: 64, value: filters.search },
        i18nAttrs: { placeholder: 'common.search_placeholder', 'aria-label': 'common.search' },
        on: {
          input: debounce((e) => {
            filters.search = e.target.value;
            refreshLobbies();
          }, SEARCH_DEBOUNCE_MS),
        },
      })),
      selectControl({
        labelKey: 'admin.lobbies.filter_status',
        value: filters.status,
        options: [
          { value: 'active', key: 'admin.lobbies.status_active' },
          { value: 'all', key: 'admin.lobbies.status_all' },
          ...state.meta.lobby_statuses.map((status) => ({ value: status, key: `lobby.statuses.${status}` })),
        ],
        onChange: (value) => {
          filters.status = value;
          refreshLobbies();
        },
      }),
    ]);
    main.replaceChildren(
      header,
      el('p', { class: 'muted', i18n: 'admin.lobbies.auto_refresh', i18nParams: { seconds: LOBBY_REFRESH_SECONDS } }),
      toolbar,
      el('div', { attrs: { id: 'lobbies-wrap' } })
    );
    await refreshLobbies();
    stopLobbyRefresh();
    state.lobbyTimer = setInterval(() => {
      if (document.hidden) return;
      refreshLobbies({ silent: true });
    }, LOBBY_REFRESH_SECONDS * 1000);
  }

  async function refreshLobbies({ silent = false } = {}) {
    let data;
    try {
      data = await api('GET', '/admin/lobbies', undefined, { query: { status: state.lobbyFilters.status, search: state.lobbyFilters.search, limit: 200 } });
    } catch (err) {
      if (!silent) toastError(err);
      return;
    }
    const wrap = $('#lobbies-wrap');
    if (!wrap || !state.route || state.route.name !== 'lobbies') return;
    if (!data.items.length) {
      wrap.replaceChildren(el('div', { class: 'empty-state' }, el('p', { i18n: 'admin.lobbies.empty' })));
      return;
    }
    const columns = [
      ['code', 'admin.lobbies.code'],
      ['name', 'admin.lobbies.name'],
      ['status', 'admin.lobbies.status'],
      ['phase', 'admin.lobbies.phase'],
      ['players', 'admin.lobbies.players'],
      ['round', 'admin.lobbies.round'],
      ['mode', 'admin.lobbies.mode'],
      ['owner', 'admin.lobbies.owner'],
      ['created', 'admin.lobbies.created_at'],
      ['actions', 'common.actions'],
    ];
    const body = el('tbody');
    data.items.forEach((lobby) => {
      const expanded = state.lobbyExpanded.has(lobby.id);
      const cells = {
        code: el('code', { class: 'lobby-code', text: lobby.code }),
        name: el('span', {}, [
          el('span', { text: lobby.name }),
          lobby.disaster ? el('small', { class: 'muted block' }, [locText(lobby.disaster, 'name')]) : null,
        ]),
        status: el('span', { class: `badge badge-status-${lobby.status}`, i18n: `lobby.statuses.${lobby.status}` }),
        phase: el('span', { i18n: `game.phases.${lobby.phase}` }),
        players: el('span', {}, [
          el('span', { i18n: 'admin.lobbies.players_value', i18nParams: { alive: lobby.players.alive, total: lobby.players.total, max: lobby.max_players } }),
          el('small', { class: 'muted block', i18n: 'admin.lobbies.online', i18nParams: { count: lobby.players.online } }),
        ]),
        round: lobby.total_rounds
          ? el('span', { i18n: 'admin.lobbies.round_value', i18nParams: { current: lobby.current_round, total: lobby.total_rounds } })
          : el('span', { class: 'muted', text: '—' }),
        mode: el('span', { i18n: lobby.has_host ? 'admin.lobbies.with_host' : 'admin.lobbies.without_host' }),
        owner: el('span', { text: lobby.owner ? lobby.owner.username : '—' }),
        created: dateText(lobby.created_at, 'relative'),
        actions: el('div', { class: 'row-actions' }, [
          el('button', {
            class: 'btn btn-sm btn-ghost',
            attrs: { type: 'button', 'aria-expanded': String(expanded) },
            i18n: expanded ? 'admin.lobbies.hide_players' : 'admin.lobbies.show_players',
            on: {
              click: () => {
                if (expanded) state.lobbyExpanded.delete(lobby.id);
                else state.lobbyExpanded.add(lobby.id);
                refreshLobbies({ silent: true });
              },
            },
          }),
          el('button', {
            class: 'btn btn-sm',
            attrs: { type: 'button', disabled: lobby.status === 'finished' },
            i18n: 'admin.lobbies.finish',
            on: { click: () => finishLobby(lobby) },
          }),
          el('button', {
            class: 'btn btn-sm btn-danger-ghost',
            attrs: { type: 'button' },
            i18n: 'common.delete',
            on: { click: () => deleteLobby(lobby) },
          }),
        ]),
      };
      body.append(el('tr', {}, columns.map(([name, labelKey]) => {
        const td = el('td', { dataset: { label: labelKey } }, cells[name]);
        td.setAttribute('data-i18n-data-label', labelKey);
        return td;
      })));
      if (expanded) {
        const players = el('ul', { class: 'player-list' }, lobby.player_list.map((p) => el('li', {}, [
          el('span', { class: `dot ${p.online ? 'dot-online' : 'dot-offline'}`, attrs: { 'aria-hidden': 'true' } }),
          el('strong', { text: p.nickname }),
          el('span', { class: 'badge', i18n: `game.player_statuses.${p.status}` }),
          p.is_host ? el('span', { class: 'badge', i18n: lobby.has_host ? 'lobby.host_badge' : 'lobby.owner_badge' }) : null,
          lobby.status === 'waiting' && !(lobby.has_host && p.is_host) ? el('span', { class: 'badge', i18n: p.is_ready ? 'lobby.ready' : 'lobby.not_ready' }) : null,
        ])));
        body.append(el('tr', { class: 'detail-row' }, el('td', { attrs: { colspan: columns.length } }, players)));
      }
    });
    const head = el('tr', {}, columns.map(([, labelKey]) => el('th', { attrs: { scope: 'col' }, i18n: labelKey })));
    wrap.replaceChildren(el('div', { class: 'table-scroll' }, el('table', { class: 'data-table' }, [el('thead', {}, head), body])));
  }

  async function finishLobby(lobby) {
    const ok = await confirmDialog({ key: 'admin.lobbies.finish_confirm', params: { code: lobby.code }, confirmKey: 'admin.lobbies.finish' });
    if (!ok) return;
    try {
      await api('POST', `/admin/lobbies/${lobby.id}/finish`);
      toast(null, 'success', { key: 'admin.lobbies.finished', params: { code: lobby.code } });
      refreshLobbies();
    } catch (err) {
      toastError(err);
    }
  }

  async function deleteLobby(lobby) {
    const ok = await confirmDialog({ key: 'admin.lobbies.delete_confirm', params: { code: lobby.code }, confirmKey: 'common.delete' });
    if (!ok) return;
    try {
      await api('DELETE', `/admin/lobbies/${lobby.id}`);
      state.lobbyExpanded.delete(lobby.id);
      toast(null, 'success', { key: 'admin.lobbies.deleted', params: { code: lobby.code } });
      refreshLobbies();
    } catch (err) {
      toastError(err);
    }
  }

  // ───────────────────────────── користувачі ─────────────────────────────

  async function renderUsers() {
    const main = $('#admin-main');
    const f = state.userFilters;
    const reload = () => {
      f.page = 1;
      refreshUsers();
    };
    const toolbar = el('div', { class: 'toolbar' }, [
      el('div', { class: 'toolbar-search' }, el('input', {
        class: 'search-input',
        attrs: { type: 'search', maxlength: 100, value: f.search },
        i18nAttrs: { placeholder: 'admin.users.search_placeholder', 'aria-label': 'common.search' },
        on: {
          input: debounce((e) => {
            f.search = e.target.value;
            reload();
          }, SEARCH_DEBOUNCE_MS),
        },
      })),
      selectControl({
        labelKey: 'admin.users.filter_role',
        value: f.role,
        options: [{ value: '', key: 'common.all' }, ...state.meta.user_roles.map((role) => ({ value: role, key: `profile.roles.${role}` }))],
        onChange: (value) => { f.role = value; reload(); },
      }),
      selectControl({
        labelKey: 'admin.users.filter_status',
        value: f.status,
        options: [
          { value: '', key: 'common.all' },
          { value: 'active', key: 'admin.users.active' },
          { value: 'blocked', key: 'admin.users.blocked' },
        ],
        onChange: (value) => { f.status = value; reload(); },
      }),
      selectControl({
        labelKey: 'admin.users.filter_guests',
        value: f.guests,
        options: [
          { value: '', key: 'admin.users.guests_include' },
          { value: 'exclude', key: 'admin.users.guests_exclude' },
          { value: 'only', key: 'admin.users.guests_only' },
        ],
        onChange: (value) => { f.guests = value; reload(); },
      }),
    ]);
    main.replaceChildren(pageHeader('admin.users.title'), toolbar, el('div', { attrs: { id: 'users-wrap' } }));
    await refreshUsers();
  }

  async function refreshUsers() {
    const f = state.userFilters;
    let data;
    try {
      data = await api('GET', '/admin/users', undefined, {
        query: { search: f.search, role: f.role, status: f.status, guests: f.guests, page: f.page, limit: 50, sort: f.sort, order: f.order },
      });
    } catch (err) {
      toastError(err);
      return;
    }
    const wrap = $('#users-wrap');
    if (!wrap) return;
    if (!data.items.length) {
      wrap.replaceChildren(el('div', { class: 'empty-state' }, el('p', { i18n: 'common.no_results' })));
      return;
    }
    const columns = [
      ['id', 'admin.fields.id', 'id'],
      ['username', 'admin.users.username', 'username'],
      ['email', 'admin.users.email', 'email'],
      ['role', 'admin.users.role', 'role'],
      ['locale', 'admin.users.locale', null],
      ['status', 'admin.users.status', 'is_active'],
      ['lobby', 'admin.users.current_lobby', null],
      ['last_login', 'admin.users.last_login', 'last_login'],
      ['created', 'admin.users.created_at', 'created_at'],
      ['actions', 'common.actions', null],
    ];
    const head = el('tr', {}, columns.map(([, labelKey, sort]) => {
      const th = el('th', { attrs: { scope: 'col' } });
      if (!sort) {
        th.append(el('span', { i18n: labelKey }));
        return th;
      }
      const active = f.sort === sort;
      if (active) th.setAttribute('aria-sort', f.order === 'asc' ? 'ascending' : 'descending');
      th.append(el('button', {
        class: `th-sort${active ? ' is-active' : ''}`,
        attrs: { type: 'button' },
        on: {
          click: () => {
            if (active) f.order = f.order === 'asc' ? 'desc' : 'asc';
            else {
              f.sort = sort;
              f.order = 'asc';
            }
            refreshUsers();
          },
        },
      }, [
        el('span', { i18n: labelKey }),
        el('span', { class: 'sort-indicator', attrs: { 'aria-hidden': 'true' }, text: active ? (f.order === 'asc' ? '▲' : '▼') : '↕' }),
      ]));
      return th;
    }));

    const body = el('tbody');
    data.items.forEach((user) => {
      const isSelf = state.user && user.id === state.user.id;
      const cells = {
        id: el('span', { text: user.id }),
        username: el('span', { class: 'user-cell' }, [
          el('span', { class: 'avatar-dot', attrs: { 'aria-hidden': 'true' }, props: { style: `background:${/^#[0-9a-f]{6}$/i.test(user.avatar_color) ? user.avatar_color : '#888'}` } }),
          el('strong', { text: user.username }),
          user.is_guest ? el('span', { class: 'badge', i18n: 'admin.users.guest' }) : null,
          isSelf ? el('span', { class: 'badge badge-accent', i18n: 'admin.users.you' }) : null,
        ]),
        email: el('span', { text: user.email || '—' }),
        role: el('span', { class: `badge badge-role-${user.role}`, i18n: `profile.roles.${user.role}` }),
        locale: el('span', { text: String(user.locale || '').toUpperCase() }),
        status: el('span', { class: `badge ${user.is_active ? 'badge-ok' : 'badge-bad'}`, i18n: user.is_active ? 'admin.users.active' : 'admin.users.blocked' }),
        lobby: user.current_lobby
          ? el('span', {}, [el('code', { text: user.current_lobby.code }), ' ', el('small', { class: 'muted', i18n: `lobby.statuses.${user.current_lobby.status}` })])
          : el('span', { class: 'muted', text: '—' }),
        last_login: user.last_login ? dateText(user.last_login, 'relative') : el('span', { class: 'muted', i18n: 'admin.users.never' }),
        created: dateText(user.created_at, 'date'),
        actions: el('div', { class: 'row-actions' }, [
          el('button', {
            class: `btn btn-sm ${user.is_active ? 'btn-danger-ghost' : ''}`,
            attrs: { type: 'button', disabled: isSelf },
            i18n: user.is_active ? 'admin.users.block' : 'admin.users.unblock',
            i18nAttrs: isSelf ? { title: 'admin.users.cannot_change_self' } : null,
            on: { click: () => updateUser(user, { is_active: !user.is_active }) },
          }),
          el('button', {
            class: 'btn btn-sm',
            attrs: { type: 'button', disabled: isSelf || (user.is_guest && user.role !== 'admin') },
            i18n: user.role === 'admin' ? 'admin.users.make_player' : 'admin.users.make_admin',
            i18nAttrs: isSelf
              ? { title: 'admin.users.cannot_change_self' }
              : user.is_guest && user.role !== 'admin' ? { title: 'admin.users.guest_cannot_be_admin' } : null,
            on: { click: () => updateUser(user, { role: user.role === 'admin' ? 'player' : 'admin' }) },
          }),
        ]),
      };
      body.append(el('tr', { class: user.is_active ? '' : 'is-inactive' }, columns.map(([name, labelKey]) => {
        const td = el('td', { dataset: { label: labelKey } }, cells[name]);
        td.setAttribute('data-i18n-data-label', labelKey);
        return td;
      })));
    });

    wrap.replaceChildren(
      el('p', { class: 'muted', i18n: 'admin.table.total', i18nParams: { count: data.total } }),
      el('div', { class: 'table-scroll' }, el('table', { class: 'data-table' }, [el('thead', {}, head), body])),
      pagination(data, (page) => {
        state.userFilters.page = page;
        refreshUsers();
      })
    );
  }

  async function updateUser(user, changes) {
    let confirmation;
    if (changes.is_active === false) confirmation = { key: 'admin.users.block_confirm', params: { username: user.username }, confirmKey: 'admin.users.block' };
    else if (changes.is_active === true) confirmation = { key: 'admin.users.unblock_confirm', params: { username: user.username }, confirmKey: 'admin.users.unblock', danger: false };
    else confirmation = {
      key: 'admin.users.role_confirm',
      params: { username: user.username, role: { key: `profile.roles.${changes.role}` } },
      danger: changes.role === 'admin',
    };
    const ok = await confirmDialog(confirmation);
    if (!ok) return;
    try {
      await api('PATCH', `/admin/users/${user.id}`, changes);
      toast(null, 'success', { key: 'admin.users.updated', params: { username: user.username } });
      refreshUsers();
    } catch (err) {
      toastError(err);
    }
  }

  // ───────────────────────────── статистика ─────────────────────────────

  function statCard(labelKey, value) {
    return el('div', { class: 'stat-card' }, [
      el('span', { class: 'stat-value' }, numText(value)),
      el('span', { class: 'stat-label', i18n: labelKey }),
    ]);
  }

  async function renderStats() {
    const data = await api('GET', '/admin/stats');
    if (!state.route || state.route.name !== 'stats') return;
    const main = $('#admin-main');
    const header = pageHeader('admin.stats.title', null, [
      el('button', { class: 'btn', attrs: { type: 'button' }, i18n: 'common.refresh', on: { click: () => renderStats().catch(toastError) } }),
    ]);
    const updated = el('p', { class: 'muted' }, [dateText(data.generated_at, 'full', 'admin.stats.updated_at')]);

    const cards = el('div', { class: 'stat-grid' }, [
      statCard('admin.stats.users_total', data.users.total),
      statCard('admin.stats.guests_total', data.users.guests),
      statCard('admin.stats.admins_total', data.users.admins),
      statCard('admin.stats.blocked_total', data.users.blocked),
      statCard('admin.stats.new_24h', data.users.new_24h),
      statCard('admin.stats.active_24h', data.users.active_24h),
      statCard('admin.stats.lobbies_active', data.lobbies.active),
      statCard('admin.stats.games_playing', data.lobbies.games_playing),
      statCard('admin.stats.games_finished', data.lobbies.games_finished),
      statCard('admin.stats.games_finished_24h', data.lobbies.games_finished_24h),
      statCard('admin.stats.players_online', data.players_online),
      statCard('admin.stats.sockets_connected', data.sockets_connected),
      statCard('admin.stats.messages_total', data.messages_total),
      statCard('admin.stats.rounds_total', data.rounds_total),
      statCard('admin.stats.votes_total', data.votes_total),
      statCard('admin.stats.dictionary_entries', data.dictionary_entries),
      statCard('admin.stats.settings_total', data.settings_total),
    ]);

    const dictRows = Object.entries(data.dictionaries).map(([key, info]) => el('tr', {}, [
      el('td', {}, el('a', { attrs: { href: `#/dict/${key}` }, i18n: info.label_key })),
      el('td', { class: 'num' }, numText(info.total)),
      el('td', { class: 'num' }, numText(info.active)),
    ]));
    const dictTable = el('section', { class: 'card' }, [
      el('h2', { i18n: 'admin.stats.by_dictionary' }),
      el('div', { class: 'table-scroll' }, el('table', { class: 'data-table compact' }, [
        el('thead', {}, el('tr', {}, [
          el('th', { attrs: { scope: 'col' }, i18n: 'admin.stats.dictionary' }),
          el('th', { class: 'num', attrs: { scope: 'col' }, i18n: 'admin.stats.total' }),
          el('th', { class: 'num', attrs: { scope: 'col' }, i18n: 'admin.stats.active' }),
        ])),
        el('tbody', {}, dictRows),
      ])),
    ]);

    const lobbyRows = Object.entries(data.lobbies.by_status).map(([status, count]) => el('tr', {}, [
      el('td', {}, el('span', { class: `badge badge-status-${status}`, i18n: `lobby.statuses.${status}` })),
      el('td', { class: 'num' }, numText(count)),
    ]));
    const lobbyTable = el('section', { class: 'card' }, [
      el('h2', { i18n: 'admin.stats.lobbies_by_status' }),
      el('table', { class: 'data-table compact' }, el('tbody', {}, lobbyRows)),
      el('h2', { i18n: 'admin.stats.server' }),
      el('p', { i18n: 'admin.stats.uptime', i18nParams: { value: formatUptime(data.server.uptime_seconds) } }),
      el('p', { i18n: 'admin.stats.memory', i18nParams: { mb: data.server.memory_mb } }),
      el('p', { class: 'muted', text: `Node.js ${data.server.node}` }),
    ]);

    main.replaceChildren(header, updated, cards, el('div', { class: 'two-columns' }, [dictTable, lobbyTable]));
  }

  /** Час роботи як параметр-ключ, щоб він теж перекладався при зміні мови. */
  function formatUptime(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return { key: 'status.uptime_value', params: { h, m, s } };
  }

  // ───────────────────────────── зміна мови ─────────────────────────────

  i18n.onChange(() => {
    document.querySelectorAll('[data-l10n-uk]').forEach(updateLocText);
    document.querySelectorAll('[data-date]').forEach(updateDateText);
    document.querySelectorAll('[data-num]').forEach((node) => {
      const style = node.dataset.numStyle;
      node.textContent = i18n.formatNumber(Number(node.dataset.num), style ? { style } : undefined);
    });
    // Сортування за назвою прив'язане до мови інтерфейсу
    if (state.route && state.route.name === 'dict') {
      const ls = listState(state.route.key);
      if (/^name_/.test(ls.sort) && ls.sort !== `name_${i18n.locale}`) {
        ls.sort = `name_${i18n.locale}`;
        refreshDictionaryTable(state.route.key);
      }
    }
  });

  // ───────────────────────────── події ─────────────────────────────

  $('#login-form').addEventListener('submit', login);
  $('#logout-btn').addEventListener('click', logout);
  $('#toggle-password').addEventListener('click', (event) => {
    const input = $('#login-password');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    const button = event.currentTarget;
    button.setAttribute('aria-pressed', String(show));
    button.setAttribute('data-i18n-aria-label', show ? 'auth.hide_password' : 'auth.show_password');
    button.setAttribute('data-i18n-title', show ? 'auth.hide_password' : 'auth.show_password');
  });
  $('#nav-toggle').addEventListener('click', () => setNavOpen(!$('#admin-nav').classList.contains('is-open')));

  const recordForm = $('#record-form');
  recordForm.addEventListener('submit', submitRecord);
  recordForm.addEventListener('input', (event) => {
    state.formDirty = true;
    const row = event.target.closest('[data-field]');
    if (row && row.classList.contains('has-error')) setFieldError(row.dataset.field, null);
  });
  recordForm.addEventListener('change', () => { state.formDirty = true; });
  document.querySelectorAll('#record-modal [data-modal-close]').forEach((button) => {
    button.addEventListener('click', () => closeRecordModal(false));
  });
  $('#record-modal').addEventListener('cancel', (event) => {
    event.preventDefault();
    closeRecordModal(false);
  });

  global.addEventListener('hashchange', handleRoute);
  global.addEventListener('beforeunload', (event) => {
    if (state.formDirty || hasSettingsChanges()) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  global.addEventListener('i18n:profile-sync-error', () => toast(null, 'warning', { key: 'lang.sync_failed' }));
  // Інша вкладка вийшла з адмінки або увійшла під іншим акаунтом
  global.addEventListener('storage', (event) => {
    if (event.key !== TOKEN_KEY) return;
    if (!event.newValue && state.user) {
      state.token = null;
      state.user = null;
      showLogin('auth.session_expired');
    } else if (event.newValue && event.newValue !== state.token) {
      state.token = event.newValue;
      restoreSession();
    }
  });

  restoreSession();
})(window);

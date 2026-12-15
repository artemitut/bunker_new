'use strict';

/**
 * ui — рендер екранів «Бункера» без фреймворків.
 * Екрани: auth → home → lobby → game → final. Компоненти: шапка, чат (загальний і спостерігачів),
 * картка гравця, мій персонаж із кнопками розкриття, меню карток дій, панель ведучого,
 * оверлеї (голосування, результати, виключення, події, переможці, підтвердження), тости.
 *
 * Увесь текст інтерфейсу — через t()/data-i18n; ігровий контент — через i18n.localize().
 * Користувацький текст (чат, нікнейми) вставляється лише як textContent (захист від XSS).
 * Дії користувача передаються в app через ui.init(actions).
 */
(function initUi(global) {
  const document = global.document;
  const store = global.gameStore;
  const i18n = global.i18n;
  const t = (key, params) => i18n.t(key, params);

  const SCREENS = ['loading', 'auth', 'home', 'lobby', 'game', 'final'];
  const TIMER_WARNING_SECONDS = 10;
  const HOST_TIMER_STEP = 30;

  let actions = {};
  let currentScreen = 'loading';
  let tickHandle = null;
  const warnedTimers = new Set();
  const overlays = [];
  const chatMounts = new Map();

  // ---------------------------------------------------------------- DOM helpers

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  /**
   * h('button', { class: 'btn', i18n: 'common.ok', on: { click } }, ...children)
   * props: class, text, i18n, i18nParams, i18nAttrs {attr: key}, attrs, dataset, on, hidden, style.
   */
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    Object.entries(props || {}).forEach(([key, value]) => {
      if (value === undefined || value === null || value === false) return;
      switch (key) {
        case 'class': el.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : value; break;
        case 'text': el.textContent = String(value); break;
        case 'i18n': el.setAttribute('data-i18n', value); break;
        case 'i18nParams': el.setAttribute('data-i18n-params', JSON.stringify(value)); break;
        case 'i18nAttrs': Object.entries(value).forEach(([attr, k]) => el.setAttribute(`data-i18n-${attr}`, k)); break;
        case 'attrs': Object.entries(value).forEach(([attr, v]) => {
          if (v !== undefined && v !== null && v !== false) el.setAttribute(attr, v === true ? '' : String(v));
        }); break;
        case 'dataset': Object.entries(value).forEach(([k, v]) => { el.dataset[k] = String(v); }); break;
        case 'on': Object.entries(value).forEach(([evt, fn]) => el.addEventListener(evt, fn)); break;
        case 'style': Object.entries(value).forEach(([prop, v]) => el.style.setProperty(prop, v)); break;
        case 'hidden': el.hidden = Boolean(value); break;
        default: el.setAttribute(key, value === true ? '' : String(value));
      }
    });
    appendChildren(el, children);
    if (props && (props.i18n || props.i18nAttrs)) i18n.translateElement(el);
    return el;
  }

  function appendChildren(el, children) {
    children.flat(Infinity).forEach((child) => {
      if (child === null || child === undefined || child === false) return;
      el.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
    });
  }

  function clear(el) {
    while (el && el.firstChild) el.removeChild(el.firstChild);
    return el;
  }

  function replaceChildren(el, ...children) {
    clear(el);
    appendChildren(el, children);
    return el;
  }

  /** Встановлює data-i18n (+params) і одразу перекладає. */
  function setI18n(el, key, params) {
    if (!el) return;
    if (!key) {
      el.removeAttribute('data-i18n');
      el.removeAttribute('data-i18n-params');
      el.textContent = '';
      return;
    }
    el.setAttribute('data-i18n', key);
    if (params) el.setAttribute('data-i18n-params', JSON.stringify(params));
    else el.removeAttribute('data-i18n-params');
    i18n.translateElement(el);
  }

  function setText(el, text) {
    if (el) {
      el.removeAttribute('data-i18n');
      el.textContent = text === null || text === undefined ? '' : String(text);
    }
  }

  async function withBusy(button, fn) {
    if (button) {
      if (button.classList.contains('is-busy')) return undefined;
      button.classList.add('is-busy');
      button.setAttribute('aria-busy', 'true');
    }
    try {
      return await fn();
    } finally {
      if (button) {
        button.classList.remove('is-busy');
        button.removeAttribute('aria-busy');
      }
    }
  }

  function callAction(name, ...args) {
    const fn = actions[name];
    if (typeof fn !== 'function') return Promise.resolve(undefined);
    return Promise.resolve(fn(...args));
  }

  // ---------------------------------------------------------------- formatting

  const THEME_CATEGORIES = ['military', 'biological', 'cosmic', 'natural', 'climate', 'technological'];

  const initialOf = (name) => (String(name || '?').trim()[0] || '?').toUpperCase();

  /**
   * Дані для SVG-портрета (js/portrait.js): власний персонаж — повністю, чужі — лише відкриті біологія й професія.
   * Поза грою (лобі) та для ведучого портрета немає — лишається кружечок з ініціалом.
   */
  function portraitData(player) {
    if (!player || !global.portrait || !store.state || !store.state.game) return null;
    const lobby = store.lobby();
    if (!lobby || lobby.status === 'waiting') return null;
    if (lobby.has_host && player.is_host) return null;
    const own = store.sameId(player.id, store.myPlayerId()) && !store.isGameHost() ? store.myCharacter() : null;
    const source = own && Object.keys(own).length ? own : (player.revealed || {});
    const biology = source.biology || null;
    const profession = source.profession || null;
    return {
      seed: `${player.id}:${player.nickname || ''}`,
      gender: biology ? biology.gender : null,
      age: biology ? biology.age : null,
      category: profession ? profession.category : null,
    };
  }

  function avatar(player, size = '') {
    const data = portraitData(player);
    const el = h('span', {
      class: ['avatar', size && `avatar--${size}`, data && 'avatar--portrait'],
      style: { '--avatar': (player && player.avatar_color) || '#4f8cff' },
      attrs: { 'aria-hidden': 'true' },
      text: data ? null : initialOf(player && player.nickname),
    });
    if (data) el.appendChild(global.portrait.build(data));
    return el;
  }

  /** Значення характеристики поточною мовою. */
  function attributeValue(attribute, snap) {
    if (!snap) return '';
    if (attribute === 'biology' && snap.gender) {
      const gender = t(`attributes.genders.${snap.gender}`);
      const orientation = snap.orientation ? t(`attributes.orientations.${snap.orientation}`) : '';
      if (snap.age !== undefined && snap.age !== null) {
        return t('attributes.biology_value', { gender, age: t('attributes.age_value', { age: Number(snap.age) }), orientation });
      }
      return i18n.formatList([gender, orientation].filter(Boolean));
    }
    return i18n.localize(snap, 'name');
  }

  /** Додаткові позначки характеристики (тяжкість, тригер, категорія, рідкість…). */
  function attributeMeta(attribute, snap) {
    if (!snap) return [];
    const badges = [];
    if (snap.rarity && snap.rarity !== 'common') {
      badges.push(h('span', { class: ['badge', 'badge--muted', `rarity-${snap.rarity}`], text: t(`rarity.${snap.rarity}`) }));
    }
    if (attribute === 'health' && snap.severity) {
      badges.push(h('span', {
        class: ['badge', snap.severity === 'healthy' ? 'badge--ok' : ['severe', 'critical'].includes(snap.severity) ? 'badge--danger' : 'badge--warn'],
        text: t(`attributes.health_severities.${snap.severity}`),
      }));
      if (snap.is_contagious) badges.push(h('span', { class: 'badge badge--danger', text: t('attributes.contagious') }));
    }
    if (attribute === 'phobia') {
      if (snap.severity) badges.push(h('span', { class: 'badge badge--warn', text: `${t('attributes.severity')}: ${t(`attributes.phobia_severities.${snap.severity}`)}` }));
      const trigger = i18n.localize(snap, 'trigger');
      if (trigger) badges.push(h('span', { class: 'badge badge--muted', text: `${t('attributes.trigger')}: ${trigger}` }));
    }
    if (attribute === 'trait' && snap.trait_type) {
      badges.push(h('span', {
        class: ['badge', snap.trait_type === 'positive' ? 'badge--ok' : snap.trait_type === 'negative' ? 'badge--danger' : 'badge--muted'],
        text: t(`attributes.trait_types.${snap.trait_type}`),
      }));
    }
    if (attribute === 'profession' && snap.category) {
      badges.push(h('span', { class: 'badge badge--primary', text: t(`attributes.profession_categories.${snap.category}`) }));
    }
    if (attribute === 'skill' && snap.category) {
      badges.push(h('span', { class: 'badge badge--primary', text: t(`attributes.skill_categories.${snap.category}`) }));
    }
    if ((attribute === 'profession' || attribute === 'skill') && Number.isFinite(Number(snap.usefulness_score))) {
      badges.push(h('span', { class: 'badge badge--muted', text: t('attributes.usefulness', { score: Number(snap.usefulness_score) }) }));
    }
    return badges;
  }

  function attributeLabel(attribute) {
    return t(`attributes.${attribute}`);
  }

  function playerName(id) {
    const player = store.playerById(id);
    return player ? player.nickname : t('common.unknown');
  }

  function cardIcon(card) {
    const icon = card && typeof card.icon === 'string' ? card.icon.trim() : '';
    return icon && icon.length <= 8 ? icon : '🃏';
  }

  // ---------------------------------------------------------------- screens

  function showScreen(name) {
    if (!SCREENS.includes(name)) return;
    const changed = currentScreen !== name;
    currentScreen = name;
    $$('main [data-screen]').forEach((section) => {
      section.hidden = section.dataset.screen !== name;
    });
    document.body.classList.remove('is-loading');
    document.body.dataset.currentScreen = name;
    // Тема катастрофи діє лише за ігровим столом і на фінальному екрані
    if (name !== 'game' && name !== 'final') delete document.body.dataset.disasterTheme;
    updateSpectatorMode();
    if (changed && name !== 'loading') {
      const heading = $(`[data-screen="${name}"] h1`);
      if (heading) {
        heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
      }
      global.scrollTo({ top: 0 });
    }
    render();
  }

  function updateSpectatorMode() {
    const spectator = ['game', 'final'].includes(currentScreen) && store.isSpectator() && !store.isFinished();
    document.body.classList.toggle('is-spectator', spectator && currentScreen === 'game');
  }

  // ---------------------------------------------------------------- header & connection

  function renderHeader() {
    const user = store.user;
    $('#user-chip').hidden = !user;
    $('#btn-logout').hidden = !user;
    $('#btn-card-catalog').hidden = !user;
    if (!user) return;
    const avatarEl = $('#user-avatar');
    avatarEl.style.setProperty('--avatar', user.avatar_color || '#4f8cff');
    avatarEl.textContent = initialOf(user.username);
    setText($('#user-name'), user.username);
    $('#user-guest-badge').hidden = !user.is_guest;
  }

  let connectionHideTimer = null;

  /** Банер стану з'єднання (connecting / reconnecting / connected / failed / offline). */
  function setConnectionStatus({ status, attempt, restored }) {
    const banner = $('#connection-banner');
    const text = $('#connection-text');
    const reload = $('#btn-reload');
    global.clearTimeout(connectionHideTimer);
    banner.classList.remove('is-error', 'is-ok');
    reload.hidden = true;

    if (status === 'connected') {
      if (restored) {
        banner.hidden = false;
        banner.classList.add('is-ok');
        setI18n(text, 'connection.restored');
        connectionHideTimer = global.setTimeout(() => { banner.hidden = true; }, 3500);
      } else {
        banner.hidden = true;
      }
      return;
    }
    if (status === 'disconnected') {
      banner.hidden = true;
      return;
    }
    banner.hidden = false;
    if (status === 'connecting') setI18n(text, 'connection.connecting');
    else if (status === 'reconnecting') {
      if (global.navigator.onLine === false) setI18n(text, 'connection.offline');
      else if (attempt) setI18n(text, 'connection.reconnecting_attempt', { attempt });
      else setI18n(text, 'connection.lost');
    } else if (status === 'failed') {
      banner.classList.add('is-error');
      setI18n(text, 'connection.failed');
      reload.hidden = false;
    }
  }

  // ---------------------------------------------------------------- toasts & announcer

  const TOAST_ICONS = { success: '✔', error: '⚠', warning: '⏳', info: 'ℹ' };

  /**
   * toast({ type, key, params, text, title, timeout })
   * Текст за ключем перекладається повторно при зміні мови (data-i18n).
   */
  function toast(options = {}) {
    const { type = 'info', key, params, text, titleKey, timeout = type === 'error' ? 7000 : 4500 } = options;
    const container = $('#toasts');
    const body = h('div', { class: 'toast__body' });
    if (titleKey) body.appendChild(h('strong', { class: 'toast__title', i18n: titleKey }));
    body.appendChild(key ? h('span', { class: 'toast__text', i18n: key, i18nParams: params || undefined }) : h('span', { class: 'toast__text', text: text || '' }));
    const el = h('div', {
      class: ['toast', `toast--${type}`],
      attrs: { role: type === 'error' ? 'alert' : 'status' },
    },
    h('span', { class: 'toast__icon', attrs: { 'aria-hidden': 'true' }, text: TOAST_ICONS[type] || TOAST_ICONS.info }),
    body,
    h('button', {
      type: 'button',
      class: 'toast__close',
      i18nAttrs: { 'aria-label': 'toast.dismiss' },
      text: '×',
      on: { click: () => dismiss() },
    }));

    let timer = null;
    function dismiss() {
      global.clearTimeout(timer);
      el.classList.add('is-leaving');
      global.setTimeout(() => el.remove(), 200);
    }
    container.appendChild(el);
    while (container.children.length > 5) container.firstElementChild.remove();
    if (timeout > 0) timer = global.setTimeout(dismiss, timeout);
    el.addEventListener('mouseenter', () => global.clearTimeout(timer));
    el.addEventListener('mouseleave', () => {
      if (timeout > 0) timer = global.setTimeout(dismiss, 2500);
    });
    return dismiss;
  }

  function toastError(error) {
    return toast({ type: 'error', text: i18n.errorMessage(error && error.toPayload ? error.toPayload() : error) });
  }

  function announce(text) {
    const el = $('#sr-announcer');
    el.textContent = '';
    global.setTimeout(() => { el.textContent = text; }, 50);
  }

  // ---------------------------------------------------------------- overlays

  /**
   * Модальне вікно з фокус-пасткою.
   * openOverlay({ id, variant, icon, titleKey, titleParams, title, render(body), actions:[{key, params, class, onClick, autofocus}],
   *               dismissible=true, wide, onClose, live })
   *  - render(body) викликається при відкритті, зміні мови та (якщо live) при кожній зміні стору.
   */
  function openOverlay(options) {
    const existing = options.id ? overlays.find((o) => o.id === options.id) : null;
    if (existing) {
      existing.options = { ...existing.options, ...options };
      existing.rerender();
      return existing;
    }

    const root = $('#overlay-root');
    const titleId = `overlay-title-${Math.random().toString(36).slice(2, 8)}`;
    const previousFocus = document.activeElement;
    const titleEl = h('h2', { class: 'overlay__title', id: titleId });
    const iconEl = h('div', { class: 'overlay__icon', attrs: { 'aria-hidden': 'true' } });
    const body = h('div', { class: 'overlay__body' });
    const actionsEl = h('div', { class: 'overlay__actions' });
    const closeBtn = h('button', {
      type: 'button',
      class: 'btn btn--ghost btn--icon overlay__close',
      i18nAttrs: { 'aria-label': 'a11y.close_overlay' },
      text: '×',
    });
    const dialog = h('div', {
      class: ['overlay__dialog', options.wide && 'overlay__dialog--wide'],
      attrs: { role: options.alert ? 'alertdialog' : 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    }, closeBtn, iconEl, titleEl, body, actionsEl);
    const el = h('div', { class: ['overlay', options.variant && `overlay--${options.variant}`] }, dialog);

    const overlay = {
      id: options.id || null,
      options,
      el,
      body,
      closed: false,
      close(result) {
        if (overlay.closed) return;
        overlay.closed = true;
        el.remove();
        const index = overlays.indexOf(overlay);
        if (index >= 0) overlays.splice(index, 1);
        if (typeof overlay.options.onClose === 'function') overlay.options.onClose(result);
        const top = overlays[overlays.length - 1];
        if (top) focusFirst(top.el);
        else if (previousFocus && document.contains(previousFocus)) previousFocus.focus({ preventScroll: true });
        document.body.classList.toggle('has-overlay', overlays.length > 0);
      },
      rerender() {
        const o = overlay.options;
        iconEl.textContent = o.icon || '';
        iconEl.hidden = !o.icon;
        if (o.titleKey) setI18n(titleEl, o.titleKey, o.titleParams);
        else setText(titleEl, o.title || '');
        closeBtn.hidden = o.dismissible === false;
        clear(body);
        if (typeof o.render === 'function') o.render(body, overlay);
        clear(actionsEl);
        (o.actions || []).forEach((action) => {
          const btn = h('button', {
            type: 'button',
            class: ['btn', action.class || 'btn--primary'],
            i18n: action.key,
            i18nParams: action.params,
            on: {
              click: async () => {
                if (typeof action.onClick === 'function') {
                  const keepOpen = await withBusy(btn, () => action.onClick(overlay));
                  if (keepOpen === true) return;
                }
                overlay.close(action.value);
              },
            },
          });
          if (action.disabled) btn.disabled = true;
          if (action.autofocus) btn.dataset.autofocus = 'true';
          actionsEl.appendChild(btn);
        });
        actionsEl.hidden = actionsEl.children.length === 0;
      },
    };

    closeBtn.addEventListener('click', () => overlay.close());
    el.addEventListener('mousedown', (event) => {
      if (event.target === el && overlay.options.dismissible !== false) overlay.close();
    });
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && overlay.options.dismissible !== false) {
        event.stopPropagation();
        overlay.close();
      } else if (event.key === 'Tab') {
        trapFocus(event, dialog);
      }
    });

    overlays.push(overlay);
    overlay.rerender();
    root.appendChild(el);
    document.body.classList.add('has-overlay');
    focusFirst(el);
    return overlay;
  }

  function focusables(root) {
    return $$('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', root)
      .filter((el) => !el.hidden && el.offsetParent !== null);
  }

  function focusFirst(root) {
    global.requestAnimationFrame(() => {
      const preferred = $('[data-autofocus="true"]', root) || $('[aria-pressed="true"]', root);
      const list = focusables(root);
      const target = preferred || list.find((el) => !el.classList.contains('overlay__close')) || list[0];
      if (target) target.focus({ preventScroll: true });
    });
  }

  function trapFocus(event, dialog) {
    const list = focusables(dialog);
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function closeOverlay(id) {
    const overlay = overlays.find((o) => o.id === id);
    if (overlay) overlay.close();
  }

  function closeAllOverlays() {
    overlays.slice().forEach((overlay) => overlay.close());
  }

  function rerenderOverlays({ liveOnly = false } = {}) {
    overlays.forEach((overlay) => {
      if (!liveOnly || overlay.options.live) overlay.rerender();
    });
  }

  /** Діалог підтвердження. Повертає Promise<boolean>. */
  function confirmDialog({ key, params, titleKey = 'common.are_you_sure', confirmKey = 'common.confirm', danger = false }) {
    return new Promise((resolve) => {
      let answered = false;
      openOverlay({
        variant: 'confirm',
        alert: true,
        titleKey,
        render: (body) => body.appendChild(h('p', { i18n: key, i18nParams: params })),
        actions: [
          { key: 'common.cancel', class: 'btn--ghost', onClick: () => { answered = true; resolve(false); } },
          { key: confirmKey, class: danger ? 'btn--danger' : 'btn--primary', autofocus: true, onClick: () => { answered = true; resolve(true); } },
        ],
        onClose: () => {
          if (!answered) resolve(false);
        },
      });
    });
  }

  // ---------------------------------------------------------------- auth

  function setAuthTab(name) {
    $$('[role="tab"][data-auth-tab]').forEach((tab) => {
      const active = tab.dataset.authTab === name;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    ['login', 'register', 'guest'].forEach((panel) => {
      $(`#panel-${panel}`).hidden = panel !== name;
    });
    const firstInput = $(`#panel-${name} input`);
    if (firstInput && currentScreen === 'auth') firstInput.focus({ preventScroll: true });
  }

  function formError(form, error) {
    const el = $('[data-form-error]', form);
    if (!el) return;
    if (!error) {
      el.textContent = '';
      $$('[aria-invalid]', form).forEach((input) => input.removeAttribute('aria-invalid'));
      return;
    }
    if (typeof error === 'string') setI18n(el, error);
    else if (error.key) setI18n(el, error.key, error.params);
    else setText(el, i18n.errorMessage(error.toPayload ? error.toPayload() : error));
    const details = error && error.details;
    if (Array.isArray(details)) {
      details.forEach((detail) => {
        const input = detail && detail.field ? $(`[name="${CSS.escape(detail.field)}"]`, form) : null;
        if (input) input.setAttribute('aria-invalid', 'true');
      });
    }
    if (error && error.field) {
      const input = $(`[name="${CSS.escape(error.field)}"]`, form);
      if (input) {
        input.setAttribute('aria-invalid', 'true');
        input.focus();
      }
    }
  }

  function bindAuth() {
    $$('[data-auth-tab]').forEach((btn) => btn.addEventListener('click', () => setAuthTab(btn.dataset.authTab)));
    const tablist = $('.screen--auth [role="tablist"]');
    tablist.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const tabs = $$('[role="tab"]', tablist);
      const index = tabs.indexOf(document.activeElement);
      let next = index;
      if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
      if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = tabs.length - 1;
      event.preventDefault();
      setAuthTab(tabs[next].dataset.authTab);
      tabs[next].focus();
    });

    $$('[data-toggle-password]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = document.getElementById(btn.dataset.togglePassword);
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.setAttribute('aria-pressed', String(show));
        btn.setAttribute('data-i18n-aria-label', show ? 'auth.hide_password' : 'auth.show_password');
        i18n.translateElement(btn);
      });
    });

    const submit = (formId, validate, action) => {
      const form = $(formId);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        formError(form, null);
        const values = Object.fromEntries(new FormData(form).entries());
        Object.keys(values).forEach((k) => { values[k] = typeof values[k] === 'string' ? values[k].trim() : values[k]; });
        const problem = validate(values);
        if (problem) {
          formError(form, problem);
          return;
        }
        const button = $('button[type="submit"]', form);
        const error = await withBusy(button, () => callAction(action, values));
        if (error) formError(form, error);
      });
    };

    submit('#form-login', (v) => {
      if (!v.login) return { key: 'auth.validation.username_required', field: 'login' };
      if (!v.password) return { key: 'auth.validation.password_required', field: 'password' };
      return null;
    }, 'login');

    submit('#form-register', (v) => {
      if (!v.username) return { key: 'auth.validation.username_required', field: 'username' };
      if (!/^[\p{L}\p{N}_.-]{3,32}$/u.test(v.username)) return { key: 'auth.validation.username_invalid', field: 'username' };
      if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return { key: 'auth.validation.email_invalid', field: 'email' };
      if (!v.password) return { key: 'auth.validation.password_required', field: 'password' };
      if (v.password.length < 6) return { key: 'auth.validation.password_short', params: { min: 6 }, field: 'password' };
      if (v.password !== v.password2) return { key: 'auth.validation.passwords_mismatch', field: 'password2' };
      return null;
    }, 'register');

    submit('#form-guest', (v) => {
      if (v.nickname && v.nickname.length > 24) return { key: 'validation.nickname', field: 'nickname' };
      return null;
    }, 'guest');
  }

  // ---------------------------------------------------------------- home

  let currentLobbyHint = null;

  function setRejoinHint(state) {
    currentLobbyHint = state && state.lobby && state.lobby.status !== 'finished' ? state.lobby : null;
    if (currentScreen === 'home') renderHome();
  }

  function renderHome() {
    const user = store.user;
    if (user) setI18n($('#home-greeting'), 'home.greeting', { username: user.username });
    const banner = $('#rejoin-banner');
    banner.hidden = !currentLobbyHint;
    if (currentLobbyHint) setI18n($('#rejoin-text'), 'home.rejoin_desc', { name: currentLobbyHint.name, code: currentLobbyHint.code });
    const nameInput = $('#create-name');
    if (user && !nameInput.value) {
      nameInput.setAttribute('data-i18n-placeholder', 'home.create_form.name_default');
      nameInput.setAttribute('data-i18n-params', JSON.stringify({ username: user.username }));
      i18n.translateElement(nameInput);
    }
  }

  let previewTimer = null;
  let previewSeq = 0;

  function bindHome() {
    const range = $('#create-max');
    const output = $('#create-max-value');
    const syncRange = () => { output.textContent = i18n.formatNumber(range.value); };
    range.addEventListener('input', syncRange);
    syncRange();

    $('#form-create').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      formError(form, null);
      const values = Object.fromEntries(new FormData(form).entries());
      const user = store.user;
      const name = String(values.name || '').trim() || t('home.create_form.name_default', { username: user ? user.username : '' });
      if (name.length < 1 || name.length > 64) {
        formError(form, { key: 'validation.lobby_name', field: 'name' });
        return;
      }
      const error = await withBusy($('button[type="submit"]', form), () => callAction('createLobby', {
        name: name.slice(0, 64),
        max_players: Number(values.max_players),
        has_host: values.mode === 'host',
        nickname: String(values.nickname || '').trim(),
      }));
      if (error) formError(form, error);
    });

    const codeInput = $('#join-code');
    codeInput.addEventListener('input', () => {
      const cleaned = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      if (cleaned !== codeInput.value) codeInput.value = cleaned;
      codeInput.removeAttribute('aria-invalid');
      global.clearTimeout(previewTimer);
      const preview = $('#join-preview');
      if (cleaned.length !== 6) {
        preview.hidden = true;
        return;
      }
      previewTimer = global.setTimeout(async () => {
        const seq = ++previewSeq;
        const summary = await callAction('previewCode', cleaned);
        if (seq !== previewSeq) return;
        renderJoinPreview(summary);
      }, 300);
    });

    $('#form-join').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      formError(form, null);
      const code = codeInput.value.trim().toUpperCase();
      if (!/^[A-Z0-9]{6}$/.test(code)) {
        formError(form, { key: 'home.code_invalid', field: 'code' });
        return;
      }
      const nickname = $('#join-nickname').value.trim();
      const error = await withBusy($('button[type="submit"]', form), () => callAction('joinLobby', { code, nickname }));
      if (error) formError(form, error);
    });

    $('#btn-rejoin').addEventListener('click', (event) => withBusy(event.currentTarget, () => callAction('rejoin')));
  }

  function renderJoinPreview(summary) {
    const preview = $('#join-preview');
    if (!summary || summary.error) {
      preview.hidden = false;
      replaceChildren(preview, h('span', { class: 'form__error', text: i18n.errorMessage(summary && summary.error ? summary.error.toPayload() : 'errors.lobby_not_found') }));
      return;
    }
    preview.hidden = false;
    replaceChildren(preview,
      h('strong', { i18n: 'lobby.name', i18nParams: { name: summary.name } }),
      h('div', { class: 'seat__badges' },
        h('span', { class: 'badge', i18n: `lobby.statuses.${summary.status}` }),
        h('span', { class: 'badge', i18n: 'lobby.players_count', i18nParams: { count: summary.player_count, max: summary.max_players } }),
        h('span', { class: 'badge badge--muted', i18n: summary.has_host ? 'home.create_form.mode_host' : 'home.create_form.mode_auto' }),
        summary.host_nickname ? h('span', { class: 'badge badge--muted', text: summary.host_nickname }) : null),
      !summary.joinable ? h('p', { class: 'form__error', i18n: summary.status === 'waiting' ? 'errors.lobby_full' : 'errors.lobby_not_waiting' }) : null);
  }

  // ---------------------------------------------------------------- lobby

  function seatBadges(player, { lobby, isMe }) {
    const badges = [];
    if (isMe) badges.push(h('span', { class: 'badge badge--primary', i18n: 'lobby.you_badge' }));
    if (player.is_host) badges.push(h('span', { class: 'badge badge--accent', i18n: lobby.has_host ? 'lobby.host_badge' : 'lobby.owner_badge' }));
    if (player.is_guest) badges.push(h('span', { class: 'badge badge--muted', i18n: 'profile.guest_badge' }));
    if (!(lobby.has_host && player.is_host)) {
      badges.push(h('span', { class: ['badge', player.is_ready ? 'badge--ok' : 'badge--muted'], i18n: player.is_ready ? 'lobby.ready' : 'lobby.not_ready' }));
    }
    if (player.connected === false) badges.push(h('span', { class: 'badge badge--warn', i18n: 'lobby.disconnected' }));
    return badges;
  }

  function renderLobby() {
    const state = store.state;
    if (!state || !state.lobby) return;
    const lobby = state.lobby;
    const start = state.start || {};
    const myId = store.myPlayerId();

    setI18n($('#lobby-title'), 'lobby.name', { name: lobby.name });
    setI18n($('#lobby-mode'), lobby.has_host ? 'lobby.mode_host' : 'lobby.mode_auto');
    setText($('#lobby-code'), lobby.code);

    const participants = store.participants();
    const readyCount = start.ready_count ?? participants.filter((p) => p.is_ready).length;
    setI18n($('#lobby-players-count'), 'lobby.players_count', { count: participants.length, max: lobby.max_players });
    setI18n($('#lobby-ready-count'), 'lobby.ready_count', { ready: readyCount, total: participants.length });

    const list = $('#lobby-players');
    clear(list);
    const sorted = store.players().slice().sort((a, b) => (a.seat_number || 99) - (b.seat_number || 99));
    sorted.forEach((player) => {
      const isMe = store.sameId(player.id, myId);
      list.appendChild(h('li', {
        class: ['seat', isMe && 'is-me', player.is_ready && 'is-ready', player.connected === false && 'is-disconnected'],
        attrs: { 'aria-label': t('a11y.player_card', { nickname: player.nickname }) },
      },
      avatar(player),
      h('div', { class: 'seat__body' },
        h('span', { class: 'seat__name', text: player.nickname }),
        h('div', { class: 'seat__badges' }, seatBadges(player, { lobby, isMe })))));
    });
    const emptySeats = Math.max(0, lobby.max_players - participants.length);
    for (let i = 0; i < emptySeats; i += 1) {
      list.appendChild(h('li', { class: 'seat is-empty' },
        h('span', { class: 'avatar', attrs: { 'aria-hidden': 'true' }, text: '+' }),
        h('span', { i18n: 'lobby.empty_seat' })));
    }

    // Статус і причини, чому старт неможливий
    const statusEl = $('#lobby-status');
    const minPlayers = start.min_players || Number(store.settings().min_players) || 4;
    if (start.can_start && start.auto_start) setI18n(statusEl, 'chat.system.all_ready');
    else if (participants.length < minPlayers) setI18n(statusEl, 'lobby.waiting_players', { min: minPlayers, count: participants.length });
    else if (readyCount < participants.length) setI18n(statusEl, 'lobby.waiting_ready');
    else if (lobby.has_host) setI18n(statusEl, 'lobby.waiting_host');
    else setI18n(statusEl, null);

    const reasons = $('#lobby-reasons');
    clear(reasons);
    (start.reasons || []).forEach((reason) => {
      reasons.appendChild(h('li', { i18n: reason.code, i18nParams: reason.params || {} }));
    });

    const isGameHost = store.isGameHost();
    $('#lobby-host-note').hidden = !isGameHost;

    const readyBtn = $('#btn-ready');
    readyBtn.hidden = isGameHost;
    const me = store.me();
    const ready = Boolean(me && me.is_ready);
    readyBtn.setAttribute('aria-pressed', String(ready));
    setI18n(readyBtn, ready ? 'lobby.unready_button' : 'lobby.ready_button');

    const startBtn = $('#btn-start');
    const canControlStart = lobby.has_host ? isGameHost : store.isOwner() && !start.auto_start;
    startBtn.hidden = !canControlStart;
    startBtn.disabled = !start.can_start;

    renderLobbySettings();
    renderChat('lobby');
  }

  /** Рядки правил партії (лише читання) — у лобі для гравців і в грі для всіх. */
  function fillSettingsList(dl, s) {
    clear(dl);
    const row = (labelKey, value, note) => {
      if (value === undefined || value === null || value === '') return;
      dl.appendChild(h('div', {},
        h('dt', { i18n: labelKey }),
        h('dd', {}, h('span', { text: value }), note ? h('small', { class: 'muted', text: ` (${t(note)})` }) : null)));
    };
    const seconds = (v) => (Number.isFinite(Number(v)) ? i18n.formatDuration(Number(v)) : null);
    const yesNo = (v) => (v === undefined ? null : t(v ? 'common.yes' : 'common.no'));
    row('settings.keys.discussion_timer_seconds', seconds(s.discussion_timer_seconds));
    row('settings.keys.vote_timer_seconds', seconds(s.vote_timer_seconds));
    row('settings.keys.action_cards_per_player', s.action_cards_per_player !== undefined ? i18n.formatNumber(s.action_cards_per_player) : null);
    row('settings.keys.min_players', s.min_players !== undefined ? i18n.formatNumber(s.min_players) : null);
    row('settings.keys.anonymous_voting', yesNo(s.anonymous_voting));
    row('settings.keys.allow_self_vote', yesNo(s.allow_self_vote));
    row('settings.keys.tie_rule', s.tie_rule ? t(`settings.tie_rules.${s.tie_rule}`) : null);
    row('settings.keys.events_enabled', yesNo(s.events_enabled));
    row('settings.keys.disconnect_timeout_seconds', seconds(s.disconnect_timeout_seconds), 'lobby.settings_admin_only');
    if (Array.isArray(s.attribute_reveal_order)) {
      row('settings.keys.attribute_reveal_order', i18n.formatList(store.revealOrder().map((a) => ({ key: `attributes.${a}` }))));
    }
  }

  // Редактор правил партії: форма будується один раз на лобі; незбережені зміни не перетираються оновленнями стану
  const settingsForm = { lobbyId: null, dirty: false, fields: new Map() };

  function editorInfo() {
    const state = store.state;
    return (state && state.settings_editor) || { can_edit: false, editable_keys: [], limits: {} };
  }

  function readField(key) {
    const field = settingsForm.fields.get(key);
    if (!field) return undefined;
    if (field.type === 'integer') return field.input.value === '' ? NaN : Number(field.input.value);
    if (field.type === 'boolean') return field.input.checked;
    return field.input.value;
  }

  function writeField(key, value) {
    const field = settingsForm.fields.get(key);
    if (!field) return;
    if (field.type === 'integer') field.input.value = value === undefined || value === null ? '' : String(value);
    else if (field.type === 'boolean') {
      field.input.checked = Boolean(value);
      setI18n(field.state, field.input.checked ? 'common.yes' : 'common.no');
    } else field.input.value = value === undefined || value === null ? '' : String(value);
  }

  function setFieldError(key, code, params) {
    const field = settingsForm.fields.get(key);
    if (!field) return;
    if (code) {
      setI18n(field.error, code, params || null);
      field.input.setAttribute('aria-invalid', 'true');
    } else {
      setI18n(field.error, null);
      field.input.removeAttribute('aria-invalid');
    }
  }

  /** Та сама перевірка меж, що й на сервері (сервер усе одно перевіряє сам). */
  function validateSettingsForm() {
    const { limits } = editorInfo();
    let ok = true;
    settingsForm.fields.forEach((field, key) => {
      const value = readField(key);
      const limit = limits[key] || {};
      let error = null;
      if (field.type === 'integer' && (!Number.isInteger(value) || value < limit.min || value > limit.max)) {
        error = ['validation.setting_range', { min: limit.min, max: limit.max }];
      } else if (field.type === 'enum' && !(limit.options || []).includes(value)) {
        error = ['validation.setting_option', { options: (limit.options || []).join(', ') }];
      }
      setFieldError(key, error && error[0], error && error[1]);
      if (error) ok = false;
    });
    return ok;
  }

  function settingsChanges() {
    const current = store.settings();
    const changes = {};
    settingsForm.fields.forEach((field, key) => {
      const value = readField(key);
      if (value !== current[key]) changes[key] = value;
    });
    return changes;
  }

  function markSettingsDirty() {
    settingsForm.dirty = Object.keys(settingsChanges()).length > 0;
    $('#lobby-settings-dirty').hidden = !settingsForm.dirty;
  }

  function buildSettingsForm(form) {
    clear(form);
    settingsForm.fields.clear();
    const { limits, editable_keys: keys } = editorInfo();
    const grid = h('div', { class: 'settings-form__grid' });
    (keys || []).forEach((key) => {
      const limit = limits[key] || {};
      const id = `lobby-setting-${key}`;
      const error = h('small', { class: 'field__error', attrs: { id: `${id}-error`, 'aria-live': 'polite' } });
      let input;
      let control;
      let stateLabel = null;
      if (limit.type === 'integer') {
        input = h('input', { type: 'number', id, attrs: { min: limit.min, max: limit.max, step: 1, inputmode: 'numeric', 'aria-describedby': `${id}-hint ${id}-error` } });
        control = h('div', { class: 'field' },
          h('label', { attrs: { for: id }, i18n: `settings.keys.${key}` }),
          input,
          h('small', { class: 'field__hint', attrs: { id: `${id}-hint` }, i18n: 'lobby.settings_range', i18nParams: { min: limit.min, max: limit.max } }),
          error);
      } else if (limit.type === 'boolean') {
        input = h('input', { type: 'checkbox', id, attrs: { role: 'switch', 'aria-describedby': `${id}-error` } });
        stateLabel = h('span', { class: 'settings-switch__state' });
        control = h('div', { class: 'field' },
          h('span', { class: 'field__label', i18n: `settings.keys.${key}`, attrs: { id: `${id}-label` } }),
          h('label', { class: 'settings-switch', attrs: { for: id } }, input, stateLabel),
          error);
        input.setAttribute('aria-labelledby', `${id}-label`);
      } else {
        input = h('select', { id, attrs: { 'aria-describedby': `${id}-error` } },
          (limit.options || []).map((option) => h('option', { value: option, i18n: `settings.tie_rules.${option}` })));
        control = h('div', { class: 'field' }, h('label', { attrs: { for: id }, i18n: `settings.keys.${key}` }), input, error);
      }
      settingsForm.fields.set(key, { type: limit.type, input, error, state: stateLabel, limit });
      const onChange = () => {
        if (limit.type === 'boolean') setI18n(stateLabel, input.checked ? 'common.yes' : 'common.no');
        setFieldError(key, null);
        markSettingsDirty();
      };
      input.addEventListener('input', onChange);
      input.addEventListener('change', onChange);
      grid.appendChild(control);
    });
    form.appendChild(grid);

    // Тайм-аут відключеного гравця — лише для інформації (його змінює адміністратор)
    const info = h('div', { class: 'settings-form__info' },
      h('span', { i18n: 'settings.keys.disconnect_timeout_seconds' }),
      h('span', { id: 'lobby-setting-disconnect-info' }));
    form.appendChild(info);

    const save = h('button', { type: 'submit', class: 'btn btn--primary', i18n: 'lobby.settings_save' });
    const reset = h('button', {
      type: 'button',
      class: 'btn btn--ghost',
      i18n: 'lobby.settings_reset',
      on: { click: () => { syncSettingsForm(true); } },
    });
    form.appendChild(h('div', { class: 'settings-form__actions' }, save, reset));
  }

  /** Підставляє у форму значення з сервера (force — навіть якщо є незбережені зміни). */
  function syncSettingsForm(force = false) {
    const current = store.settings();
    const { limits } = editorInfo();
    settingsForm.fields.forEach((field, key) => {
      const limit = limits[key] || {};
      if (field.type === 'integer') {
        field.input.min = String(limit.min);
        field.input.max = String(limit.max);
      }
    });
    if (force || !settingsForm.dirty) {
      settingsForm.fields.forEach((field, key) => {
        writeField(key, current[key]);
        setFieldError(key, null);
      });
      settingsForm.dirty = false;
      $('#lobby-settings-dirty').hidden = true;
    }
    const disconnect = Number(current.disconnect_timeout_seconds);
    const info = $('#lobby-setting-disconnect-info');
    if (info) info.textContent = Number.isFinite(disconnect) ? `${i18n.formatDuration(disconnect)} · ${t('lobby.settings_admin_only')}` : t('lobby.settings_admin_only');
  }

  async function submitSettingsForm(event) {
    event.preventDefault();
    if (!validateSettingsForm()) return;
    const changes = settingsChanges();
    if (!Object.keys(changes).length) {
      toast({ type: 'info', key: 'lobby.settings_unchanged', timeout: 2500 });
      return;
    }
    const button = $('button[type="submit"]', event.currentTarget);
    try {
      await withBusy(button, () => callAction('updateLobbySettings', changes));
      settingsForm.dirty = false;
      syncSettingsForm(true);
      toast({ type: 'success', key: 'lobby.settings_saved', timeout: 2500 });
    } catch (err) {
      const details = err && Array.isArray(err.details) ? err.details : null;
      if (details && details.some((d) => settingsForm.fields.has(d.field))) {
        details.forEach((d) => setFieldError(d.field, d.code, d.params));
        const first = details.find((d) => settingsForm.fields.has(d.field));
        if (first) settingsForm.fields.get(first.field).input.focus();
      } else {
        toastError(err);
      }
    }
  }

  function renderLobbySettings() {
    const lobby = store.lobby();
    const editor = editorInfo();
    const form = $('#lobby-settings-form');
    const dl = $('#lobby-settings');
    const canEdit = Boolean(editor.can_edit);
    setI18n($('#lobby-settings-hint'), canEdit ? 'lobby.settings_hint_owner' : 'lobby.settings_hint_readonly');
    form.hidden = !canEdit;
    dl.hidden = canEdit;
    if (canEdit) {
      if (settingsForm.lobbyId !== lobby.id || !settingsForm.fields.size) {
        settingsForm.lobbyId = lobby.id;
        settingsForm.dirty = false;
        buildSettingsForm(form);
      }
      syncSettingsForm(false);
    } else {
      settingsForm.lobbyId = null;
      settingsForm.dirty = false;
      settingsForm.fields.clear();
      clear(form);
      $('#lobby-settings-dirty').hidden = true;
      fillSettingsList(dl, store.settings());
    }
  }

  function bindLobby() {
    $('#lobby-settings-form').addEventListener('submit', submitSettingsForm);
    $('#btn-copy-code').addEventListener('click', () => {
      const lobby = store.lobby();
      if (lobby) copyText(lobby.code, { key: 'lobby.code_copied', params: { code: lobby.code } });
    });
    $('#btn-copy-link').addEventListener('click', () => {
      const lobby = store.lobby();
      if (lobby) copyText(`${global.location.origin}/#/join/${lobby.code}`, { key: 'lobby.link_copied' });
    });
    $('#btn-ready').addEventListener('click', (event) => {
      const me = store.me();
      return withBusy(event.currentTarget, () => callAction('ready', !(me && me.is_ready)));
    });
    $('#btn-start').addEventListener('click', (event) => withBusy(event.currentTarget, () => callAction('start')));
    $('#btn-leave-lobby').addEventListener('click', async (event) => {
      const ok = await confirmDialog({ key: 'lobby.leave_confirm', confirmKey: 'lobby.leave_button', danger: true });
      if (ok) await withBusy(event.target.closest('button'), () => callAction('leave'));
    });
  }

  async function copyText(text, toastOptions) {
    try {
      if (global.navigator.clipboard && global.isSecureContext) await global.navigator.clipboard.writeText(text);
      else {
        const area = h('textarea', { attrs: { readonly: true }, style: { position: 'fixed', opacity: '0' } });
        area.value = text;
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        area.remove();
      }
      toast({ type: 'success', ...toastOptions });
    } catch (err) {
      toast({ type: 'info', text });
    }
  }

  // ---------------------------------------------------------------- chat

  function buildChatMount(name, mount) {
    const tabs = h('div', { class: 'chat__tabs tabs', attrs: { role: 'tablist' }, i18nAttrs: { 'aria-label': 'chat.channels_label' } });
    const log = h('ul', {
      class: 'chat__log',
      attrs: { role: 'log', 'aria-live': 'polite', 'aria-relevant': 'additions', tabindex: '0' },
      i18nAttrs: { 'aria-label': 'chat.title' },
    });
    const newBtn = h('button', { type: 'button', class: 'btn btn--sm btn--accent chat__new', hidden: true });
    const textarea = h('textarea', {
      name: 'content',
      rows: '1',
      attrs: { autocomplete: 'off', enterkeyhint: 'send' },
      i18nAttrs: { placeholder: 'chat.placeholder', 'aria-label': 'chat.placeholder' },
    });
    const sendBtn = h('button', { type: 'submit', class: 'btn btn--primary', i18n: 'chat.send' });
    const counter = h('small', { class: 'chat__counter', attrs: { 'aria-live': 'polite' } });
    const form = h('form', { class: 'chat__form', attrs: { novalidate: true } }, textarea, sendBtn, counter);
    const disabledNote = h('p', { class: 'chat__disabled', hidden: true });

    const state = { name, mount, tabs, log, newBtn, textarea, sendBtn, counter, form, disabledNote, channel: 'main', renderedKey: '' };

    const updateCounter = () => {
      const max = store.chatMaxLength();
      const len = textarea.value.length;
      const left = max - len;
      counter.hidden = len < max * 0.7;
      counter.classList.toggle('is-over', left < 0);
      setI18n(counter, left < 0 ? 'chat.too_long' : 'chat.chars_left', left < 0 ? { max } : { count: left });
      sendBtn.disabled = len === 0 || left < 0;
    };
    textarea.addEventListener('input', updateCounter);
    textarea.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const content = textarea.value.trim();
      if (!content) return;
      if (content.length > store.chatMaxLength()) {
        toast({ type: 'warning', key: 'chat.too_long', params: { max: store.chatMaxLength() } });
        return;
      }
      const ok = await withBusy(sendBtn, () => callAction('sendChat', { content, channel: state.channel }));
      if (ok) {
        textarea.value = '';
        updateCounter();
        textarea.focus();
      }
    });
    log.addEventListener('scroll', () => {
      if (isNearBottom(log)) newBtn.hidden = true;
    });
    newBtn.addEventListener('click', () => {
      log.scrollTop = log.scrollHeight;
      newBtn.hidden = true;
    });

    state.updateCounter = updateCounter;
    replaceChildren(mount, tabs, log, newBtn, form, disabledNote);
    updateCounter();
    chatMounts.set(name, state);
    return state;
  }

  const isNearBottom = (el) => el.scrollHeight - el.scrollTop - el.clientHeight < 60;

  function chatMessageNode(message) {
    const type = message.type || 'chat';
    const time = message.created_at ? i18n.formatTime(message.created_at) : '';
    if (type !== 'chat') {
      return h('li', { class: ['chat-msg', `chat-msg--${type}`] },
        h('span', { class: 'chat-msg__text', text: i18n.formatChatMessage(message) }),
        time ? h('time', { class: 'chat-msg__meta', attrs: { datetime: message.created_at }, text: time }) : null);
    }
    const author = store.playerById(message.player_id);
    const nickname = (author && author.nickname) || (message.metadata && message.metadata.nickname) || t('common.unknown');
    const mine = message.player_id && store.sameId(message.player_id, store.myPlayerId());
    const isHostAuthor = author && author.is_host && store.lobby() && store.lobby().has_host;
    return h('li', { class: ['chat-msg', mine && 'is-mine'], attrs: { 'aria-label': t('chat.message_from', { nickname }) } },
      h('div', { class: 'chat-msg__meta' },
        h('span', { class: 'chat-msg__author', style: { '--author': (author && author.avatar_color) || 'inherit' }, text: nickname }),
        isHostAuthor ? h('span', { class: 'badge badge--accent', i18n: 'chat.host_author' }) : null,
        time ? h('time', { attrs: { datetime: message.created_at }, text: time }) : null),
      h('span', { class: 'chat-msg__text', text: message.content || '' }));
  }

  function renderChat(name, { force = false } = {}) {
    const mountEl = $(`[data-chat-mount="${name}"]`);
    if (!mountEl) return;
    const chat = chatMounts.get(name) || buildChatMount(name, mountEl);
    const channels = store.chatChannels();
    if (!channels.includes(store.activeChannel)) store.setActiveChannel(channels[0]);
    chat.channel = store.activeChannel;
    mountEl.classList.toggle('chat--spectators', chat.channel === 'spectators');

    // Вкладки каналів (лише для спостерігачів є другий канал)
    clear(chat.tabs);
    chat.tabs.hidden = channels.length < 2;
    channels.forEach((channel) => {
      const unread = store.unread[channel];
      const tab = h('button', {
        type: 'button',
        class: 'tabs__tab',
        attrs: { role: 'tab', 'aria-selected': String(channel === chat.channel) },
        on: {
          click: () => {
            store.setActiveChannel(channel);
            renderChat(name, { force: true });
            if (name === 'game') renderChatTabBadge();
          },
        },
      },
      h('span', { i18n: channel === 'main' ? 'chat.main_channel' : 'chat.spectators_channel' }),
      unread ? h('span', { class: 'badge badge--accent', text: i18n.formatNumber(unread) }) : null);
      chat.tabs.appendChild(tab);
    });

    // Повідомлення
    const messages = store.chat[chat.channel] || [];
    const last = messages[messages.length - 1];
    const key = `${chat.channel}:${messages.length}:${last ? last.id : ''}:${i18n.locale}`;
    if (force || key !== chat.renderedKey) {
      const stick = force || isNearBottom(chat.log) || !chat.renderedKey;
      const fragment = document.createDocumentFragment();
      if (!messages.length) fragment.appendChild(h('li', { class: 'chat__empty', i18n: 'chat.empty' }));
      messages.forEach((message) => fragment.appendChild(chatMessageNode(message)));
      replaceChildren(chat.log, fragment);
      chat.renderedKey = key;
      if (stick) {
        chat.log.scrollTop = chat.log.scrollHeight;
        chat.newBtn.hidden = true;
      } else {
        chat.newBtn.hidden = false;
        setI18n(chat.newBtn, 'chat.scroll_down');
      }
    }

    // Форма: спостерігачі в загальний канал не пишуть
    const writable = store.canWrite(chat.channel);
    chat.form.hidden = !writable;
    chat.disabledNote.hidden = writable;
    if (!writable) setI18n(chat.disabledNote, store.isSpectator() ? 'chat.disabled_spectator' : 'game.spectator.hint');
    chat.textarea.setAttribute('data-i18n-placeholder', chat.channel === 'spectators' ? 'chat.spectator_placeholder' : 'chat.placeholder');
    chat.textarea.setAttribute('data-i18n-aria-label', chat.channel === 'spectators' ? 'chat.spectator_placeholder' : 'chat.placeholder');
    chat.textarea.maxLength = store.chatMaxLength() + 50;
    i18n.translateElement(chat.textarea);
    chat.updateCounter();
  }

  function renderChatTabBadge() {
    const badge = $('#chat-tab-unread');
    const activeTab = $('#game-grid').dataset.activeTab;
    const total = store.unread.main + store.unread.spectators;
    const chatLog = chatMounts.get('game');
    const logVisible = activeTab === 'chat' || global.matchMedia('(min-width: 901px)').matches;
    const count = logVisible && chatLog ? 0 : total;
    badge.hidden = !count;
    badge.textContent = count ? i18n.formatNumber(count) : '';
  }

  // ---------------------------------------------------------------- game: phase bar & timer

  function renderPhaseBar() {
    const lobby = store.lobby();
    if (!lobby) return;
    const phase = lobby.phase || 'waiting';
    $('#phase-bar').dataset.phase = phase;
    if (lobby.total_rounds) setI18n($('#round-label'), 'game.round', { round: lobby.current_round || 1, total: lobby.total_rounds });
    else setI18n($('#round-label'), 'game.round_short', { round: lobby.current_round || 1 });
    setI18n($('#phase-name'), `game.phases.${phase}`);

    let hintKey = `game.phase_hints.${phase}`;
    let hintParams = null;
    if (store.isSpectator()) hintKey = 'game.spectator.hint';
    else if (store.isGameHost()) hintKey = 'game.host.you_are_host';
    else if (lobby.has_host && (store.timerRemaining() === 0 || (store.state.game && store.state.game.timer_expired))) hintKey = 'game.host.waiting_for_host';
    else if (phase === 'voting') {
      const info = store.voteInfo();
      if (info.myTarget !== null && info.myTarget !== undefined) {
        hintKey = 'game.vote.your_vote';
        hintParams = { nickname: playerName(info.myTarget) };
      }
    }
    setI18n($('#phase-hint'), hintKey, hintParams);

    const voteBtn = $('#btn-open-vote');
    voteBtn.hidden = !store.canVote();
    const info = store.canVote() ? store.voteInfo() : null;
    setI18n(voteBtn, info && info.myTarget !== null && info.myTarget !== undefined ? 'game.vote.change' : 'game.vote.button');

    $('#btn-volunteer').hidden = !volunteerOpen();

    // Пауза: індикатор для всіх, кнопка голосування — живим гравцям без ведучого
    const paused = store.isPaused();
    $('#pause-badge').hidden = !paused;
    const pauseInfo = store.pause;
    if (paused && pauseInfo && pauseInfo.autoResumeAt) {
      setI18n($('#pause-auto-resume'), 'game.pause.auto_resume', { time: new Date(pauseInfo.autoResumeAt).toLocaleTimeString(i18n.locale, { hour: '2-digit', minute: '2-digit' }) });
    } else setI18n($('#pause-auto-resume'), null);
    const pv = store.pauseVotes();
    const pauseBtn = $('#btn-pause-vote');
    const showPauseVote = pv.enabled && pv.open && store.isActivePlayer() && ['discussion', 'voting'].includes(phase);
    pauseBtn.hidden = !showPauseVote;
    if (showPauseVote) {
      const isResume = pv.action === 'resume';
      const key = pv.voted ? (isResume ? 'game.pause.voted_resume' : 'game.pause.voted_pause') : (isResume ? 'game.pause.vote_resume' : 'game.pause.vote_pause');
      setI18n(pauseBtn, key, { votes: pv.votes, needed: pv.needed });
      pauseBtn.setAttribute('aria-pressed', String(Boolean(pv.voted)));
      pauseBtn.classList.toggle('btn--accent', Boolean(pv.voted));
    }

    const cardsBtn = $('#btn-open-cards');
    cardsBtn.hidden = !store.isActivePlayer() || store.actionCards().length === 0;
    const unused = store.unusedCardsCount();
    $('#cards-count').textContent = unused ? i18n.formatNumber(unused) : '';
    cardsBtn.setAttribute('aria-label', `${t('action_cards.open_menu')}: ${t('action_cards.count', { count: unused })}`);

    updateTimer();
  }

  /** Вікно добровільного виходу (подія voluntary_exit у фазі події). */
  function volunteerOpen() {
    if (!store.isActivePlayer()) return false;
    const game = store.state && store.state.game;
    if (game && typeof game.voluntary_exit_open === 'boolean') return game.voluntary_exit_open;
    if (game && game.volunteer && typeof game.volunteer === 'object') {
      if (game.volunteer.open === false) return false;
      if (game.volunteer.open === true) return !(Array.isArray(game.volunteer.volunteers) && game.volunteer.volunteers.some((id) => store.sameId(id, store.myPlayerId())));
    }
    if (store.phase() !== 'event') return false;
    const last = store.events[store.events.length - 1];
    const event = last && (last.event || last);
    return Boolean(event && event.effect_type === 'voluntary_exit' && Number(last.round ?? store.round()) === store.round());
  }

  let lastTimerAria = 0;
  let lastSoundTick = '';
  const SOUND_TICK_FROM_SECONDS = 30;

  function updateTimer() {
    const timerEl = $('#timer');
    if (!timerEl || currentScreen !== 'game') return;
    const remaining = store.timerRemaining();
    const valueEl = $('#timer-value');
    const progressEl = $('#timer-progress');
    if (remaining === null) {
      timerEl.classList.add('is-idle');
      timerEl.classList.remove('is-warning');
      valueEl.textContent = '—';
      progressEl.style.strokeDashoffset = '0';
      timerEl.setAttribute('aria-label', t('game.timer_none'));
      return;
    }
    timerEl.classList.remove('is-idle');
    const paused = store.isPaused();
    timerEl.classList.toggle('is-paused', paused);
    valueEl.textContent = i18n.formatCountdown(remaining);
    const progress = store.timerProgress();
    progressEl.style.strokeDashoffset = String(100 - Math.round((progress === null ? 1 : progress) * 100));
    const warning = !paused && remaining > 0 && remaining <= TIMER_WARNING_SECONDS;
    timerEl.classList.toggle('is-warning', warning);
    if (paused) {
      timerEl.setAttribute('aria-label', t('game.pause.remaining', { time: i18n.formatDuration(Math.ceil(remaining)) }));
      return;
    }

    // Цокання таймера (js/sound.js): останні 30 с раз на секунду, останні 10 с — прискорене
    if (global.SoundFX && remaining > 0 && remaining <= SOUND_TICK_FROM_SECONDS) {
      const wholeSecond = Math.ceil(remaining);
      const tickKey = `${store.timer.endsAt}:${wholeSecond}`;
      if (tickKey !== lastSoundTick) {
        lastSoundTick = tickKey;
        global.SoundFX.playTick(wholeSecond <= TIMER_WARNING_SECONDS);
      }
    }

    const nowMs = Date.now();
    if (nowMs - lastTimerAria > 5000 || remaining === 0) {
      lastTimerAria = nowMs;
      timerEl.setAttribute('aria-label', remaining > 0 ? t('game.timer_aria', { time: i18n.formatDuration(remaining) }) : t('game.time_up'));
    }

    // Одноразове попередження, якщо гравець ще не виконав дію фази
    const lobby = store.lobby();
    const key = `${lobby.id}:${lobby.current_round}:${lobby.phase}:${store.timer.endsAt}`;
    if (warning && !store.isPaused() && !warnedTimers.has(key) && store.isActivePlayer()) {
      warnedTimers.add(key);
      const phase = lobby.phase;
      const info = phase === 'voting' ? store.voteInfo() : null;
      const pendingReveal = ['discussion', 'reveal'].includes(phase) && !store.revealedThisRound() && store.nextReveal();
      const pendingVote = phase === 'voting' && (info.myTarget === null || info.myTarget === undefined);
      if (pendingReveal || pendingVote) toast({ type: 'warning', key: 'toast.timer_warning', params: { seconds: Math.ceil(remaining) } });
    }
  }

  function tick() {
    if (currentScreen === 'game') {
      updateTimer();
      $$('[data-deadline]').forEach((el) => {
        const deadline = Number(el.dataset.deadline);
        const seconds = Math.max(0, Math.ceil((deadline - store.now()) / 1000));
        setI18n(el, 'game.disconnected_wait', { nickname: el.dataset.nickname, seconds });
      });
    }
  }

  // ---------------------------------------------------------------- game: disaster panel

  function renderDisaster() {
    const state = store.state;
    const game = (state && state.game) || {};
    const disaster = game.disaster;
    const panel = $('#disaster-panel');
    panel.hidden = !disaster;
    if (!disaster) {
      delete document.body.dataset.disasterTheme;
      return;
    }
    // Палітра інтерфейсу й 3D-сцени під категорію катастрофи (css/style.css, js/scene3d.js)
    const theme = THEME_CATEGORIES.includes(disaster.category) ? disaster.category : 'unknown';
    if (document.body.dataset.disasterTheme !== theme) document.body.dataset.disasterTheme = theme;
    setText($('#disaster-name'), i18n.localize(disaster, 'name'));
    // 3D-голограма катастрофи (js/scene3d.js) монтується за цим атрибутом
    panel.dataset.scene3dGlobe = disaster.category || 'unknown';
    const category = $('#disaster-category');
    if (disaster.category) setI18n(category, `disasters.categories.${disaster.category}`);
    else setText(category, '');
    setText($('#disaster-desc'), i18n.localize(disaster, 'description'));

    const facts = $('#bunker-facts');
    clear(facts);
    const fact = (labelKey, value, params) => facts.appendChild(h('div', {}, h('dt', { i18n: labelKey, i18nParams: params }), h('dd', { text: value })));
    if (game.bunker_capacity) fact('game.bunker_title', t('game.capacity_value', { capacity: Number(game.bunker_capacity) }));
    const lobby = store.lobby();
    if (lobby && lobby.total_rounds) {
      const left = Math.max(0, Number(lobby.total_rounds) - Number(lobby.current_round || 0));
      fact('game.round', t('game.rounds_left', { count: left }), { round: lobby.current_round || 1, total: lobby.total_rounds });
    }
    if (disaster.duration_months) fact('disasters.duration', t('disasters.duration_value', { months: Number(disaster.duration_months) }));
    if (Array.isArray(disaster.required_skills) && disaster.required_skills.length) {
      // Показуємо лише локалізовані назви навичок (об'єкти з name_uk/en/de); голі коди не виводимо
      const names = disaster.required_skills
        .filter((skill) => skill && typeof skill === 'object')
        .map((skill) => i18n.localize(skill, 'name'))
        .filter(Boolean);
      if (names.length) fact('game.required_skills', i18n.formatList(names));
    }
    const alive = store.alivePlayers().length;
    fact('game.players_title', t('game.players_active', { count: alive }));

    // Діюча подія бункера
    const bunkerEvent = game.bunker_event;
    const eventEl = $('#bunker-event');
    eventEl.hidden = !bunkerEvent;
    if (bunkerEvent) {
      replaceChildren(eventEl,
        h('strong', { i18n: 'game.active_bunker_event' }), ': ',
        h('span', { text: i18n.localize(bunkerEvent, 'name') }),
        bunkerEvent.trigger ? h('span', { class: 'badge badge--muted', style: { 'margin-left': '6px' }, i18n: `events.triggers.${bunkerEvent.trigger}` }) : null,
        h('p', { class: 'muted small', style: { margin: '4px 0 0' }, text: i18n.localize(bunkerEvent, 'description') }));
    }

    // Історія подій
    const history = $('#event-history');
    const list = $('#event-history-list');
    const events = store.events;
    history.hidden = !events.length;
    clear(list);
    events.slice().reverse().forEach((entry) => {
      const event = entry.event || entry;
      list.appendChild(h('li', {},
        h('span', { class: 'badge badge--muted', i18n: 'game.round_short', i18nParams: { round: entry.round || 1 } }), ' ',
        h('strong', { text: i18n.localize(event, 'name') }),
        event.effect_type ? [' · ', h('span', { class: 'muted', i18n: `events.effects.${event.effect_type}` })] : null));
    });
  }

  // ---------------------------------------------------------------- game: players

  function playerStatusBadge(player) {
    const status = player.status || 'active';
    const cls = status === 'active' ? 'badge--ok' : status === 'disconnected' ? 'badge--warn' : status === 'eliminated' ? 'badge--danger' : 'badge--muted';
    return h('span', { class: ['badge', cls], i18n: `game.player_statuses.${status}` });
  }

  function revealedRows(player, { all = false } = {}) {
    const revealed = player.revealed || {};
    const keys = store.ATTRIBUTES.filter((attribute) => revealed[attribute]);
    const rows = keys.map((attribute) => {
      const snap = revealed[attribute];
      const value = attributeValue(attribute, snap);
      const desc = i18n.localize(snap, 'description');
      return h('li', {},
        h('span', { class: 'attr-label', text: attributeLabel(attribute) }),
        h('span', { class: snap.rarity && snap.rarity !== 'common' ? `rarity-${snap.rarity}` : '', attrs: { title: desc || null }, text: value }));
    });
    if (all) {
      store.ATTRIBUTES.filter((attribute) => !revealed[attribute]).forEach((attribute) => {
        rows.push(h('li', {},
          h('span', { class: 'attr-label', text: attributeLabel(attribute) }),
          h('span', { class: 'is-hidden', i18n: 'game.hidden' })));
      });
    }
    return rows;
  }

  function playerCard(player, { info, myId, final = false, winner = false }) {
    const isMe = store.sameId(player.id, myId);
    const isGameHostPlayer = store.lobby() && store.lobby().has_host && player.is_host;
    const status = player.status || 'active';
    const revealedCount = Object.keys(player.revealed || {}).length;
    const votes = info ? info.tallies.get(String(player.id)) : undefined;
    const isMyVote = info && info.myTarget !== null && info.myTarget !== undefined && store.sameId(info.myTarget, player.id);
    const isCandidate = info && info.candidates && info.candidates.includes(String(player.id));
    const deadline = status === 'disconnected' || player.connected === false ? store.disconnectDeadline(player.id) : null;

    const badges = [];
    if (isMe) badges.push(h('span', { class: 'badge badge--primary', i18n: 'lobby.you_badge' }));
    if (isGameHostPlayer) badges.push(h('span', { class: 'badge badge--accent', i18n: 'lobby.host_badge' }));
    else badges.push(playerStatusBadge(player));
    if (info && info.immune.has(String(player.id))) badges.push(h('span', { class: 'badge badge--primary', i18n: 'game.vote.immune' }));
    const bonusWeight = final ? null : store.voteBonusOf(player.id);
    if (bonusWeight && status !== 'eliminated') {
      badges.push(h('span', { class: 'badge badge--accent', i18n: 'game.vote.bonus_badge', i18nParams: { weight: bonusWeight } }));
    }
    if (final && player.eliminated_in_round) badges.push(h('span', { class: 'badge badge--muted', i18n: 'game.finished.eliminated_in_round', i18nParams: { round: player.eliminated_in_round } }));

    const card = h('li', {
      class: ['player-card',
        isMe && 'is-me',
        status === 'eliminated' && 'is-eliminated',
        status === 'disconnected' && 'is-disconnected',
        isMyVote && 'is-my-vote',
        isCandidate && 'is-candidate',
        final && winner && 'is-winner'],
      attrs: { 'aria-label': t('a11y.player_card', { nickname: player.nickname }) },
    },
    h('div', { class: 'player-card__head' },
      avatar(player),
      h('div', { class: 'player-card__who' },
        h('span', { class: 'player-card__name', text: player.nickname }),
        h('div', { class: 'player-card__badges' }, badges)),
      votes ? h('span', {
        class: 'player-card__votes',
        attrs: { title: t('game.vote.votes_count', { count: votes }), 'aria-label': t('game.vote.votes_count', { count: votes }) },
        text: i18n.formatNumber(votes),
      }) : null),
    deadline ? h('p', { class: 'small muted', dataset: { deadline, nickname: player.nickname }, style: { margin: 0 } }) : null);

    if (info && store.phase() === 'voting' && info.voted.has(String(player.id))) {
      card.appendChild(h('span', { class: 'player-card__voted', i18n: 'game.vote.voted' }));
    }

    if (!isGameHostPlayer) {
      const rows = revealedRows(player, { all: final });
      if (!final) rows.push(h('li', {}, h('span', { class: 'attr-label', i18n: 'game.revealed_count', i18nParams: { revealed: revealedCount, total: store.ATTRIBUTES.length } })));
      card.appendChild(h('ul', { class: 'player-card__attrs' }, rows));
    }

    // Кнопка голосування прямо на картці
    if (!final && store.canVote() && store.voteTargets().some((target) => store.sameId(target.id, player.id))) {
      card.appendChild(h('div', { class: 'player-card__actions' },
        h('button', {
          type: 'button',
          class: ['btn', 'btn--sm', isMyVote ? 'btn--accent' : ''],
          attrs: { 'aria-pressed': String(Boolean(isMyVote)) },
          i18n: isMyVote ? 'game.vote.voted' : 'game.vote.button',
          i18nAttrs: { 'aria-label': 'game.vote.vote_for' },
          i18nParams: { nickname: player.nickname },
          on: { click: (event) => withBusy(event.currentTarget, () => callAction('vote', player.id)) },
        })));
    }
    return card;
  }

  function renderPlayers() {
    const myId = store.myPlayerId();
    const phase = store.phase();
    const info = ['voting', 'result'].includes(phase) ? store.voteInfo() : null;
    const list = $('#game-players');
    clear(list);
    const ordered = store.players().slice().sort((a, b) => {
      const rank = (p) => (store.lobby().has_host && p.is_host ? 2 : p.status === 'eliminated' ? 1 : 0);
      return rank(a) - rank(b) || (a.seat_number || 99) - (b.seat_number || 99);
    });
    ordered.forEach((player) => list.appendChild(playerCard(player, { info, myId })));

    setI18n($('#game-players-active'), 'game.players_active', { count: store.alivePlayers().length });
    const spectators = store.spectatorPlayers().length;
    if (spectators) setI18n($('#game-spectators-count'), 'game.spectator.count', { count: spectators });
    else setText($('#game-spectators-count'), '');

    const progress = $('#vote-progress');
    progress.hidden = phase !== 'voting' || !info;
    if (phase === 'voting' && info) {
      const pct = info.total ? Math.round((info.votedCount / info.total) * 100) : 0;
      replaceChildren(progress,
        h('span', { i18n: 'game.vote.progress', i18nParams: { voted: info.votedCount, total: info.total } }),
        info.anonymous ? [' · ', h('span', { class: 'muted', i18n: 'game.vote.anonymous' })] : null,
        info.candidates ? [' · ', h('span', { i18n: 'game.vote.revote_title' })] : null,
        h('div', { class: 'vote-progress__bar', attrs: { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(info.total), 'aria-valuenow': String(info.votedCount) } },
          h('span', { style: { width: `${pct}%` } })));
    }
  }

  // ---------------------------------------------------------------- game: my character

  function renderMyCharacter() {
    const panel = $('#my-character-panel');
    const isHost = store.isGameHost();
    panel.hidden = isHost;
    $('#my-cards-panel').hidden = isHost || store.actionCards().length === 0;
    $('[data-game-tab="me"]').hidden = isHost;
    if (isHost) return;
    const portraitSlot = $('#my-portrait');
    if (portraitSlot) replaceChildren(portraitSlot, store.myPlayer() ? avatar(store.myPlayer(), 'xl') : null);

    const character = store.myCharacter();
    const revealed = store.myRevealed();
    const next = store.nextReveal();
    setI18n($('#my-revealed-count'), 'game.revealed_count', { revealed: revealed.length, total: store.ATTRIBUTES.length });

    const hint = $('#reveal-hint');
    const revealPhase = ['discussion', 'reveal'].includes(store.phase());
    const used = store.revealsThisRound();
    const limit = store.revealLimit();
    const canRevealMore = store.isActivePlayer() && revealPhase && used < limit && Boolean(next);
    if (!store.isActivePlayer()) setI18n(hint, store.isSpectator() ? 'game.revealed_all_spectator' : null);
    else if (!next) setI18n(hint, 'game.all_revealed');
    else if (revealPhase && used >= limit) {
      setI18n(hint, null);
      hint.textContent = `${t('game.reveal_required_done')} · ${t('game.reveal_limit_reached', { limit })}`;
    }
    else if (revealPhase) {
      setI18n(hint, null);
      const me = store.me() || {};
      const required = Number(me.required_reveals_this_round) || 0;
      const missing = Number(me.missing_reveals) || 0;
      const duty = required > 0
        ? (missing > 0 ? t('game.reveal_required_progress', { count: required - missing, required }) : t('game.reveal_required_done'))
        : t('game.reveals_progress', { count: used, limit });
      hint.textContent = `${t('game.reveal_free_hint')} · ${duty}`;
    } else setI18n(hint, 'game.only_you_see');

    const list = $('#my-character');
    clear(list);
    store.ATTRIBUTES.forEach((attribute) => {
      const snap = character[attribute];
      const isRevealed = revealed.includes(attribute);
      const rs = store.revealState(attribute);
      // Вільний порядок: підсвічуємо всі закриті картки, доки ліміт раунду не вичерпано
      const isNext = !isRevealed && canRevealMore;
      const desc = snap ? i18n.localize(snap, 'description') : '';
      const label = attributeLabel(attribute);
      const value = snap ? attributeValue(attribute, snap) : t('game.hidden');

      const item = h('li', {
        class: ['attr', isRevealed && 'is-revealed', isNext && 'is-next'],
        attrs: { 'aria-label': t('a11y.attribute_value', { attribute: label, value }) },
      },
      h('span', { class: 'attr__label' },
        h('span', { text: label }),
        h('span', { class: ['badge', isRevealed ? 'badge--ok' : 'badge--muted'], i18n: isRevealed ? 'game.revealed' : 'game.only_you_see' })),
      h('span', { class: ['attr__value', snap && snap.rarity && snap.rarity !== 'common' && `rarity-${snap.rarity}`], text: value }),
      desc ? h('p', { class: 'attr__desc', text: desc }) : null);
      const meta = attributeMeta(attribute, snap);
      if (meta.length) item.appendChild(h('div', { class: 'attr__meta' }, meta));

      if (!isRevealed && store.isActivePlayer()) {
        const btn = h('button', {
          type: 'button',
          class: ['btn', 'btn--sm', 'attr__reveal', rs.allowed ? 'btn--accent' : ''],
          i18n: 'game.reveal_button',
          i18nAttrs: { 'aria-label': 'game.reveal_attribute' },
          i18nParams: { attribute: label },
          on: {
            click: async (event) => {
              const button = event.currentTarget;
              const ok = await confirmDialog({ key: 'game.reveal_confirm', params: { attribute: label }, titleKey: 'game.reveal_attribute', confirmKey: 'game.reveal_button' });
              if (ok) await withBusy(button, () => callAction('reveal', attribute));
            },
          },
        });
        if (!rs.allowed) {
          btn.disabled = true;
          if (rs.reason) btn.title = t(rs.reason, rs.params || {});
        }
        item.appendChild(btn);
      }
      list.appendChild(item);
    });

    renderMyCards($('#my-cards'), { compact: true });
  }

  // ---------------------------------------------------------------- action cards

  function actionCardNode(entry, { compact = false } = {}) {
    const card = store.cardData(entry);
    const cs = store.cardState(entry);
    const name = i18n.localize(card, 'name');
    const condition = card.effect_data ? i18n.localize(card.effect_data, 'condition') : '';
    const li = h('li', { class: ['action-card', cs.available && 'is-available', entry.is_used && 'is-used'] },
      h('div', { class: 'action-card__head' },
        h('span', { class: 'action-card__icon', attrs: { 'aria-hidden': 'true' }, text: cardIcon(card) }),
        h('div', {},
          h('div', { class: 'action-card__name', text: name }),
          card.effect_type ? h('small', { class: 'muted', i18n: `action_cards.effects.${card.effect_type}` }) : null)),
      compact ? null : h('p', { class: 'action-card__desc', text: i18n.localize(card, 'description') }),
      condition && !compact ? h('p', { class: 'action-card__desc', i18n: 'action_cards.condition', i18nParams: { condition } }) : null,
      h('div', { class: 'action-card__meta' },
        h('span', { class: 'badge badge--muted', text: `${t('action_cards.timing_label')}: ${t(`action_cards.timings.${card.timing || 'anytime'}`)}` }),
        card.rarity && card.rarity !== 'common' ? h('span', { class: ['badge', 'badge--muted', `rarity-${card.rarity}`], i18n: `rarity.${card.rarity}` }) : null,
        entry.is_used
          ? h('span', { class: 'badge badge--muted', i18n: entry.used_in_round ? 'action_cards.used_in_round' : 'action_cards.used', i18nParams: { round: entry.used_in_round } })
          : h('span', { class: ['badge', cs.available ? 'badge--ok' : 'badge--warn'], i18n: cs.reason || 'action_cards.available', i18nParams: cs.params || {} })));
    if (!entry.is_used && store.isActivePlayer()) {
      const btn = h('button', {
        type: 'button',
        class: ['btn', 'btn--sm', cs.available ? 'btn--accent' : ''],
        i18n: 'action_cards.use',
        on: { click: () => startCardFlow(entry) },
      });
      btn.disabled = !cs.available;
      li.appendChild(btn);
    }
    return li;
  }

  function renderMyCards(container, options) {
    clear(container);
    const cards = store.actionCards();
    if (!cards.length) {
      container.appendChild(h('li', { class: 'muted', i18n: 'action_cards.none_left' }));
      return;
    }
    cards.forEach((entry) => container.appendChild(actionCardNode(entry, options)));
  }

  /** Меню карток дій (кнопка «Пауза — зіграти картку»). */
  function openCardsMenu() {
    openOverlay({
      id: 'cards',
      variant: 'cards',
      icon: '⏸',
      titleKey: 'action_cards.title',
      live: true,
      wide: true,
      render: (body) => {
        const unused = store.unusedCardsCount();
        body.appendChild(h('p', { class: 'muted', text: unused ? t('action_cards.count', { count: unused }) : t('action_cards.none_left') }));
        const list = h('ul', { class: 'action-cards' });
        renderMyCards(list, { compact: false });
        body.appendChild(list);
        if (store.privateResults.length) {
          body.appendChild(h('h3', { i18n: 'action_cards.private_results' }));
          const results = h('ul', { class: 'results-list' });
          store.privateResults.slice().reverse().forEach((result) => {
            results.appendChild(h('li', {}, h('span', { class: 'toast__text', text: formatCardResult(result) }), h('span', { class: 'badge badge--muted', i18n: 'game.round_short', i18nParams: { round: result.round } })));
          });
          body.appendChild(results);
        }
      },
      actions: [{ key: 'common.close', class: 'btn--ghost' }],
    });
  }

  /** Текст приватного результату картки: { key, params, data: { values: { attribute: snapshot } } }. */
  function formatCardResult(result) {
    if (!result) return '';
    if (typeof result === 'string') return t(result);
    let text = result.key ? t(result.key, result.params || {}) : '';
    const values = result.data && result.data.values && typeof result.data.values === 'object' ? result.data.values : null;
    if (values) {
      const lines = Object.entries(values)
        .filter(([, snap]) => snap)
        .map(([attribute, snap]) => `${attributeLabel(attribute)}: ${attributeValue(attribute, snap)}`);
      if (lines.length) text += `\n${lines.join('\n')}`;
    }
    return text;
  }

  /** Вибір цілі/характеристик для картки та підтвердження. */
  function startCardFlow(entry) {
    const card = store.cardData(entry);
    const req = store.cardRequirements(entry);
    const cardName = i18n.localize(card, 'name');
    const selection = { targetId: null, secondTargetId: null, attributes: [] };
    const others = store.alivePlayers().filter((p) => !store.sameId(p.id, store.myPlayerId()));
    const groupName = `card-${entry.id}`;

    const playerChoice = (field, labelKey, exclude) => {
      const fieldset = h('fieldset', { class: 'field choice-group' }, h('legend', { i18n: labelKey }));
      const list = others.filter((p) => !exclude || !store.sameId(p.id, exclude));
      if (!list.length) fieldset.appendChild(h('p', { class: 'muted', i18n: 'common.no_results' }));
      list.forEach((player) => {
        const input = h('input', { type: 'radio', name: `${groupName}-${field}`, value: String(player.id) });
        if (store.sameId(selection[field], player.id)) input.checked = true;
        input.addEventListener('change', () => {
          selection[field] = player.id;
          if (field === 'targetId') {
            selection.attributes = [];
            if (store.sameId(selection.secondTargetId, player.id)) selection.secondTargetId = null;
          }
          overlay.rerender();
        });
        fieldset.appendChild(h('label', { class: 'choice' }, input,
          h('span', { class: 'choice__body' }, h('span', { class: 'choice-list__label' }, avatar(player, 'sm'), h('strong', { text: player.nickname })))));
      });
      return fieldset;
    };

    const ready = () => {
      if (req.target && !selection.targetId) return false;
      if (req.secondTarget && !selection.secondTargetId) return false;
      if (req.attributes && selection.attributes.length !== req.attributes) return false;
      return true;
    };

    const overlay = openOverlay({
      id: `card-flow-${entry.id}`,
      variant: 'cards',
      icon: cardIcon(card),
      title: cardName,
      render: (body) => {
        body.appendChild(h('p', { class: 'muted', text: i18n.localize(card, 'description') }));
        if (req.target) body.appendChild(playerChoice('targetId', 'action_cards.choose_target'));
        if (req.secondTarget && selection.targetId) body.appendChild(playerChoice('secondTargetId', 'action_cards.choose_second_target', selection.targetId));
        if (req.attributes && (!req.target || selection.targetId)) {
          const target = selection.targetId ? store.playerById(selection.targetId) : null;
          const options = store.cardAttributeOptions(req, target);
          const fieldset = h('fieldset', { class: 'field choice-group' },
            h('legend', req.attributes > 1
              ? { i18n: 'action_cards.choose_attributes', i18nParams: { count: req.attributes } }
              : { i18n: 'action_cards.choose_attribute' }));
          if (!options.length) fieldset.appendChild(h('p', { class: 'muted', i18n: 'common.no_results' }));
          options.forEach((attribute) => {
            const multiple = req.attributes > 1;
            const input = h('input', { type: multiple ? 'checkbox' : 'radio', name: `${groupName}-attr`, value: attribute });
            input.checked = selection.attributes.includes(attribute);
            input.addEventListener('change', () => {
              if (multiple) {
                if (input.checked) selection.attributes = [...selection.attributes, attribute].slice(-req.attributes);
                else selection.attributes = selection.attributes.filter((a) => a !== attribute);
              } else {
                selection.attributes = [attribute];
              }
              overlay.rerender();
            });
            const own = store.myCharacter()[attribute];
            const targetSnap = target && target.revealed ? target.revealed[attribute] : null;
            const snap = req.attributeSource && req.attributeSource.startsWith('target') ? targetSnap : own;
            fieldset.appendChild(h('label', { class: 'choice' }, input,
              h('span', { class: 'choice__body' },
                h('strong', { text: attributeLabel(attribute) }),
                snap ? h('small', { class: 'muted', text: attributeValue(attribute, snap) }) : null)));
          });
          body.appendChild(fieldset);
        }
        const targetName = selection.targetId ? playerName(selection.targetId) : null;
        body.appendChild(h('p', {
          class: 'small',
          i18n: targetName ? 'action_cards.confirm_use_target' : 'action_cards.confirm_use',
          i18nParams: targetName ? { card: cardName, nickname: targetName } : { card: cardName },
        }));
        // Кнопка підтвердження активна лише коли все обрано
        global.requestAnimationFrame(() => {
          const confirm = $('[data-card-confirm]', overlay.el);
          if (confirm) confirm.disabled = !ready();
        });
      },
      actions: [
        { key: 'common.cancel', class: 'btn--ghost' },
        {
          key: 'action_cards.use',
          class: 'btn--accent',
          onClick: async () => {
            if (!ready()) {
              toast({ type: 'warning', key: 'errors.card_target_required' });
              return true;
            }
            const params = {};
            if (selection.targetId) params.targetId = selection.targetId;
            if (selection.secondTargetId) params.secondTargetId = selection.secondTargetId;
            if (req.attributes === 1) params.attribute = selection.attributes[0];
            if (req.attributes > 1) params.attributes = selection.attributes.slice();
            const ok = await callAction('useCard', entry, params);
            return !ok;
          },
        },
      ],
    });
    // Позначаємо кнопку підтвердження для перевірки готовності вибору
    const buttons = $$('.overlay__actions .btn', overlay.el);
    if (buttons[1]) {
      buttons[1].dataset.cardConfirm = 'true';
      buttons[1].disabled = !ready();
    }
    const originalRerender = overlay.rerender;
    overlay.rerender = () => {
      originalRerender();
      const confirm = $$('.overlay__actions .btn', overlay.el)[1];
      if (confirm) {
        confirm.dataset.cardConfirm = 'true';
        confirm.disabled = !ready();
      }
    };
  }

  // ---------------------------------------------------------------- voting & results overlays

  function openVoteOverlay() {
    if (!store.canVote() && store.phase() !== 'voting') return;
    openOverlay({
      id: 'vote',
      variant: 'vote',
      icon: '🗳',
      titleKey: 'game.vote.title',
      live: true,
      render: (body) => {
        const info = store.voteInfo();
        body.appendChild(h('p', { class: 'overlay__lead', i18n: 'game.vote.prompt' }));
        if (info.candidates) {
          body.appendChild(h('p', {
            class: 'badge badge--warn',
            i18n: 'game.vote.revote_hint',
            i18nParams: { nicknames: info.candidates.map((id) => playerName(id)) },
          }));
        }
        const hints = [];
        if (info.anonymous) hints.push(h('span', { class: 'badge badge--muted', i18n: 'game.vote.anonymous' }));
        if (!store.settings().allow_self_vote) hints.push(h('span', { class: 'badge badge--muted', i18n: 'game.vote.self_vote_disabled' }));
        if (hints.length) body.appendChild(h('div', { class: 'seat__badges' }, hints));
        body.appendChild(h('p', { attrs: { role: 'status' }, i18n: 'game.vote.progress', i18nParams: { voted: info.votedCount, total: info.total } }));

        if (!store.canVote()) {
          body.appendChild(h('p', { class: 'muted', i18n: store.isSpectator() ? 'game.vote.spectator_cannot_vote' : 'errors.vote_not_allowed' }));
          return;
        }
        const myWeight = store.myVoteWeight();
        if (myWeight !== 1) {
          body.appendChild(h('p', {
            class: ['badge', myWeight > 1 ? 'badge--accent' : 'badge--warn'],
            attrs: { id: 'my-vote-weight' },
            i18n: myWeight > 1 ? 'game.vote.my_weight' : 'game.vote.cancelled',
            i18nParams: myWeight > 1 ? { weight: myWeight } : undefined,
          }));
        }
        const list = h('ul', { class: 'choice-list' });
        store.voteTargets().forEach((player) => {
          const pressed = info.myTarget !== null && info.myTarget !== undefined && store.sameId(info.myTarget, player.id);
          const votes = info.tallies.get(String(player.id));
          list.appendChild(h('li', {},
            h('button', {
              type: 'button',
              class: 'btn',
              attrs: { 'aria-pressed': String(pressed), 'aria-label': t('game.vote.vote_for', { nickname: player.nickname }) },
              on: { click: (event) => withBusy(event.currentTarget, () => callAction('vote', player.id)) },
            },
            h('span', { class: 'choice-list__label' }, avatar(player, 'sm'), h('span', { text: player.nickname }),
              info.immune.has(String(player.id)) ? h('span', { class: 'badge badge--primary', i18n: 'game.vote.immune' }) : null),
            votes ? h('span', { class: 'badge badge--accent', text: t('game.vote.votes_count', { count: votes }) }) : null,
            pressed ? h('span', { class: 'badge badge--ok', i18n: 'game.vote.voted' }) : null)));
        });
        body.appendChild(list);
        const mine = info.myTarget !== null && info.myTarget !== undefined;
        body.appendChild(h('p', { class: 'muted', i18n: mine ? 'game.vote.your_vote' : 'game.vote.not_voted_yet', i18nParams: mine ? { nickname: playerName(info.myTarget) } : undefined }));
      },
      actions: [{ key: 'common.close', class: 'btn--ghost' }],
    });
  }

  function openResultsOverlay() {
    openOverlay({
      id: 'results',
      variant: 'vote',
      icon: '📊',
      titleKey: 'game.vote.results_title',
      live: true,
      render: (body) => {
        const info = store.voteInfo();
        const rows = Array.from(info.tallies.entries()).sort((a, b) => b[1] - a[1]);
        if (!rows.length) {
          body.appendChild(h('p', { class: 'muted', i18n: info.anonymous ? 'game.vote.anonymous' : 'chat.system.voting_closed' }));
        } else {
          const max = rows[0][1] || 1;
          const list = h('ul', { class: 'results-list' });
          rows.forEach(([id, votes]) => {
            list.appendChild(h('li', {},
              h('span', { text: t('game.vote.results_row', { nickname: playerName(id), votes: t('game.vote.votes_count', { count: votes }) }) }),
              info.immune.has(String(id)) ? h('span', { class: 'badge badge--primary', i18n: 'game.vote.immune' }) : h('span'),
              h('div', { class: 'results-list__bar' }, h('span', { style: { width: `${Math.round((votes / max) * 100)}%` } }))));
          });
          body.appendChild(list);
          const top = rows.filter(([, votes]) => votes === rows[0][1]);
          if (top.length > 1) {
            body.appendChild(h('p', { class: 'badge badge--warn', i18n: 'game.vote.tie', i18nParams: { nicknames: top.map(([id]) => playerName(id)) } }));
            const rule = store.settings().tie_rule;
            if (rule) body.appendChild(h('p', { class: 'muted', i18n: rule === 'revote' ? 'game.vote.tie_rule_revote' : 'game.vote.tie_rule_random' }));
          }
        }
        const verdict = info.verdict;
        if (verdict && Array.isArray(verdict.eliminate)) {
          body.appendChild(verdict.eliminate.length
            ? h('p', { class: 'final-hero__result', i18n: 'game.vote.verdict', i18nParams: { nicknames: verdict.eliminate.map((id) => playerName(id)) } })
            : h('p', { class: 'final-hero__result', i18n: 'game.overlay.nobody_eliminated_title' }));
        }
      },
      actions: [{ key: 'game.overlay.continue', class: 'btn--primary', autofocus: true }],
    });
  }

  function openEliminatedOverlay(detail) {
    const player = detail.player || store.playerById(detail.playerId);
    const isMe = Boolean(detail.isMe);
    if (!player && !isMe) return;
    const nickname = player ? player.nickname : t('common.you');
    const votes = detail.votes !== undefined && detail.votes !== null ? t('game.vote.votes_count', { count: Number(detail.votes) }) : t(`game.elimination_reasons.${detail.reason || 'vote'}`, { default: '' });
    closeOverlay('vote');
    closeOverlay('results');
    openOverlay({
      id: `eliminated-${detail.playerId}`,
      variant: 'eliminated',
      icon: isMe ? '🚪' : '☢',
      titleKey: isMe ? 'game.overlay.you_eliminated_title' : 'game.overlay.eliminated_title',
      alert: true,
      render: (body) => {
        body.appendChild(h('p', isMe
          ? { i18n: 'game.overlay.you_eliminated_text' }
          : { i18n: 'game.overlay.eliminated_text', i18nParams: { nickname, votes: votes || t('common.dash') } }));
        const fresh = store.playerById(detail.playerId) || player;
        if (fresh && fresh.revealed && Object.keys(fresh.revealed).length) {
          body.appendChild(h('p', { class: 'muted', i18n: 'game.overlay.revealed_attributes' }));
          body.appendChild(h('ul', { class: 'player-card__attrs' }, revealedRows(fresh)));
        }
      },
      actions: [{ key: 'game.overlay.continue', class: 'btn--primary', autofocus: true }],
    });
  }

  function openEventOverlay(entry) {
    const event = entry.event || entry;
    const name = i18n.localize(event, 'name');
    const isVolunteer = event.effect_type === 'voluntary_exit';
    openOverlay({
      id: `event-${entry.round}-${event.id || event.code || name}`,
      variant: 'event',
      icon: entry.kind === 'bunker_event' ? '🏚' : '⚡',
      titleKey: 'game.overlay.event_title',
      titleParams: { name: event.name_uk ? { uk: event.name_uk, en: event.name_en, de: event.name_de } : name },
      live: isVolunteer,
      render: (body) => {
        const tags = [];
        const type = event.event_type;
        if (type) tags.push(h('span', { class: 'badge badge--muted', i18n: `events.types.${type}` }));
        if (entry.kind === 'bunker_event') tags.push(h('span', { class: 'badge badge--muted', i18n: 'events.bunker_event' }));
        if (event.trigger) tags.push(h('span', { class: 'badge badge--muted', i18n: `events.triggers.${event.trigger}` }));
        if (event.effect_type) tags.push(h('span', { class: 'badge badge--primary', i18n: `events.effects.${event.effect_type}` }));
        if (tags.length) body.appendChild(h('div', { class: 'seat__badges' }, tags));
        body.appendChild(h('p', { text: i18n.localize(event, 'description') }));
        const prompt = event.effect_data ? i18n.localize(event.effect_data, 'prompt') : '';
        if (prompt) body.appendChild(h('p', { class: 'final-hero__result', text: prompt }));
        if (entry.result && entry.result.key) body.appendChild(h('p', { class: 'muted', text: t(entry.result.key, entry.result.params || {}) }));
        if (isVolunteer && volunteerOpen()) {
          body.appendChild(h('button', {
            type: 'button',
            class: 'btn btn--accent btn--block',
            i18n: 'game.volunteer.button',
            on: { click: (e) => withBusy(e.currentTarget, () => volunteer()) },
          }));
        }
      },
      actions: [{ key: 'game.overlay.continue', class: 'btn--primary', autofocus: true }],
    });
  }

  async function volunteer() {
    const ok = await confirmDialog({ key: 'game.volunteer.confirm', titleKey: 'game.volunteer.button', confirmKey: 'game.volunteer.button', danger: true });
    if (ok) await callAction('volunteer');
  }

  function openWinnersOverlay() {
    openOverlay({
      id: 'winners',
      variant: 'winners',
      icon: '🏆',
      titleKey: 'game.finished.title',
      live: true,
      render: (body) => {
        const result = finalResultKey();
        body.appendChild(h('p', { class: 'final-hero__result', i18n: result }));
        const reason = finishReasonKey();
        if (reason) body.appendChild(h('p', { class: 'muted', i18n: reason }));
        body.appendChild(h('h3', { i18n: 'game.finished.winners_title' }));
        const list = h('ul', { class: 'choice-list' });
        const winners = store.winners();
        if (!winners.length) list.appendChild(h('li', { class: 'muted', i18n: 'common.none' }));
        winners.forEach((player) => list.appendChild(h('li', { class: 'choice-list__label' }, avatar(player, 'sm'), h('strong', { text: player.nickname }))));
        body.appendChild(list);
      },
      actions: [{ key: 'game.finished.show_characters', class: 'btn--primary', autofocus: true }],
    });
  }

  // ---------------------------------------------------------------- host panel

  // ---------------------------------------------------------------- discussion votes

  /** Кнопки «До голосування (X/Y)» і «Додаткове відкриття (X/Y)» у фазі обговорення. */
  function renderDiscussionVotes() {
    const panel = $('#discussion-votes');
    const votes = store.discussionVotes();
    const visible = store.isInGame() && store.phase() === 'discussion' && !store.isGameHost() && !store.isFinished();
    panel.hidden = !visible;
    if (!visible) return;
    const canVote = store.canVoteDiscussion();

    const skipBtn = $('#btn-skip-discussion');
    const skipParams = { votes: votes.skip.votes, needed: votes.skip.needed || votes.needed };
    setI18n(skipBtn, votes.skip.voted ? 'game.discussion_votes.skip_voted' : 'game.discussion_votes.skip', skipParams);
    skipBtn.setAttribute('aria-pressed', String(Boolean(votes.skip.voted)));
    skipBtn.classList.toggle('btn--accent', Boolean(votes.skip.voted));
    const pending = Number(store.state.game && store.state.game.reveals_pending_count) || 0;
    const skipHint = $('#discussion-votes [data-i18n="game.discussion_votes.skip_hint"], #skip-hint');
    // Поки хтось не виконав норму розкриттів, перейти до голосування не можна (знімати свій голос — можна)
    skipBtn.disabled = !canVote || (pending > 0 && !votes.skip.voted);
    if (skipHint) {
      skipHint.id = 'skip-hint';
      if (pending > 0) setI18n(skipHint, 'game.discussion_votes.skip_blocked', { count: pending });
      else setI18n(skipHint, 'game.discussion_votes.skip_hint');
    }

    const extraBtn = $('#btn-extra-reveal');
    const extraHint = $('#extra-reveal-hint');
    const extraUsed = Boolean(votes.extra_reveal.used);
    const extraParams = { votes: votes.extra_reveal.votes, needed: votes.extra_reveal.needed || votes.needed };
    extraBtn.hidden = extraUsed;
    if (extraUsed) setI18n(extraHint, 'game.discussion_votes.extra_used', { limit: store.revealLimit() });
    else {
      setI18n(extraBtn, votes.extra_reveal.voted ? 'game.discussion_votes.extra_voted' : 'game.discussion_votes.extra', extraParams);
      setI18n(extraHint, 'game.discussion_votes.extra_hint');
    }
    extraBtn.setAttribute('aria-pressed', String(Boolean(votes.extra_reveal.voted)));
    extraBtn.classList.toggle('btn--accent', Boolean(votes.extra_reveal.voted));
    extraBtn.disabled = !canVote || extraUsed;
  }

  // ---------------------------------------------------------------- action card catalog

  const catalogFilter = { query: '', timing: 'all' };

  function catalogParams(card) {
    const items = [];
    const list = (attributes) => i18n.formatList(attributes.map((a) => ({ key: `attributes.${a}` })));
    let target = t(`action_cards.targets.${card.target || 'none'}`);
    const extras = [];
    if (card.requires_second_target) extras.push(t('action_cards.catalog.second_target'));
    if (card.allow_self) extras.push(t('action_cards.catalog.allow_self'));
    if (extras.length) target += ` (${extras.join(', ')})`;
    items.push(`${t('action_cards.catalog.target_label')}: ${target}`);

    if (card.attribute && card.attribute !== 'none') {
      const parts = [];
      if (card.attribute === 'random') parts.push(t('action_cards.catalog.attribute_random'));
      else if (card.attribute === 'allowed' && Array.isArray(card.allowed_attributes)) {
        parts.push(t('action_cards.catalog.attribute_allowed', { list: list(card.allowed_attributes) }));
      } else parts.push(t('action_cards.catalog.attribute_choice', { count: card.attribute_count || 1 }));
      if (Array.isArray(card.excluded_attributes) && card.excluded_attributes.length) {
        parts.push(t('action_cards.catalog.excluded', { list: list(card.excluded_attributes) }));
      }
      if (card.revealed_only) parts.push(t('action_cards.catalog.revealed_only'));
      if (card.hidden_only) parts.push(t('action_cards.catalog.hidden_only'));
      if (card.blind) parts.push(t('action_cards.catalog.blind'));
      items.push(`${t('action_cards.catalog.attribute_label')}: ${parts.join(', ')}`);
    }
    if (card.multiplier) items.push(t('action_cards.catalog.multiplier', { value: card.multiplier }));
    if (card.duration_votes) items.push(t('action_cards.catalog.duration_votes', { count: card.duration_votes }));
    if (card.duration_rounds) items.push(t('action_cards.catalog.duration_rounds', { count: card.duration_rounds }));
    return items;
  }

  function catalogCardNode(card) {
    const condition = card.condition ? i18n.localize(card.condition) : '';
    return h('li', { class: 'action-card' },
      h('div', { class: 'action-card__head' },
        h('span', { class: 'action-card__icon', attrs: { 'aria-hidden': 'true' }, text: card.icon || '🃏' }),
        h('div', {},
          h('div', { class: 'action-card__name', text: i18n.localize(card.name) }),
          card.rarity ? h('span', { class: ['badge', 'badge--muted', `rarity-${card.rarity}`], i18n: `rarity.${card.rarity}` }) : null)),
      h('p', { class: 'action-card__desc', text: i18n.localize(card.description) }),
      condition ? h('p', { class: 'action-card__desc', i18n: 'action_cards.condition', i18nParams: { condition } }) : null,
      h('div', { class: 'action-card__meta' },
        h('span', { class: 'badge badge--primary', text: `${t('action_cards.timing_label')}: ${t(`action_cards.timings.${card.timing || 'anytime'}`)}` }),
        h('span', { class: 'badge badge--muted', text: t(`action_cards.effects.${card.effect_type}`) })),
      h('ul', { class: 'catalog__params' }, catalogParams(card).map((text) => h('li', { text }))));
  }

  /** Модальне вікно «Довідник карток дій»: пошук за назвою/описом і фільтр за фазою застосування. */
  function openCardCatalog() {
    let catalog = null;
    let failed = false;
    const overlay = openOverlay({
      id: 'card-catalog',
      variant: 'cards',
      icon: '🃏',
      titleKey: 'action_cards.catalog.title',
      wide: true,
      render: (body) => {
        body.appendChild(h('p', { class: 'muted', i18n: 'action_cards.catalog.intro' }));
        if (failed) {
          body.appendChild(h('p', { class: 'muted', attrs: { role: 'alert' }, i18n: 'action_cards.catalog.load_failed' }));
          return;
        }
        if (!catalog) {
          body.appendChild(h('p', { class: 'muted', attrs: { role: 'status' }, i18n: 'common.loading' }));
          return;
        }
        const searchId = 'catalog-search';
        const timingId = 'catalog-timing';
        const search = h('input', { type: 'search', id: searchId, value: catalogFilter.query, i18nAttrs: { placeholder: 'action_cards.catalog.search' }, attrs: { autocomplete: 'off' } });
        search.value = catalogFilter.query;
        search.dataset.autofocus = 'true';
        const select = h('select', { id: timingId },
          h('option', { value: 'all', i18n: 'action_cards.catalog.all_timings' }),
          ...catalog.timings.map((timing) => h('option', { value: timing, i18n: `action_cards.timings.${timing}` })));
        select.value = catalogFilter.timing;
        const count = h('p', { class: 'muted small catalog__count', attrs: { role: 'status', 'aria-live': 'polite' } });
        const list = h('ul', { class: 'action-cards catalog__list' });

        const apply = () => {
          const query = catalogFilter.query.trim().toLocaleLowerCase();
          const shown = catalog.items.filter((card) => {
            if (catalogFilter.timing !== 'all' && card.timing !== catalogFilter.timing) return false;
            if (!query) return true;
            const haystack = [i18n.localize(card.name), i18n.localize(card.description), ...Object.values(card.name || {})]
              .join(' ').toLocaleLowerCase();
            return haystack.includes(query);
          });
          clear(list);
          if (!shown.length) list.appendChild(h('li', { class: 'muted', i18n: 'action_cards.catalog.empty' }));
          shown.forEach((card) => list.appendChild(catalogCardNode(card)));
          setI18n(count, 'action_cards.catalog.count', { count: shown.length, total: catalog.items.length });
        };
        search.addEventListener('input', () => { catalogFilter.query = search.value; apply(); });
        select.addEventListener('change', () => { catalogFilter.timing = select.value; apply(); });

        body.appendChild(h('div', { class: 'catalog__tools' },
          h('div', { class: 'field' }, h('label', { attrs: { for: searchId }, i18n: 'action_cards.catalog.search_label' }), search),
          h('div', { class: 'field' }, h('label', { attrs: { for: timingId }, i18n: 'action_cards.catalog.filter_label' }), select)));
        body.appendChild(count);
        body.appendChild(list);
        apply();
      },
      actions: [{ key: 'common.close', class: 'btn--ghost' }],
    });
    Promise.resolve(callAction('actionCardCatalog'))
      .then((data) => {
        if (!data || !Array.isArray(data.items)) throw new Error('catalog');
        catalog = data;
      })
      .catch(() => { failed = true; })
      .finally(() => {
        if (!overlay.closed) {
          overlay.rerender();
          focusFirst(overlay.el);
        }
      });
    return overlay;
  }

  // ---------------------------------------------------------------- host panel (render)

  function renderHostPanel() {
    const panel = $('#host-panel');
    const isHost = store.isGameHost() && store.isInGame();
    panel.hidden = !isHost;
    if (!isHost) return;
    const phase = store.phase();
    const pending = Number(store.state.game && store.state.game.reveals_pending_count) || 0;
    const skipBtn = $('[data-host-action="skip-discussion"]', panel);
    skipBtn.disabled = phase !== 'discussion' || pending > 0;
    skipBtn.title = pending > 0 ? t('game.discussion_votes.skip_blocked', { count: pending }) : '';
    const pauseBtn = $('[data-host-action="pause"]', panel);
    const paused = store.isPaused();
    pauseBtn.disabled = !['discussion', 'voting'].includes(phase);
    setI18n(pauseBtn, paused ? 'game.pause.host_resume' : 'game.pause.host_pause');
    pauseBtn.setAttribute('aria-pressed', String(paused));
    pauseBtn.classList.toggle('btn--accent', paused);
    const startVoting = $('[data-host-action="start-voting"]', panel);
    startVoting.disabled = !['discussion', 'reveal'].includes(phase);
    const hasTimer = store.timerRemaining() !== null && store.timerRemaining() > 0;
    $('[data-host-action="shorten"]', panel).disabled = !hasTimer;
  }

  function bindGame() {
    $('#btn-open-vote').addEventListener('click', openVoteOverlay);
    $('#btn-open-cards').addEventListener('click', openCardsMenu);
    $('#btn-volunteer').addEventListener('click', (event) => withBusy(event.currentTarget, volunteer));
    $('#btn-leave-game').addEventListener('click', async (event) => {
      const inGame = store.isInGame() && !store.isSpectator();
      const ok = await confirmDialog({ key: inGame ? 'lobby.leave_confirm_game' : 'lobby.leave_confirm', confirmKey: 'game.leave_button', danger: true });
      if (ok) await withBusy(event.target.closest('button'), () => callAction('leave'));
    });

    $$('[data-host-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const action = btn.dataset.hostAction;
        if (action === 'finish') {
          const ok = await confirmDialog({ key: 'game.host.finish_confirm', confirmKey: 'game.host.finish_game', danger: true });
          if (!ok) return;
        }
        if (action === 'skip-discussion') {
          const ok = await confirmDialog({ key: 'game.host.skip_discussion_confirm', confirmKey: 'game.host.skip_discussion' });
          if (!ok) return;
        }
        const map = {
          'skip-discussion': ['game:skip-discussion', {}],
          pause: ['game:pause-timer', { paused: !store.isPaused() }],
          'start-voting': ['game:start-voting', {}],
          'next-phase': ['game:next-phase', {}],
          extend: ['game:adjust-timer', { seconds: HOST_TIMER_STEP }],
          shorten: ['game:adjust-timer', { seconds: -HOST_TIMER_STEP }],
          event: ['game:trigger-event', {}],
          finish: ['game:finish', {}],
        };
        const [event, payload] = map[action];
        await withBusy(btn, () => callAction('hostAction', event, payload));
      });
    });
    $$('[data-host-action="extend"], [data-host-action="shorten"]').forEach((btn) => {
      btn.setAttribute('data-i18n-params', JSON.stringify({ seconds: HOST_TIMER_STEP }));
    });

    $('#btn-pause-vote').addEventListener('click', (event) => withBusy(event.currentTarget, () => callAction('pauseVote')));
    $('#btn-skip-discussion').addEventListener('click', (event) => withBusy(event.currentTarget, () => callAction('discussionVote', 'skip')));
    $('#btn-extra-reveal').addEventListener('click', (event) => withBusy(event.currentTarget, () => callAction('discussionVote', 'extra')));

    $$('[data-game-tab]').forEach((btn) => {
      btn.addEventListener('click', () => setGameTab(btn.dataset.gameTab));
    });
  }

  function setGameTab(tab) {
    $('#game-grid').dataset.activeTab = tab;
    $$('[data-game-tab]').forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.gameTab === tab)));
    if (tab === 'chat') {
      store.setActiveChannel(store.activeChannel);
      renderChat('game', { force: true });
    }
    renderChatTabBadge();
  }

  function renderGame() {
    if (!store.state) return;
    updateSpectatorMode();
    $('#spectator-banner').hidden = !store.isSpectator();
    renderPhaseBar();
    renderDiscussionVotes();
    renderHostPanel();
    renderDisaster();
    fillSettingsList($('#game-settings'), store.settings());
    renderPlayers();
    renderMyCharacter();
    renderChat('game');
    renderChatTabBadge();
  }

  // ---------------------------------------------------------------- final

  function finalResultKey() {
    if (store.isGameHost()) return 'game.finished.host_summary';
    const myId = store.myPlayerId();
    const won = store.winners().some((player) => store.sameId(player.id, myId));
    return won ? 'game.finished.you_won' : 'game.finished.you_lost';
  }

  function finishReasonKey() {
    const info = store.finishedInfo;
    const reason = info && info.reason;
    if (reason === 'host') return 'game.finished.finished_by_host';
    if (reason === 'admin') return 'game.finished.finished_by_admin';
    if (reason === 'deleted') return 'game.finished.finished_deleted';
    if (reason === 'abandoned') return 'chat.system.game_abandoned';
    return null;
  }

  function renderFinal() {
    const lobby = store.lobby();
    if (!lobby) return;
    setI18n($('#final-result'), finalResultKey());
    const meta = [];
    const reason = finishReasonKey();
    if (reason) meta.push(t(reason));
    const played = Number(lobby.current_round) || 0;
    if (played) meta.push(t('game.finished.rounds_played', { count: played }));
    if (lobby.started_at && lobby.finished_at) {
      const seconds = (Date.parse(lobby.finished_at) - Date.parse(lobby.started_at)) / 1000;
      if (Number.isFinite(seconds) && seconds > 0) meta.push(t('game.finished.duration', { duration: i18n.formatDuration(seconds) }));
    }
    setText($('#final-meta'), meta.join(' · '));

    const myId = store.myPlayerId();
    const winnersList = $('#final-winners');
    const losersList = $('#final-eliminated');
    clear(winnersList);
    clear(losersList);
    const winners = store.winners();
    const losers = store.losers();
    if (!winners.length) winnersList.appendChild(h('li', { class: 'muted', i18n: 'common.none' }));
    winners.forEach((player) => winnersList.appendChild(playerCard(player, { info: null, myId, final: true, winner: true })));
    if (!losers.length) losersList.appendChild(h('li', { class: 'muted', i18n: 'common.none' }));
    losers.forEach((player) => losersList.appendChild(playerCard(player, { info: null, myId, final: true })));
  }

  function bindFinal() {
    $('#btn-play-again').addEventListener('click', (event) => withBusy(event.currentTarget, () => callAction('playAgain')));
    $('#btn-back-home').addEventListener('click', (event) => withBusy(event.currentTarget, () => callAction('backHome')));
  }

  // ---------------------------------------------------------------- render orchestration

  let renderQueued = false;

  /** Перемальовує поточний екран (згруповано в один кадр). */
  function render() {
    if (renderQueued) return;
    renderQueued = true;
    global.requestAnimationFrame(() => {
      renderQueued = false;
      renderNow();
    });
  }

  function renderNow() {
    renderHeader();
    if (currentScreen === 'home') renderHome();
    if (currentScreen === 'lobby') renderLobby();
    if (currentScreen === 'game') renderGame();
    if (currentScreen === 'final') renderFinal();
    rerenderOverlays({ liveOnly: true });
  }

  /** Зміна мови: усе, що JS рендерить сам (ігровий контент, дати, числа), малюється наново. */
  function onLocaleChange() {
    chatMounts.forEach((chat) => { chat.renderedKey = ''; });
    renderNow();
    rerenderOverlays();
    const range = $('#create-max');
    if (range) $('#create-max-value').textContent = i18n.formatNumber(range.value);
  }

  function observeTopbar() {
    const header = $('#app-header');
    const apply = () => document.documentElement.style.setProperty('--topbar-h', `${header.offsetHeight}px`);
    apply();
    if (typeof global.ResizeObserver === 'function') new global.ResizeObserver(apply).observe(header);
    else global.addEventListener('resize', apply);
  }

  function init(handlers) {
    actions = handlers || {};
    bindAuth();
    bindHome();
    bindLobby();
    bindGame();
    bindFinal();
    observeTopbar();
    $('#btn-logout').addEventListener('click', async (event) => {
      const ok = await confirmDialog({ key: 'auth.logout_confirm', confirmKey: 'nav.logout' });
      if (ok) await withBusy(event.currentTarget, () => callAction('logout'));
    });
    $('#btn-reload').addEventListener('click', () => global.location.reload());
    $('#btn-card-catalog').addEventListener('click', openCardCatalog);
    i18n.onChange(onLocaleChange);
    store.on('change', () => render());

    // Звукові ефекти ігрових подій (js/sound.js); soundOnce не дає повторів, коли зміна приходить
    // і подією game:*, і в повному lobby:state
    if (global.SoundFX) {
      const sfx = global.SoundFX;
      const playedSounds = new Set();
      const soundOnce = (key, play) => {
        if (playedSounds.has(key)) return;
        playedSounds.add(key);
        play();
      };
      const lobbyKey = () => {
        const lobby = store.lobby();
        return lobby ? `${lobby.id}:${lobby.current_round}` : 'none';
      };
      store.on('game-started', () => soundOnce(`start:${lobbyKey()}:${(store.lobby() && store.lobby().started_at) || ''}`, () => sfx.playDoorHeavy()));
      store.on('finished', () => soundOnce(`finish:${store.lobby() ? store.lobby().id : 'none'}`, () => sfx.playDoorHeavy()));
      store.on('phase', ({ phase }) => {
        if (phase === 'voting') soundOnce(`vote:${lobbyKey()}:${store.timer.endsAt}`, () => sfx.playAlarm());
      });
      store.on('revealed', (detail) => soundOnce(`reveal:${lobbyKey()}:${detail.player_id}:${detail.attribute}`, () => sfx.playCardFlip()));
      store.on('card-used', () => sfx.playActionCard());
      store.on('eliminated', (detail) => soundOnce(`elim:${store.lobby() ? store.lobby().id : 'none'}:${detail.playerId}`, () => sfx.playEliminated()));
    }
    global.addEventListener('resize', () => {
      if (currentScreen === 'game') renderChatTabBadge();
    });
    if (!tickHandle) tickHandle = global.setInterval(tick, 250);
  }

  global.ui = {
    init,
    h,
    showScreen,
    get screen() {
      return currentScreen;
    },
    render,
    renderNow,
    setAuthTab,
    setRejoinHint,
    setConnectionStatus,
    toast,
    toastError,
    announce,
    openOverlay,
    closeOverlay,
    closeAllOverlays,
    confirmDialog,
    openVoteOverlay,
    openResultsOverlay,
    openEliminatedOverlay,
    openEventOverlay,
    openWinnersOverlay,
    openCardsMenu,
    openCardCatalog,
    formatCardResult,
    setGameTab,
    attributeValue,
    playerName,
  };
})(window);

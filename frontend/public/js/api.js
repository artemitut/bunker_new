'use strict';

/**
 * api — обгортка над fetch для REST API «Бункера» (/api).
 *  - JWT зберігається в localStorage (`bunker.token`) і додається як Authorization: Bearer;
 *  - відповіді сервера { success, data } / { success:false, error:{ code, details } } розгортаються:
 *    успіх → data, помилка → ApiError з полями code (ключ i18n errors.*), status, details;
 *  - тайм-аут запиту, мережеві помилки → errors.timeout / errors.network;
 *  - 401 → подія window 'api:unauthorized' (сесія недійсна), токен очищується.
 */
(function initApi(global) {
  const TOKEN_KEY = 'bunker.token';
  const BASE = '/api';
  const DEFAULT_TIMEOUT_MS = 15000;

  class ApiError extends Error {
    constructor(code, { status = 0, details = null, message } = {}) {
      super(message || code);
      this.name = 'ApiError';
      this.code = code || 'errors.unknown';
      this.status = status;
      this.details = details;
    }

    /** Формат, який розуміє i18n.errorMessage(). */
    toPayload() {
      return { error: { code: this.code, details: this.details } };
    }
  }

  let memoryToken = null;

  function getToken() {
    try {
      return global.localStorage.getItem(TOKEN_KEY) || memoryToken;
    } catch (err) {
      return memoryToken;
    }
  }

  function setToken(token) {
    memoryToken = token || null;
    try {
      if (token) global.localStorage.setItem(TOKEN_KEY, token);
      else global.localStorage.removeItem(TOKEN_KEY);
    } catch (err) {
      // localStorage недоступний — токен живе лише в пам'яті вкладки
    }
    global.dispatchEvent(new global.CustomEvent('api:token', { detail: { authenticated: Boolean(token) } }));
  }

  function clearToken() {
    setToken(null);
  }

  function normalizeCode(code) {
    if (typeof code !== 'string' || code === '') return 'errors.unknown';
    return code.includes('.') ? code : `errors.${code}`;
  }

  /** Перетворює будь-яку помилку (ack, відповідь API, Error) на ApiError. */
  function toApiError(raw, status = 0) {
    if (raw instanceof ApiError) return raw;
    if (raw && typeof raw === 'object') {
      const err = raw.error !== undefined ? raw.error : raw;
      if (typeof err === 'string') return new ApiError(normalizeCode(err), { status });
      if (err && typeof err === 'object' && typeof err.code === 'string') {
        return new ApiError(normalizeCode(err.code), { status, details: err.details || null, message: err.message });
      }
      if (raw.name === 'AbortError') return new ApiError('errors.timeout', { status });
      if (raw.name === 'TypeError') return new ApiError('errors.network', { status });
    }
    if (typeof raw === 'string') return new ApiError(normalizeCode(raw), { status });
    return new ApiError(status === 429 ? 'errors.rate_limited' : 'errors.unknown', { status });
  }

  function statusFallback(status) {
    if (status === 401) return 'errors.unauthorized';
    if (status === 403) return 'errors.forbidden';
    if (status === 404) return 'errors.not_found';
    if (status === 409) return 'errors.conflict';
    if (status === 413) return 'errors.payload_too_large';
    if (status === 422 || status === 400) return 'errors.validation';
    if (status === 429) return 'errors.rate_limited';
    if (status >= 500) return 'errors.internal';
    return 'errors.unknown';
  }

  /**
   * Базовий запит.
   * @param {string} method
   * @param {string} path шлях відносно /api, наприклад '/lobby/5/join'
   * @param {object} [options] { body, query, auth = true, timeout, signal }
   */
  async function request(method, path, options = {}) {
    const { body, query, auth = true, timeout = DEFAULT_TIMEOUT_MS } = options;
    let url = `${BASE}${path}`;
    if (query && typeof query === 'object') {
      const params = new URLSearchParams();
      Object.entries(query).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') params.append(key, String(value));
      });
      const qs = params.toString();
      if (qs) url += `?${qs}`;
    }

    const headers = { Accept: 'application/json' };
    const token = auth ? getToken() : null;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (global.i18n && global.i18n.locale) headers['Accept-Language'] = global.i18n.locale;

    const controller = new AbortController();
    const timer = global.setTimeout(() => controller.abort(), timeout);
    if (options.signal) options.signal.addEventListener('abort', () => controller.abort(), { once: true });

    let response;
    try {
      response = await global.fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        credentials: 'same-origin',
        signal: controller.signal,
      });
    } catch (err) {
      global.clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new ApiError('errors.timeout');
      throw new ApiError('errors.network');
    }
    global.clearTimeout(timer);

    let payload = null;
    const contentType = response.headers.get('Content-Type') || '';
    if (response.status !== 204 && contentType.includes('application/json')) {
      try {
        payload = await response.json();
      } catch (err) {
        payload = null;
      }
    }

    if (!response.ok || (payload && payload.success === false)) {
      const error = payload && payload.error
        ? toApiError(payload, response.status)
        : new ApiError(statusFallback(response.status), { status: response.status });
      if (response.status === 401 && auth && token) {
        clearToken();
        global.dispatchEvent(new global.CustomEvent('api:unauthorized', { detail: { code: error.code } }));
      }
      throw error;
    }

    if (payload && Object.prototype.hasOwnProperty.call(payload, 'data')) return payload.data;
    return payload;
  }

  const get = (path, options) => request('GET', path, options);
  const post = (path, body, options = {}) => request('POST', path, { ...options, body: body === undefined ? {} : body });
  const patch = (path, body, options = {}) => request('PATCH', path, { ...options, body });
  const put = (path, body, options = {}) => request('PUT', path, { ...options, body });
  const del = (path, options) => request('DELETE', path, options);

  const enc = encodeURIComponent;

  const auth = {
    /** @returns {Promise<{token, user}>} */
    async register({ username, password, email, locale, avatar_color: avatarColor }) {
      const data = await post('/auth/register', { username, password, email: email || undefined, locale, avatar_color: avatarColor }, { auth: false });
      setToken(data.token);
      return data;
    },
    async login({ login, password }) {
      const data = await post('/auth/login', { login, password }, { auth: false });
      setToken(data.token);
      return data;
    },
    async guest({ nickname, locale }) {
      const data = await post('/auth/guest', { nickname: nickname || undefined, locale }, { auth: false });
      setToken(data.token);
      return data;
    },
    async me() {
      const data = await get('/auth/me');
      return data.user;
    },
    async updateMe(changes) {
      const data = await patch('/auth/me', changes);
      return data.user;
    },
    logout() {
      clearToken();
    },
  };

  const lobby = {
    create({ name, max_players: maxPlayers, has_host: hasHost, nickname }) {
      return post('/lobby', { name, max_players: maxPlayers, has_host: hasHost, nickname: nickname || undefined });
    },
    current: () => get('/lobby/current'),
    byCode: (code) => get(`/lobby/code/${enc(String(code).trim().toUpperCase())}`),
    get: (id) => get(`/lobby/${enc(id)}`),
    join: (id, nickname) => post(`/lobby/${enc(id)}/join`, { nickname: nickname || undefined }),
    ready: (id, ready) => post(`/lobby/${enc(id)}/ready`, typeof ready === 'boolean' ? { ready } : {}),
    start: (id) => post(`/lobby/${enc(id)}/start`),
    leave: (id) => post(`/lobby/${enc(id)}/leave`),
    /** Правила партії (лише організатор, до старту): { discussion_timer_seconds?, …, events_enabled? }. */
    updateSettings: (id, settings) => patch(`/lobby/${enc(id)}/settings`, { settings }),
  };

  const game = {
    vote: (id, targetId) => post(`/game/${enc(id)}/vote`, { targetId }),
    reveal: (id, attribute) => post(`/game/${enc(id)}/reveal`, { attribute }),
    useActionCard: (id, cardId, params = {}) => post(`/game/${enc(id)}/action-card/${enc(cardId)}`, params),
    myCharacter: (id) => get(`/game/${enc(id)}/my-character`),
    votes: (id) => get(`/game/${enc(id)}/votes`),
    /** Голос за дострокове завершення обговорення (ведучий — миттєвий перехід до голосування). */
    skipDiscussion: (id, vote) => post(`/game/${enc(id)}/skip-discussion`, typeof vote === 'boolean' ? { vote } : {}),
    /** Голос за додаткове відкриття характеристики в поточному раунді. */
    extraReveal: (id, vote) => post(`/game/${enc(id)}/extra-reveal`, typeof vote === 'boolean' ? { vote } : {}),
    /** Довідник усіх активних карток дій (без даних про руки гравців). */
    actionCards: () => get('/game/action-cards'),
    /** Пауза ведучим (paused: true / false). */
    pause: (id, paused) => post(`/game/${enc(id)}/pause`, typeof paused === 'boolean' ? { paused } : {}),
    /** Голос живого гравця за паузу / продовження (без ведучого). */
    pauseVote: (id, vote, action) => post(`/game/${enc(id)}/pause-vote`, {
      ...(typeof vote === 'boolean' ? { vote } : {}),
      ...(action ? { action } : {}),
    }),
  };

  // Мова зберігається в профілі через цей модуль (а не напряму з i18n.js), щоб 401 оброблявся однаково.
  if (global.i18n && typeof global.i18n.configure === 'function') {
    global.i18n.configure({
      getToken,
      tokenStorageKey: TOKEN_KEY,
      saveProfileLocale: (locale) => auth.updateMe({ locale }),
    });
  }

  global.api = {
    ApiError,
    TOKEN_KEY,
    request,
    get,
    post,
    patch,
    put,
    del,
    getToken,
    setToken,
    clearToken,
    toApiError,
    auth,
    lobby,
    game,
  };
})(window);

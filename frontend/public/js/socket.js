'use strict';

/**
 * socketClient — з'єднання Socket.IO з сервером «Бункера».
 *  - JWT передається в handshake.auth.token (функцією, тож при кожному перепідключенні береться свіжий токен);
 *  - emit(event, payload) повертає Promise: ack { success:true, data } → data, інакше ApiError;
 *    lobbyId додається до payload автоматично; тайм-аут підтвердження → errors.ack_timeout;
 *  - автоматичне перепідключення: після кожного (пере)підключення клієнт сам надсилає lobby:join { lobbyId }
 *    і отримує повний актуальний стан лобі/гри (подія 'resync');
 *  - on(event, fn) — підписка на події сервера (lobby:*, game:*, chat:*) та службові:
 *      'status'  { status: connecting|connected|reconnecting|disconnected|failed, attempt, restored }
 *      'resync'  { state, chat }  — повний стан після lobby:join
 *      'unauthorized' { code }    — сервер відхилив JWT.
 */
(function initSocketClient(global) {
  const ACK_TIMEOUT_MS = 10000;
  const AUTH_ERRORS = new Set([
    'errors.unauthorized',
    'errors.token_invalid',
    'errors.token_expired',
    'errors.account_disabled',
    'errors.socket_unauthorized',
  ]);

  const listeners = new Map();
  let socket = null;
  let lobbyId = null;
  let status = 'disconnected';
  let everConnected = false;
  let joinInFlight = null;
  let manualDisconnect = false;

  function fire(event, ...args) {
    const set = listeners.get(event);
    if (!set) return;
    Array.from(set).forEach((fn) => {
      try {
        fn(...args);
      } catch (err) {
        global.console.error(`[socket] listener for "${event}" failed`, err);
      }
    });
  }

  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => off(event, fn);
  }

  function off(event, fn) {
    const set = listeners.get(event);
    if (set) set.delete(fn);
  }

  function setStatus(next, extra = {}) {
    status = next;
    fire('status', { status: next, ...extra });
  }

  function toError(raw) {
    return global.api.toApiError(raw);
  }

  /** Надсилає подію з підтвердженням. Повертає data з ack або кидає ApiError. */
  function emit(event, payload = {}, { timeout = ACK_TIMEOUT_MS, withLobby = true } = {}) {
    return new Promise((resolve, reject) => {
      if (!socket || !socket.connected) {
        reject(new global.api.ApiError('errors.network'));
        return;
      }
      const body = { ...payload };
      if (withLobby && lobbyId && body.lobbyId === undefined) body.lobbyId = lobbyId;
      socket.timeout(timeout).emit(event, body, (err, response) => {
        if (err) {
          reject(new global.api.ApiError('errors.ack_timeout'));
          return;
        }
        if (response && response.success) resolve(response.data === undefined ? null : response.data);
        else reject(toError(response || 'errors.unknown'));
      });
    });
  }

  /** Вхід у кімнату лобі (або повернення після розриву) з отриманням повного стану. */
  async function joinLobby(id, { nickname, code } = {}) {
    const payload = {};
    if (id) payload.lobbyId = id;
    if (code) payload.code = code;
    if (nickname) payload.nickname = nickname;
    const data = await emit('lobby:join', payload, { withLobby: false });
    const state = data && data.lobby ? data : data && data.state ? data.state : data;
    if (state && state.lobby) lobbyId = state.lobby.id;
    fire('resync', { state, chat: state && state.chat ? state.chat : null });
    return state;
  }

  function rejoin(restored) {
    if (!lobbyId || joinInFlight) return joinInFlight;
    joinInFlight = joinLobby(lobbyId)
      .then((state) => {
        if (restored) fire('status', { status: 'connected', restored: true });
        return state;
      })
      .catch((err) => {
        // Лобі зникло або гравця вже немає в ньому — стан скидається на рівні застосунку
        fire('rejoin-failed', err);
        return null;
      })
      .finally(() => {
        joinInFlight = null;
      });
    return joinInFlight;
  }

  function connect() {
    if (socket) {
      if (!socket.connected && !socket.active) socket.connect();
      return socket;
    }
    if (typeof global.io !== 'function') {
      setStatus('failed', { reason: 'client_missing' });
      return null;
    }
    manualDisconnect = false;
    setStatus('connecting');

    socket = global.io({
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      auth: (cb) => cb({ token: global.api.getToken() }),
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
      randomizationFactor: 0.4,
      timeout: 15000,
    });

    socket.on('connect', () => {
      const restored = everConnected;
      everConnected = true;
      setStatus('connected', { restored: false });
      if (lobbyId) rejoin(restored);
    });

    socket.on('disconnect', (reason) => {
      if (manualDisconnect || reason === 'io client disconnect') {
        setStatus('disconnected', { reason });
        return;
      }
      setStatus('reconnecting', { reason, attempt: 0 });
      // Сервер розірвав з'єднання сам — socket.io не перепідключається автоматично
      if (reason === 'io server disconnect') socket.connect();
    });

    socket.on('connect_error', (err) => {
      const code = (err && err.data && err.data.code) || (err && err.message) || '';
      if (AUTH_ERRORS.has(code)) {
        setStatus('failed', { reason: code });
        fire('unauthorized', { code });
        return;
      }
      if (!socket.active) {
        setStatus('failed', { reason: code });
        return;
      }
      setStatus(everConnected ? 'reconnecting' : 'connecting', { attempt: 0 });
    });

    socket.io.on('reconnect_attempt', (attempt) => setStatus('reconnecting', { attempt }));
    socket.io.on('reconnect_failed', () => setStatus('failed', { reason: 'reconnect_failed' }));

    // Усі події сервера (lobby:*, game:*, chat:*) → підписники
    socket.onAny((event, ...args) => fire(event, ...args));

    return socket;
  }

  function disconnect() {
    manualDisconnect = true;
    lobbyId = null;
    everConnected = false;
    if (socket) {
      socket.offAny();
      socket.removeAllListeners();
      socket.io.removeAllListeners();
      socket.disconnect();
      socket = null;
    }
    setStatus('disconnected', { reason: 'manual' });
  }

  /** Повторне підключення з новим токеном (після входу під іншим акаунтом). */
  function reconnectWithNewToken() {
    const keepLobby = lobbyId;
    disconnect();
    lobbyId = keepLobby;
    connect();
  }

  function setLobby(id) {
    lobbyId = id || null;
  }

  // Повернення мережі / вкладки — пришвидшуємо перепідключення
  global.addEventListener('online', () => {
    if (socket && !socket.connected) socket.connect();
  });
  global.document.addEventListener('visibilitychange', () => {
    if (global.document.visibilityState === 'visible' && socket && !socket.connected && !manualDisconnect) socket.connect();
  });

  global.socketClient = {
    connect,
    disconnect,
    reconnectWithNewToken,
    emit,
    on,
    off,
    joinLobby,
    rejoin,
    setLobby,
    get lobbyId() {
      return lobbyId;
    },
    get status() {
      return status;
    },
    get connected() {
      return Boolean(socket && socket.connected);
    },
  };
})(window);

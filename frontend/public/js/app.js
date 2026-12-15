'use strict';

/**
 * app — точка входу SPA «Бункера».
 *  - маршрутизація екранів: auth → home → lobby → game → final (hash: #/login, #/, #/lobby/CODE, #/game/CODE,
 *    #/final/CODE, запрошення #/join/CODE); екран визначається станом із сервера, а не лише адресою;
 *  - відновлення сесії після перезавантаження: JWT → GET /api/auth/me → GET /api/lobby/current → Socket.IO lobby:join;
 *  - дії користувача (вхід, лобі, гра, чат, ведучий) через socket.js (з ack) із запасним REST там, де він є;
 *  - перемикання мови (UK / EN / DE) повністю на клієнті: i18n.js перекладає data-i18n, ui перемальовує
 *    ігровий контент; стан гри, відкриті оверлеї й таймер не скидаються.
 */
(function initApp(global) {
  const { api, socketClient, gameStore: store, ui, i18n } = global;
  const t = (key, params) => i18n.t(key, params);

  let homeOverride = false;
  let pendingJoinCode = null;
  let settingHash = false;
  let leaving = false;
  let catalogCache = null;
  const shownOverlays = new Set();

  // ---------------------------------------------------------------- routing

  function desiredScreen() {
    if (!store.user) return 'auth';
    const lobby = store.lobby();
    if (!lobby || homeOverride) return 'home';
    if (lobby.status === 'waiting') return 'lobby';
    if (lobby.status === 'finished') return 'final';
    return 'game';
  }

  function hashFor(screen) {
    const lobby = store.lobby();
    switch (screen) {
      case 'auth': return '#/login';
      case 'lobby': return lobby ? `#/lobby/${lobby.code}` : '#/';
      case 'game': return lobby ? `#/game/${lobby.code}` : '#/';
      case 'final': return lobby ? `#/final/${lobby.code}` : '#/';
      default: return '#/';
    }
  }

  function applyRoute() {
    const screen = desiredScreen();
    if (ui.screen !== screen) ui.showScreen(screen);
    else ui.render();
    const hash = hashFor(screen);
    if (global.location.hash !== hash && !(screen === 'auth' && pendingJoinCode)) {
      settingHash = true;
      global.history.replaceState(null, '', hash);
      settingHash = false;
    }
    if (screen === 'home') ui.setRejoinHint(store.lobby() && homeOverride ? store.state : null);
  }

  function parseHash() {
    const hash = global.location.hash.replace(/^#\/?/, '');
    const [section, param] = hash.split('/');
    return { section: section || '', param: param || '' };
  }

  function onHashChange() {
    if (settingHash) return;
    const { section, param } = parseHash();
    if (section === 'join' && /^[A-Za-z0-9]{6}$/.test(param)) {
      pendingJoinCode = param.toUpperCase();
      if (store.user) usePendingJoinCode();
      return;
    }
    if (section === '' || section === 'home') homeOverride = Boolean(store.lobby());
    else if (['lobby', 'game', 'final'].includes(section)) homeOverride = false;
    applyRoute();
  }

  function usePendingJoinCode() {
    if (!pendingJoinCode) return;
    const code = pendingJoinCode;
    pendingJoinCode = null;
    homeOverride = Boolean(store.lobby());
    applyRoute();
    const input = global.document.getElementById('join-code');
    if (input) {
      input.value = code;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      global.document.getElementById('join-nickname').focus();
    }
  }

  // ---------------------------------------------------------------- helpers

  /** Дія через Socket.IO (з ack), а якщо з'єднання немає — через REST (якщо є відповідник). */
  async function call(event, payload = {}, restFallback) {
    if (socketClient.connected) return socketClient.emit(event, payload);
    if (typeof restFallback === 'function') return restFallback();
    throw new api.ApiError('errors.network');
  }

  /** Виконує дію; помилку показує тостом. Повертає true/false. */
  async function attempt(fn) {
    try {
      await fn();
      return true;
    } catch (err) {
      ui.toastError(err);
      return false;
    }
  }

  function applyLobbyResponse(data) {
    const state = data && data.lobby ? data : data && data.state ? data.state : null;
    if (state) store.applyState(state, { source: 'rest' });
    return state;
  }

  /** Вхід у кімнату Socket.IO для лобі (і отримання повного стану). */
  async function attachToLobby(lobbyId) {
    socketClient.setLobby(lobbyId);
    if (socketClient.connected) {
      try {
        await socketClient.joinLobby(lobbyId);
      } catch (err) {
        ui.toastError(err);
      }
    } else {
      socketClient.connect();
    }
  }

  async function loadChatHistory() {
    if (store.chatHistoryLoaded || !socketClient.connected || !store.lobby()) return;
    store.chatHistoryLoaded = true;
    const channels = store.isSpectator() ? ['main', 'spectators'] : ['main'];
    for (const channel of channels) {
      try {
        const data = await socketClient.emit('chat:history', { channel });
        const messages = Array.isArray(data) ? data : data && Array.isArray(data.messages) ? data.messages : [];
        store.mergeChat(messages.map((m) => ({ channel, ...m })));
      } catch (err) {
        // Історія чату необов'язкова: нові повідомлення все одно прийдуть через chat:message
      }
    }
  }

  function resetLobby() {
    socketClient.setLobby(null);
    store.resetAll();
    shownOverlays.clear();
    ui.closeAllOverlays();
    homeOverride = false;
  }

  async function signedIn(user, { welcome = null } = {}) {
    store.setUser(user);
    await i18n.syncWithProfile(user);
    if (welcome) ui.toast({ type: 'success', key: welcome, params: { username: user.username } });
    socketClient.connect();

    let current = null;
    try {
      current = await api.lobby.current();
    } catch (err) {
      current = null;
    }
    if (current && current.lobby) {
      store.applyState(current, { source: 'current' });
      // Після кінця гри лобі лишається в історії, але повертати туди при вході не треба
      if (current.lobby.status === 'finished') resetLobby();
      else await attachToLobby(current.lobby.id);
    }
    applyRoute();
    usePendingJoinCode();
  }

  function signedOut({ toastKey } = {}) {
    socketClient.disconnect();
    api.clearToken();
    resetLobby();
    store.setUser(null);
    ui.showScreen('auth');
    ui.setAuthTab('login');
    if (toastKey) ui.toast({ type: toastKey === 'auth.session_expired' ? 'warning' : 'info', key: toastKey });
    applyRoute();
  }

  // ---------------------------------------------------------------- actions for ui

  const actions = {
    async login({ login, password }) {
      try {
        const { user } = await api.auth.login({ login, password });
        await signedIn(user, { welcome: 'auth.welcome_back' });
        return null;
      } catch (err) {
        return api.toApiError(err);
      }
    },

    async register({ username, email, password }) {
      try {
        const { user } = await api.auth.register({ username, email, password, locale: i18n.locale });
        await signedIn(user, { welcome: 'auth.welcome' });
        return null;
      } catch (err) {
        return api.toApiError(err);
      }
    },

    async guest({ nickname }) {
      try {
        const { user } = await api.auth.guest({ nickname, locale: i18n.locale });
        await signedIn(user, { welcome: 'auth.welcome' });
        return null;
      } catch (err) {
        return api.toApiError(err);
      }
    },

    async logout() {
      signedOut({ toastKey: 'auth.logged_out' });
    },

    async previewCode(code) {
      try {
        return await api.lobby.byCode(code);
      } catch (err) {
        return { error: api.toApiError(err) };
      }
    },

    async createLobby(values) {
      try {
        const data = await api.lobby.create(values);
        const state = applyLobbyResponse(data);
        homeOverride = false;
        if (state) await attachToLobby(state.lobby.id);
        applyRoute();
        return null;
      } catch (err) {
        return api.toApiError(err);
      }
    },

    async joinLobby({ code, nickname }) {
      try {
        const summary = await api.lobby.byCode(code);
        const current = store.lobby();
        if (current && store.sameId(current.id, summary.id)) {
          homeOverride = false;
          applyRoute();
          return null;
        }
        const data = await api.lobby.join(summary.id, nickname);
        const state = applyLobbyResponse(data);
        homeOverride = false;
        await attachToLobby(state ? state.lobby.id : summary.id);
        applyRoute();
        return null;
      } catch (err) {
        return api.toApiError(err);
      }
    },

    async rejoin() {
      homeOverride = false;
      if (!store.lobby()) {
        try {
          const current = await api.lobby.current();
          if (current && current.lobby) {
            store.applyState(current, { source: 'current' });
            await attachToLobby(current.lobby.id);
          }
        } catch (err) {
          ui.toastError(err);
        }
      }
      applyRoute();
    },

    ready(ready) {
      const lobby = store.lobby();
      if (!lobby) return false;
      return attempt(async () => {
        const data = await call('lobby:ready', { ready }, () => api.lobby.ready(lobby.id, ready));
        applyLobbyResponse(data);
      });
    },

    start() {
      const lobby = store.lobby();
      if (!lobby) return false;
      return attempt(async () => {
        const data = await call('game:start', {}, () => api.lobby.start(lobby.id));
        applyLobbyResponse(data);
      });
    },

    async leave() {
      const lobby = store.lobby();
      if (!lobby) return true;
      leaving = true;
      const ok = await attempt(() => call('lobby:leave', {}, () => api.lobby.leave(lobby.id)));
      leaving = false;
      if (ok) {
        resetLobby();
        applyRoute();
      }
      return ok;
    },

    reveal(attribute) {
      return attempt(async () => {
        await call('game:reveal', { attribute }, () => api.game.reveal(store.lobby().id, attribute));
        store.markRevealed(store.round());
        ui.render();
      });
    },

    vote(targetId) {
      return attempt(async () => {
        await call('game:vote', { targetId }, () => api.game.vote(store.lobby().id, targetId));
        store.setLocalVote(targetId);
        ui.toast({ type: 'success', key: 'toast.vote_registered', timeout: 2500 });
      });
    },

    async useCard(entry, params) {
      const card = store.cardData(entry);
      try {
        await call('game:use-action-card', { cardId: entry.id, ...params }, () => api.game.useActionCard(store.lobby().id, entry.id, params));
        // Приватний результат (підглядання, обмін) приходить окремою подією game:action-card-result
        ui.toast({ type: 'success', key: 'action_cards.success', params: { card: i18n.localize(card, 'name') } });
        ui.render();
        return true;
      } catch (err) {
        ui.toastError(err);
        return false;
      }
    },

    sendChat({ content, channel }) {
      return attempt(async () => {
        const message = await call('chat:send', { content, channel });
        if (message && message.id) store.mergeChat([message]);
      });
    },

    /**
     * Збереження правил партії організатором. Кидає ApiError (деталі валідації потрібні формі),
     * тому без attempt(): помилки обробляє ui.
     */
    async updateLobbySettings(settings) {
      const lobby = store.lobby();
      if (!lobby) throw new api.ApiError('errors.lobby_not_found');
      const data = await call('lobby:update-settings', { settings }, () => api.lobby.updateSettings(lobby.id, settings));
      applyLobbyResponse(data);
      return data;
    },

    /** Голос у фазі обговорення: kind = 'skip' (до голосування) або 'extra' (додаткове відкриття). */
    discussionVote(kind) {
      const lobby = store.lobby();
      if (!lobby) return false;
      const socketEvent = kind === 'extra' ? 'game:extra-reveal-vote' : 'game:skip-discussion';
      const http = kind === 'extra' ? () => api.game.extraReveal(lobby.id) : () => api.game.skipDiscussion(lobby.id);
      return attempt(async () => {
        const result = await call(socketEvent, {}, http);
        if (result && typeof result.voted === 'boolean' && !result.skipped) {
          ui.toast({ type: 'info', key: result.voted ? 'game.discussion_votes.vote_saved' : 'game.discussion_votes.vote_removed', timeout: 2000 });
        }
      });
    },

    /** Голос за паузу або продовження гри (режим без ведучого). */
    pauseVote() {
      const lobby = store.lobby();
      if (!lobby) return false;
      return attempt(async () => {
        // action — за що саме натиснуто кнопку: якщо стан паузи тим часом змінився, голос не переноситься
        const action = store.pauseVotes().action;
        const result = await call('game:pause-vote', { action }, () => api.game.pauseVote(lobby.id, undefined, action));
        if (result && !result.changed && !result.stale && typeof result.voted === 'boolean') {
          ui.toast({ type: 'info', key: result.voted ? 'game.discussion_votes.vote_saved' : 'game.discussion_votes.vote_removed', timeout: 2000 });
        }
      });
    },

    /** Довідник карток дій (кешується на сесію сторінки). */
    async actionCardCatalog() {
      if (!catalogCache) catalogCache = api.game.actionCards().catch((err) => { catalogCache = null; throw err; });
      return catalogCache;
    },

    hostAction(event, payload) {
      return attempt(() => call(event, payload));
    },

    volunteer() {
      return attempt(() => call('game:volunteer', {}));
    },

    async playAgain() {
      resetLobby();
      applyRoute();
      const input = global.document.getElementById('create-name');
      if (input) input.focus();
    },

    async backHome() {
      resetLobby();
      applyRoute();
    },
  };

  // ---------------------------------------------------------------- store → overlays, toasts, announcements

  function onceOverlay(key, fn) {
    if (shownOverlays.has(key)) return;
    shownOverlays.add(key);
    fn();
  }

  function bindStoreEvents() {
    store.on('change', () => {
      if (store.user) applyRoute();
    });

    store.on('game-started', () => {
      const lobby = store.lobby();
      const disaster = store.state && store.state.game && store.state.game.disaster;
      homeOverride = false;
      applyRoute();
      if (!lobby || !disaster) return;
      onceOverlay(`started:${lobby.id}:${lobby.started_at || ''}`, () => {
        ui.openOverlay({
          id: 'disaster',
          variant: 'event',
          icon: '☢',
          titleKey: 'game.overlay.disaster_title',
          titleParams: { name: { uk: disaster.name_uk, en: disaster.name_en, de: disaster.name_de } },
          live: true,
          render: (body) => {
            const game = store.state && store.state.game;
            const d = (game && game.disaster) || disaster;
            body.appendChild(ui.h('p', { text: i18n.localize(d, 'description') }));
            if (game && game.bunker_capacity) body.appendChild(ui.h('p', { class: 'final-hero__result', i18n: 'game.capacity', i18nParams: { capacity: game.bunker_capacity } }));
            const l = store.lobby();
            if (l && l.total_rounds) body.appendChild(ui.h('p', { class: 'muted', i18n: 'chat.system.bunker_info', i18nParams: { capacity: (game && game.bunker_capacity) || '—', rounds: l.total_rounds } }));
            body.appendChild(ui.h('p', { class: 'muted', i18n: store.isGameHost() ? 'game.host.you_are_host' : 'game.phase_hints.discussion' }));
          },
          actions: [{ key: 'game.overlay.continue', class: 'btn--primary', autofocus: true }],
        });
      });
    });

    store.on('phase', ({ phase }) => {
      ui.announce(t('chat.system.phase_changed', { phase: { key: `game.phases.${phase}` } }));
      if (phase !== 'voting') ui.closeOverlay('vote');
      if (phase !== 'result') ui.closeOverlay('results');
      const lobby = store.lobby();
      if (!lobby) return;
      if (phase === 'voting' && store.canVote()) {
        onceOverlay(`vote:${lobby.id}:${lobby.current_round}:${store.timer.endsAt}`, () => ui.openVoteOverlay());
      }
      if (phase === 'result') {
        onceOverlay(`results:${lobby.id}:${lobby.current_round}:${store.timer.endsAt}`, () => ui.openResultsOverlay());
      }
      if (['discussion', 'reveal'].includes(phase) && store.isActivePlayer() && !store.revealedThisRound() && store.nextReveal()) {
        ui.toast({ type: 'info', key: 'toast.your_turn_reveal' });
      }
    });

    global.addEventListener('scene3d:auto-disabled', () => {
      ui.toast({ type: 'warning', key: 'effects.scene3d_auto_off', timeout: 8000 });
      ui.announce(t('effects.scene3d_auto_off'));
    });

    store.on('event-personal', ({ text }) => {
      const message = i18n.localize(text);
      if (!message) return;
      ui.toast({ type: 'warning', text: message, timeout: 7000 });
      ui.announce(message);
    });

    store.on('pause', ({ paused }) => {
      ui.toast({ type: paused ? 'warning' : 'info', key: paused ? 'game.pause.paused_toast' : 'game.pause.resumed_toast', timeout: 3000 });
      ui.announce(t(paused ? 'game.pause.paused_toast' : 'game.pause.resumed_toast'));
    });

    store.on('settings-updated', ({ changed, byMe }) => {
      if (byMe || !changed.length) return;
      ui.toast({ type: 'warning', key: 'lobby.settings_changed_toast', timeout: 6000 });
      ui.announce(t('lobby.settings_changed_toast'));
    });

    store.on('extra-reveal', ({ round, limit }) => {
      const lobby = store.lobby();
      if (!lobby) return;
      onceOverlay(`extra:${lobby.id}:${round}`, () => {
        ui.toast({ type: 'info', key: 'game.discussion_votes.extra_used', params: { limit } });
        ui.announce(t('game.discussion_votes.extra_used', { limit }));
      });
    });

    store.on('new-round', ({ round }) => {
      const lobby = store.lobby();
      if (!lobby) return;
      onceOverlay(`round:${lobby.id}:${round}`, () => {
        ui.toast({ type: 'info', key: 'game.overlay.new_round_title', params: { round } });
        ui.announce(t('game.overlay.new_round_title', { round }));
      });
    });

    store.on('eliminated', (detail) => {
      const lobby = store.lobby();
      if (!lobby) return;
      onceOverlay(`elim:${lobby.id}:${detail.playerId}`, () => ui.openEliminatedOverlay(detail));
      if (detail.isMe) {
        store.chatHistoryLoaded = false;
        loadChatHistory();
      }
    });

    store.on('event', (entry) => {
      const event = entry.event || entry;
      // Візуальна реакція на подію: у 3D-сцені, а без 3D — короткий ефект поверх інтерфейсу
      if (global.eventFx) {
        const kind = global.eventFx.kindOf(entry);
        const scene = global.Scene3D;
        const played = scene && scene.isEnabled() && scene.playEventEffect(kind);
        if (!played) global.eventFx.play2d(kind);
      }
      onceOverlay(`event:${store.lobby() && store.lobby().id}:${entry.round}:${event.id || event.code || entry.received_at}`, () => ui.openEventOverlay(entry));
    });

    store.on('card-used', (detail) => {
      if (detail.isMe) return;
      const myId = store.myPlayerId();
      if (detail.target_id !== undefined && store.sameId(detail.target_id, myId)) {
        const card = detail.card || {};
        ui.toast({
          type: 'warning',
          key: 'action_cards.used_on_you',
          params: { nickname: detail.player ? detail.player.nickname : t('common.unknown'), card: { uk: card.name_uk, en: card.name_en, de: card.name_de } },
          timeout: 7000,
        });
      }
    });

    // Приватний результат картки (game:action-card-result): власнику або цілі обміну
    store.on('card-result', (payload) => {
      ui.toast({ type: 'info', text: ui.formatCardResult(payload.result), timeout: 10000 });
    });

    store.on('finished', () => {
      const lobby = store.lobby();
      homeOverride = false;
      ui.closeAllOverlays();
      applyRoute();
      if (lobby) onceOverlay(`finished:${lobby.id}`, () => ui.openWinnersOverlay());
    });

    store.on('left', () => {
      if (leaving) return;
      resetLobby();
      applyRoute();
      ui.toast({ type: 'warning', key: 'lobby.removed' });
    });
  }

  // ---------------------------------------------------------------- socket wiring

  function bindSocketEvents() {
    store.bindSocket(socketClient);

    socketClient.on('status', (detail) => {
      ui.setConnectionStatus(detail);
      if (detail.status === 'connected' && detail.restored) ui.toast({ type: 'success', key: 'connection.restored', timeout: 3000 });
    });

    socketClient.on('resync', () => {
      loadChatHistory();
      applyRoute();
    });

    socketClient.on('rejoin-failed', (err) => {
      const code = err && err.code;
      if (['errors.not_in_lobby', 'errors.lobby_not_found', 'errors.forbidden'].includes(code)) {
        resetLobby();
        applyRoute();
      }
      ui.toastError(err);
    });

    socketClient.on('unauthorized', () => signedOut({ toastKey: 'auth.session_expired' }));
  }

  // ---------------------------------------------------------------- boot

  async function boot() {
    try {
      await i18n.ready;
    } catch (err) {
      // Словник не завантажився — t() поверне ключі, а тост пояснить проблему
      global.console.error(err);
    }

    ui.init(actions);
    bindSocketEvents();
    bindStoreEvents();

    global.addEventListener('hashchange', onHashChange);
    global.addEventListener('api:unauthorized', () => {
      if (store.user) signedOut({ toastKey: 'auth.session_expired' });
    });
    global.addEventListener('i18n:profile-sync-error', () => ui.toast({ type: 'warning', key: 'lang.sync_failed' }));
    global.addEventListener('i18n:load-error', () => ui.toast({ type: 'error', key: 'errors.locale_load_failed' }));
    i18n.onChange((locale) => ui.announce(t('lang.changed', { language: t(`lang.${locale}`) })));
    global.addEventListener('offline', () => ui.setConnectionStatus({ status: 'reconnecting' }));

    const { section, param } = parseHash();
    if (section === 'join' && /^[A-Za-z0-9]{6}$/.test(param)) pendingJoinCode = param.toUpperCase();
    if (section === 'register') ui.setAuthTab('register');

    if (!api.getToken()) {
      ui.showScreen('auth');
      applyRoute();
      return;
    }
    try {
      const user = await api.auth.me();
      await signedIn(user);
    } catch (err) {
      const code = err && err.code;
      if (['errors.network', 'errors.timeout', 'errors.internal', 'errors.rate_limited'].includes(code)) {
        // Сервер тимчасово недоступний: токен не стираємо, пропонуємо спробувати ще раз
        ui.showScreen('auth');
        ui.toastError(err);
        ui.setConnectionStatus({ status: 'failed' });
      } else {
        signedOut({ toastKey: 'auth.session_expired' });
      }
    }
  }

  if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);

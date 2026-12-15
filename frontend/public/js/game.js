'use strict';

/**
 * gameStore — клієнтський стор стану «Бункера».
 * Сервер є єдиним джерелом правди: повний персональний стан приходить у lobby:state (після кожної зміни
 * та при перепідключенні), а події game:* лише оновлюють його миттєво й запускають оверлеї.
 *
 * Що зберігається: користувач, лобі, раунд і фаза, гравці з розкритими характеристиками,
 * мій персонаж і картки дій, голосування, події, чат (main / spectators), таймер за timer_ends_at
 * (із поправкою на різницю годинників клієнта й сервера), тайм-аути відключених гравців.
 *
 * Події стора (store.on): change, phase, timer, new-round, revealed, vote-cast, eliminated,
 * card-used, event, finished, game-started, chat, left, player-disconnected, player-reconnected,
 * discussion-votes, extra-reveal, settings-updated, pause.
 */
(function initGameStore(global) {
  const ATTRIBUTES = Object.freeze(['profession', 'biology', 'health', 'hobby', 'skill', 'trait', 'phobia', 'personal_item']);
  const IN_GAME_STATUSES = Object.freeze(['playing', 'voting']);
  const ALIVE_STATUSES = Object.freeze(['active', 'disconnected']);
  const PHASE_TIMER_SETTINGS = Object.freeze({
    discussion: 'discussion_timer_seconds',
    reveal: 'reveal_timer_seconds',
    voting: 'vote_timer_seconds',
    result: 'result_timer_seconds',
    event: 'event_timer_seconds',
  });
  /** Фази, у яких діє кожен timing картки дій (сервер перевіряє те саме, тут — лише підказка в UI). */
  const TIMING_PHASES = Object.freeze({
    before_vote: ['discussion', 'reveal'],
    during_vote: ['voting'],
    after_vote: ['result'],
    anytime: ['discussion', 'reveal', 'voting', 'result', 'event'],
  });
  /** Що потрібно обрати для кожного ефекту картки. */
  const CARD_REQUIREMENTS = Object.freeze({
    immunity_once: {},
    immunity_conditional: {},
    double_vote: {},
    revote: {},
    random_event: {},
    swap_one: { attributes: 1, attributeSource: 'own' },
    swap_two: { attributes: 2, attributeSource: 'own' },
    extra_reveal: { attributes: 1, attributeSource: 'own_hidden' },
    peek_attribute: { target: true, attributes: 1, attributeSource: 'target_hidden' },
    exchange_attributes: { target: true, attributes: 1, attributeSource: 'own' },
    cancel_vote: { target: true },
    block_action_card: { target: true },
    protect_ally: { target: true },
    sabotage: { target: true },
    steal_vote: { target: true, secondTarget: true },
  });
  const CHAT_LIMIT = 300;

  const listeners = new Map();

  const data = {
    user: null,
    state: null,
    serverOffset: 0,
    timer: { phase: null, endsAt: null, total: null },
    chat: { main: [], spectators: [] },
    chatIds: new Set(),
    chatHistoryLoaded: false,
    unread: { main: 0, spectators: 0 },
    activeChannel: 'main',
    disconnects: new Map(),
    localVotes: new Map(),
    voteKey: null,
    myRevealRound: null,
    // Пауза таймера: { paused, remainingMs, autoResumeAt, phase } (з lobby:state і game:timer-paused)
    pause: null,
    pauseVotes: null,
    discussionVotes: null,
    events: [],
    finished: null,
    privateResults: [],
  };

  // ---------------------------------------------------------------- emitter

  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event).delete(fn);
  }

  function emit(event, detail) {
    const set = listeners.get(event);
    if (set) {
      Array.from(set).forEach((fn) => {
        try {
          fn(detail);
        } catch (err) {
          global.console.error(`[store] listener "${event}" failed`, err);
        }
      });
    }
    if (event !== 'change') {
      const changeSet = listeners.get('change');
      if (changeSet) Array.from(changeSet).forEach((fn) => {
        try {
          fn({ reason: event, detail });
        } catch (err) {
          global.console.error('[store] change listener failed', err);
        }
      });
    }
  }

  // ---------------------------------------------------------------- helpers

  const toId = (value) => {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'object') return toId(value.id ?? value.player_id);
    const num = Number(value);
    return Number.isFinite(num) ? num : value;
  };
  const sameId = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b);
  const parseTime = (value) => {
    if (!value) return null;
    const ms = typeof value === 'number' ? value : Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  };
  const now = () => Date.now() + data.serverOffset;

  function lobby() {
    return data.state ? data.state.lobby : null;
  }

  function players() {
    return data.state && Array.isArray(data.state.players) ? data.state.players : [];
  }

  function playerById(id) {
    return players().find((player) => sameId(player.id, id)) || null;
  }

  function me() {
    return data.state ? data.state.me : null;
  }

  function myPlayerId() {
    const block = me();
    return block ? block.player_id : null;
  }

  function myPlayer() {
    return playerById(myPlayerId());
  }

  function settings() {
    const l = lobby();
    return (l && l.settings) || {};
  }

  function status() {
    const l = lobby();
    return l ? l.status : null;
  }

  function phase() {
    const l = lobby();
    return l ? l.phase : null;
  }

  function round() {
    const l = lobby();
    return l ? Number(l.current_round) || 0 : 0;
  }

  function isInGame() {
    return IN_GAME_STATUSES.includes(status());
  }

  function isFinished() {
    return status() === 'finished';
  }

  function isGameHost() {
    const block = me();
    return Boolean(block && block.is_game_host);
  }

  /** Організатор лобі без ведучого (керує стартом), або ведучий. */
  function isOwner() {
    const l = lobby();
    const block = me();
    if (!l || !block) return false;
    return Boolean(block.is_host) || (data.user && sameId(l.host_id, data.user.id));
  }

  function myStatus() {
    const block = me();
    const player = myPlayer();
    return (block && block.status) || (player && player.status) || null;
  }

  function isSpectator() {
    if (isGameHost()) return false;
    const s = myStatus();
    return s === 'eliminated' || s === 'spectator';
  }

  function isActivePlayer() {
    return isInGame() && !isGameHost() && ALIVE_STATUSES.includes(myStatus());
  }

  function participants() {
    const l = lobby();
    return players().filter((player) => !(l && l.has_host && player.is_host));
  }

  function alivePlayers() {
    return participants().filter((player) => ALIVE_STATUSES.includes(player.status));
  }

  function spectatorPlayers() {
    return participants().filter((player) => player.status === 'eliminated' || player.status === 'spectator');
  }

  function revealOrder() {
    const order = settings().attribute_reveal_order;
    const list = Array.isArray(order) && order.length ? order.filter((a) => ATTRIBUTES.includes(a)) : [];
    ATTRIBUTES.forEach((attribute) => {
      if (!list.includes(attribute)) list.push(attribute);
    });
    return list;
  }

  // ---------------------------------------------------------------- timer

  function setTimer(phaseName, endsAtRaw) {
    const endsAt = parseTime(endsAtRaw);
    const previous = data.timer;
    let total = null;
    if (endsAt) {
      const key = PHASE_TIMER_SETTINGS[phaseName];
      const configured = key ? Number(settings()[key]) : NaN;
      const remaining = Math.max(0, (endsAt - now()) / 1000);
      if (previous.phase === phaseName && previous.endsAt && previous.total && sameId(previous.round, round())) {
        // Ведучий подовжив/скоротив таймер — шкала масштабується від попередньої тривалості
        total = Math.max(previous.total + (endsAt - previous.endsAt) / 1000, remaining);
      } else {
        total = Number.isFinite(configured) && configured > 0 ? Math.max(configured, remaining) : remaining;
      }
    }
    data.timer = { phase: phaseName, endsAt, total, round: round() };
  }

  /** Чи стоїть таймер поточної фази на паузі. */
  function isPaused() {
    return Boolean(data.pause && data.pause.paused && data.pause.phase === phase());
  }

  /** Залишок секунд до кінця фази (null — без обмеження часу). На паузі — «заморожений» залишок. */
  function timerRemaining() {
    if (isPaused()) return Math.max(0, (Number(data.pause.remainingMs) || 0) / 1000);
    if (!data.timer.endsAt) return null;
    return Math.max(0, (data.timer.endsAt - now()) / 1000);
  }

  /** Шкала таймера на паузі: endsAt не відомий, тож тримаємо загальну тривалість фази. */
  function pauseTimerScale(phaseName, remainingMs) {
    const remaining = Math.max(0, (Number(remainingMs) || 0) / 1000);
    const previous = data.timer;
    const key = PHASE_TIMER_SETTINGS[phaseName];
    const configured = key ? Number(settings()[key]) : NaN;
    const sameTimer = previous.phase === phaseName && previous.total && sameId(previous.round, round());
    const total = sameTimer
      ? Math.max(previous.total, remaining)
      : (Number.isFinite(configured) && configured > 0 ? Math.max(configured, remaining) : remaining);
    data.timer = { phase: phaseName, endsAt: null, total, round: round() };
  }

  /** Голоси за паузу / продовження: { open, enabled, action: pause|resume, votes, needed, voted }. */
  function pauseVotes() {
    const game = data.state && data.state.game;
    const base = (game && game.pause_votes) || { open: false, enabled: false, action: 'pause', votes: 0, needed: 0, voted: false };
    const live = data.pauseVotes && data.pauseVotes.phase === phase() && data.pauseVotes.action === base.action ? data.pauseVotes : null;
    return { ...base, ...(live ? { votes: live.votes, needed: live.needed } : {}) };
  }

  function timerProgress() {
    const remaining = timerRemaining();
    if (remaining === null || !data.timer.total) return null;
    return Math.max(0, Math.min(1, remaining / data.timer.total));
  }

  // ---------------------------------------------------------------- state

  function resetGameLocals() {
    data.localVotes.clear();
    data.voteKey = null;
    data.myRevealRound = null;
    data.pause = null;
    data.pauseVotes = null;
    data.discussionVotes = null;
    data.events = [];
    data.finished = null;
    data.privateResults = [];
  }

  function resetAll() {
    data.state = null;
    data.timer = { phase: null, endsAt: null, total: null };
    data.chat = { main: [], spectators: [] };
    data.chatIds = new Set();
    data.chatHistoryLoaded = false;
    data.unread = { main: 0, spectators: 0 };
    data.activeChannel = 'main';
    data.disconnects.clear();
    resetGameLocals();
  }

  function syncVoteKey() {
    const l = lobby();
    const key = l ? `${l.id}:${l.current_round}:${l.phase === 'voting' ? 'voting' : 'other'}` : null;
    if (key !== data.voteKey) {
      if (l && l.phase === 'voting') data.localVotes.clear();
      data.voteKey = key;
    }
  }

  /**
   * Застосовує повний стан з сервера (lobby:state, ack lobby:join, REST).
   * Повертає true, якщо стан прийнято.
   */
  function applyState(state, { source = 'state' } = {}) {
    if (!state || !state.lobby) return false;
    const previous = data.state;
    if (previous && previous.lobby && !sameId(previous.lobby.id, state.lobby.id)) resetAll();
    // Повний стан сервера новіший за проміжні game:discussion-votes
    data.discussionVotes = null;

    const serverTime = parseTime(state.server_time);
    if (serverTime) data.serverOffset = serverTime - Date.now();

    const prevPhase = previous ? previous.lobby.phase : null;
    const prevRound = previous ? previous.lobby.current_round : null;
    const prevStatus = previous ? previous.lobby.status : null;
    const prevMyStatus = previous && previous.me ? previous.me.status : null;

    if (prevStatus === 'waiting' && state.lobby.status !== 'waiting') resetGameLocals();
    data.state = state;

    // Стан може не містити історію подій — тоді лишаємо накопичену з game:event
    if (state.game && Array.isArray(state.game.events)) data.events = state.game.events.slice();

    // Тайм-аути відключених гравців
    players().forEach((player) => {
      if (player.status === 'disconnected' || (player.disconnected_at && !player.connected)) {
        if (!data.disconnects.has(String(player.id)) && player.disconnected_at) {
          const timeout = Number(settings().disconnect_timeout_seconds) || 120;
          data.disconnects.set(String(player.id), parseTime(player.disconnected_at) + timeout * 1000);
        }
      } else {
        data.disconnects.delete(String(player.id));
      }
    });

    // На паузі lobby.timer_ends_at — дедлайн автопродовження, а не кінець фази: показуємо збережений залишок
    const game = state.game || null;
    data.pause = game && (game.is_paused || game.isPaused)
      ? {
          paused: true,
          remainingMs: Number(game.paused_remaining_ms ?? game.pausedRemainingMs) || 0,
          autoResumeAt: parseTime(game.pause_auto_resume_at),
          phase: state.lobby.phase,
        }
      : null;
    data.pauseVotes = null;
    if (data.pause) pauseTimerScale(state.lobby.phase, data.pause.remainingMs);
    else if (state.lobby.timer_ends_at !== undefined) setTimer(state.lobby.phase, state.lobby.timer_ends_at);
    syncVoteKey();

    if (Array.isArray(state.chat)) mergeChat(state.chat);
    else if (state.chat && typeof state.chat === 'object') {
      mergeChat(state.chat.main || [], 'main');
      mergeChat(state.chat.spectators || [], 'spectators');
      data.chatHistoryLoaded = true;
    }

    if (state.lobby.status === 'finished' && !data.finished) {
      data.finished = { winners: null, reason: (state.game && state.game.finish_reason) || null };
    }

    emit('change', { reason: source });
    if (previous && prevPhase !== state.lobby.phase) emit('phase', { phase: state.lobby.phase, previous: prevPhase, round: state.lobby.current_round, fromState: true });
    if (previous && prevRound && state.lobby.current_round && prevRound !== state.lobby.current_round) {
      emit('new-round', { round: state.lobby.current_round, total: state.lobby.total_rounds, fromState: true });
    }
    if (previous && prevStatus && prevStatus !== 'finished' && state.lobby.status === 'finished') emit('finished', { fromState: true, ...data.finished });
    if (prevStatus === 'waiting' && IN_GAME_STATUSES.includes(state.lobby.status)) emit('game-started', { fromState: true });
    const newMyStatus = state.me ? state.me.status : null;
    if (prevMyStatus && ALIVE_STATUSES.includes(prevMyStatus) && (newMyStatus === 'eliminated' || newMyStatus === 'spectator')) {
      emit('eliminated', { playerId: state.me.player_id, round: state.lobby.current_round, isMe: true, fromState: true });
    }
    return true;
  }

  function patchLobby(fields) {
    if (!data.state) return;
    data.state = { ...data.state, lobby: { ...data.state.lobby, ...fields } };
  }

  function patchPlayer(id, patch) {
    if (!data.state) return null;
    let updated = null;
    data.state = {
      ...data.state,
      players: players().map((player) => {
        if (!sameId(player.id, id)) return player;
        updated = { ...player, ...(typeof patch === 'function' ? patch(player) : patch) };
        return updated;
      }),
    };
    return updated;
  }

  function isForCurrentLobby(payload) {
    const l = lobby();
    if (!l) return false;
    const id = payload && (payload.lobby_id ?? payload.lobbyId);
    return id === undefined || id === null || sameId(id, l.id);
  }

  // ---------------------------------------------------------------- chat

  function channelOf(message) {
    return message && message.channel === 'spectators' ? 'spectators' : 'main';
  }

  function mergeChat(messages, forcedChannel) {
    if (!Array.isArray(messages)) return;
    messages.forEach((message) => {
      if (!message) return;
      const key = message.id !== undefined ? String(message.id) : `${message.created_at}:${message.content}`;
      if (data.chatIds.has(key)) return;
      data.chatIds.add(key);
      const channel = forcedChannel || channelOf(message);
      data.chat[channel].push(message);
    });
    ['main', 'spectators'].forEach((channel) => {
      data.chat[channel].sort((a, b) => (parseTime(a.created_at) || 0) - (parseTime(b.created_at) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0));
      if (data.chat[channel].length > CHAT_LIMIT) data.chat[channel] = data.chat[channel].slice(-CHAT_LIMIT);
    });
  }

  function addChatMessage(message) {
    if (!isForCurrentLobby(message)) return;
    const before = data.chatIds.size;
    mergeChat([message]);
    if (data.chatIds.size === before) return;
    const channel = channelOf(message);
    const mine = message.player_id && sameId(message.player_id, myPlayerId());
    if (!mine && channel !== data.activeChannel) data.unread[channel] += 1;
    emit('chat', { message, channel, mine: Boolean(mine) });
  }

  function setActiveChannel(channel) {
    data.activeChannel = channel === 'spectators' ? 'spectators' : 'main';
    data.unread[data.activeChannel] = 0;
  }

  function chatChannels() {
    return isSpectator() ? ['main', 'spectators'] : ['main'];
  }

  /** Куди можна писати: спостерігачі — лише в канал спостерігачів. */
  function canWrite(channel) {
    if (!lobby() || !me()) return false;
    if (channel === 'spectators') return isSpectator();
    if (isFinished() || status() === 'waiting') return true;
    return !isSpectator();
  }

  function chatMaxLength() {
    return Number(settings().chat_max_length) || 500;
  }

  // ---------------------------------------------------------------- reveal

  function myCharacter() {
    const block = me();
    return (block && block.character) || {};
  }

  function myRevealed() {
    const player = myPlayer();
    return player && Array.isArray(player.revealed_attributes) ? player.revealed_attributes : [];
  }

  /** Закриті характеристики гравця (у будь-якому порядку; підказка-порядок — із налаштувань). */
  function hiddenAttributes() {
    const block = me();
    if (block && Array.isArray(block.hidden_attributes)) return block.hidden_attributes.filter((a) => ATTRIBUTES.includes(a));
    const revealed = myRevealed();
    return revealOrder().filter((attribute) => !revealed.includes(attribute));
  }

  /** Перша закрита характеристика за рекомендованим порядком (лише підказка, не обмеження). */
  function nextReveal() {
    const block = me();
    if (block && Object.prototype.hasOwnProperty.call(block, 'next_reveal')) return block.next_reveal || null;
    return hiddenAttributes()[0] || null;
  }

  /** Скільки характеристик я відкрив сам у поточному раунді (картки й події не враховуються). */
  function revealsThisRound() {
    const block = me();
    if (block && Number.isFinite(Number(block.reveals_this_round)) && block.reveals_this_round !== null) return Number(block.reveals_this_round);
    return data.myRevealRound !== null && data.myRevealRound === round() ? 1 : 0;
  }

  /** Ліміт добровільних розкриттів за раунд: 1, або 2 після голосування за додаткове відкриття. */
  function revealLimit() {
    const block = me();
    if (block && Number(block.reveal_limit) > 0) return Number(block.reveal_limit);
    const game = data.state && data.state.game;
    if (game && Number(game.reveal_limit) > 0) return Number(game.reveal_limit);
    return 1;
  }

  function revealedThisRound() {
    const block = me();
    if (block && typeof block.revealed_this_round === 'boolean') return block.revealed_this_round;
    return revealsThisRound() > 0;
  }

  /**
   * Чи можна зараз відкрити характеристику: будь-яку закриту, доки не вичерпано ліміт раунду.
   * @returns {{ allowed: boolean, reason: string|null, params?: object }}
   */
  function revealState(attribute) {
    if (myRevealed().includes(attribute)) return { allowed: false, reason: 'game.revealed' };
    if (!isActivePlayer()) return { allowed: false, reason: isSpectator() ? 'game.spectator.hint' : null };
    if (!['discussion', 'reveal'].includes(phase())) return { allowed: false, reason: 'errors.wrong_phase' };
    if (revealsThisRound() >= revealLimit()) {
      return { allowed: false, reason: 'game.reveal_limit_reached', params: { limit: revealLimit() } };
    }
    return { allowed: true, reason: null };
  }

  // ---------------------------------------------------------------- discussion votes

  /**
   * Голоси під час обговорення: дострокове завершення (skip) і додаткове відкриття (extra_reveal).
   * Дані приходять у lobby:state (game.discussion_votes) і game:discussion-votes.
   */
  function discussionVotes() {
    const game = data.state && data.state.game;
    const fromState = (game && game.discussion_votes) || null;
    const base = fromState || { open: false, eligible: 0, needed: 0, skip: { votes: 0, needed: 0, voted: false }, extra_reveal: { votes: 0, needed: 0, voted: false, used: false } };
    const live = data.discussionVotes && data.discussionVotes.round === round() ? data.discussionVotes : null;
    const merged = {
      open: phase() === 'discussion' && Boolean(base.open || (live && live.open)),
      eligible: Number((live && live.eligible) ?? base.eligible) || 0,
      needed: Number((live && live.needed) ?? base.needed) || 0,
      skip: { ...base.skip, ...(live ? { votes: live.skip.votes, needed: live.skip.needed } : {}) },
      extra_reveal: { ...base.extra_reveal, ...(live ? { votes: live.extra_reveal.votes, needed: live.extra_reveal.needed, used: live.extra_reveal.used || base.extra_reveal.used } : {}) },
    };
    if (game && game.extra_reveal_used_this_round) merged.extra_reveal.used = true;
    return merged;
  }

  /** Чи можу я голосувати в обговоренні (живий учасник, не ведучий, фаза discussion). */
  function canVoteDiscussion() {
    return isActivePlayer() && phase() === 'discussion';
  }

  // ---------------------------------------------------------------- voting

  /** Зведена інформація про поточне голосування (з state.vote або з подій game:vote-cast). */
  function voteInfo() {
    const fromState = data.state && data.state.vote ? data.state.vote : null;
    const alive = alivePlayers();
    const voters = alive.filter((player) => player.status === 'active' || player.status === 'disconnected');
    const myId = myPlayerId();

    const voted = new Set();
    if (fromState && Array.isArray(fromState.voted)) fromState.voted.forEach((id) => voted.add(String(id)));
    data.localVotes.forEach((target, voter) => voted.add(String(voter)));

    let myTarget = fromState && fromState.my_target_id !== undefined ? fromState.my_target_id : null;
    if (data.localVotes.has(String(myId))) myTarget = data.localVotes.get(String(myId));

    const tallies = new Map();
    if (fromState && Array.isArray(fromState.results)) {
      fromState.results.forEach((row) => tallies.set(String(row.player_id ?? row.target_id), Number(row.votes) || 0));
    } else if (!settings().anonymous_voting) {
      data.localVotes.forEach((target) => {
        if (target === null || target === undefined) return;
        tallies.set(String(target), (tallies.get(String(target)) || 0) + 1);
      });
    }

    const candidates = fromState && Array.isArray(fromState.candidates) && fromState.candidates.length
      ? fromState.candidates.map(String)
      : null;
    const gameImmune = data.state && data.state.game && Array.isArray(data.state.game.immune) ? data.state.game.immune : [];
    const immune = new Set([...((fromState && fromState.immune) || []), ...gameImmune].map(String));
    const verdict = fromState && fromState.verdict ? fromState.verdict : null;
    // Додаткові голоси від подій: player_id → вага голосу (2 = подвійний голос)
    const bonusList = data.state && data.state.game && Array.isArray(data.state.game.vote_bonuses) ? data.state.game.vote_bonuses : [];
    const bonuses = new Map(bonusList.map((bonus) => [String(bonus.player_id), Number(bonus.weight) || 1 + (Number(bonus.extra) || 0)]));
    const total = fromState && Number.isFinite(Number(fromState.total)) ? Number(fromState.total) : voters.length;

    return {
      voted,
      votedCount: fromState && Number.isFinite(Number(fromState.voted_count)) ? Number(fromState.voted_count) : voted.size,
      total,
      myTarget,
      tallies,
      hasResults: Boolean(fromState && Array.isArray(fromState.results)),
      candidates,
      immune,
      bonuses,
      verdict,
      anonymous: Boolean(settings().anonymous_voting),
    };
  }

  function canVote() {
    return isActivePlayer() && phase() === 'voting';
  }

  /** Гравці, за яких можна голосувати зараз. */
  function voteTargets() {
    const info = voteInfo();
    const allowSelf = Boolean(settings().allow_self_vote);
    return alivePlayers().filter((player) => {
      if (!allowSelf && sameId(player.id, myPlayerId())) return false;
      if (info.candidates && !info.candidates.includes(String(player.id))) return false;
      return true;
    });
  }

  // ---------------------------------------------------------------- action cards

  function actionCards() {
    const block = me();
    return block && Array.isArray(block.action_cards) ? block.action_cards : [];
  }

  function cardData(entry) {
    return (entry && (entry.card || entry.card_snapshot)) || {};
  }

  /**
   * Що треба обрати для картки. Основне джерело — effect_data картки
   * (target, requires_second_target, attribute_choice, count, revealed_only, excluded_attributes),
   * запасне — типова таблиця за effect_type.
   * attributeSource: own | own_hidden | own_revealed | target_hidden | target_revealed.
   */
  function cardRequirements(entry) {
    const card = cardData(entry);
    const effect = card.effect_data || {};
    const req = { ...(CARD_REQUIREMENTS[card.effect_type] || {}) };
    if (effect.target === 'other_player' || effect.requires_target === true) req.target = true;
    if (effect.target === 'self' || effect.target === 'none' || effect.requires_target === false) req.target = false;
    if (effect.requires_second_target === true) req.secondTarget = true;
    if (effect.attribute_choice === true) {
      req.attributes = Number.isInteger(effect.count) && effect.count > 0 ? effect.count : 1;
      if (req.target) req.attributeSource = effect.revealed_only ? 'target_revealed' : 'target_hidden';
      else req.attributeSource = effect.revealed_only ? 'own_revealed' : req.attributeSource || 'own';
    } else if (effect.attribute_choice === false) {
      req.attributes = 0;
    }
    req.excluded = Array.isArray(effect.excluded_attributes) ? effect.excluded_attributes.slice() : [];
    return req;
  }

  /** Характеристики, які можна обрати для картки (з урахуванням цілі). */
  function cardAttributeOptions(req, target) {
    if (!req.attributes) return [];
    const excluded = new Set(req.excluded || []);
    const ownRevealed = myRevealed();
    const targetRevealed = target && Array.isArray(target.revealed_attributes) ? target.revealed_attributes : [];
    return ATTRIBUTES.filter((attribute) => {
      if (excluded.has(attribute)) return false;
      switch (req.attributeSource) {
        case 'own_hidden': return !ownRevealed.includes(attribute);
        case 'own_revealed': return ownRevealed.includes(attribute);
        case 'target_hidden': return Boolean(target) && !targetRevealed.includes(attribute);
        case 'target_revealed': return Boolean(target) && targetRevealed.includes(attribute);
        default: return true;
      }
    });
  }

  /** Доступність картки зараз: { available, reason, params }. */
  function cardState(entry) {
    const card = cardData(entry);
    if (entry.is_used) return { available: false, reason: 'action_cards.used' };
    const blockedIds = data.state && data.state.game && Array.isArray(data.state.game.blocked) ? data.state.game.blocked : [];
    if (entry.blocked || blockedIds.some((id) => sameId(id, myPlayerId()))) return { available: false, reason: 'action_cards.blocked' };
    if (!isActivePlayer()) return { available: false, reason: isSpectator() ? 'errors.spectator_forbidden' : 'errors.game_not_started' };
    const timing = card.timing || 'anytime';
    const phases = TIMING_PHASES[timing] || TIMING_PHASES.anytime;
    if (!phases.includes(phase())) {
      return { available: false, reason: 'action_cards.unavailable_phase', params: { timing: { key: `action_cards.timings.${timing}` } } };
    }
    return { available: true, reason: 'action_cards.available' };
  }

  function unusedCardsCount() {
    return actionCards().filter((entry) => !entry.is_used).length;
  }

  // ---------------------------------------------------------------- server events

  const handlers = {
    'lobby:state': (state) => applyState(state, { source: 'lobby:state' }),

    'lobby:player-joined': (payload) => {
      if (!isForCurrentLobby(payload) || !payload.player) return;
      if (!playerById(payload.player.id)) {
        data.state = { ...data.state, players: [...players(), payload.player] };
        emit('change', { reason: 'player-joined' });
      }
    },

    'lobby:player-ready': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      if (patchPlayer(payload.player_id, { is_ready: Boolean(payload.is_ready) })) emit('change', { reason: 'player-ready' });
    },

    // Організатор змінив правила партії (повний стан прийде в lobby:state)
    'lobby:settings-updated': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      emit('settings-updated', { changed: payload.changed || [], byMe: sameId(payload.by, myPlayerId()) });
    },

    // Адміністратор видалив лобі (DELETE /api/admin/lobbies/:id): повертаємося на головний екран
    'lobby:deleted': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      emit('left', { ...payload, deleted: true });
    },

    'lobby:player-left': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      if (sameId(payload.player_id, myPlayerId())) {
        emit('left', payload);
        return;
      }
      data.disconnects.delete(String(payload.player_id));
      emit('change', { reason: 'player-left' });
    },

    'lobby:player-disconnected': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      const deadline = parseTime(payload.timeout_ends_at);
      if (deadline) data.disconnects.set(String(payload.player_id), deadline);
      patchPlayer(payload.player_id, (player) => ({
        connected: false,
        status: isInGame() && player.status === 'active' ? 'disconnected' : player.status,
      }));
      emit('player-disconnected', payload);
    },

    'lobby:player-reconnected': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      data.disconnects.delete(String(payload.player_id));
      patchPlayer(payload.player_id, (player) => ({
        connected: true,
        status: player.status === 'disconnected' ? 'active' : player.status,
      }));
      emit('player-reconnected', payload);
    },

    'game:started': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      resetGameLocals();
      patchLobby({
        status: 'playing',
        phase: payload.phase || 'discussion',
        current_round: payload.current_round || 1,
        total_rounds: payload.total_rounds,
        timer_ends_at: payload.timer_ends_at || null,
      });
      if (data.state) {
        data.state = {
          ...data.state,
          game: { ...(data.state.game || {}), disaster: payload.disaster || null, bunker_capacity: payload.bunker_capacity },
        };
      }
      setTimer(payload.phase || 'discussion', payload.timer_ends_at);
      emit('game-started', payload);
    },

    'game:phase-changed': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      data.pause = null;
      data.pauseVotes = null;
      const previous = phase();
      const fields = { phase: payload.phase };
      if (payload.round !== undefined) fields.current_round = payload.round;
      if (payload.status) fields.status = payload.status;
      else if (payload.phase === 'voting') fields.status = 'voting';
      else if (payload.phase === 'finished') fields.status = 'finished';
      else if (status() === 'voting') fields.status = 'playing';
      if (payload.timer_ends_at !== undefined) fields.timer_ends_at = payload.timer_ends_at;
      patchLobby(fields);
      if (payload.timer_ends_at !== undefined) setTimer(payload.phase, payload.timer_ends_at);
      syncVoteKey();
      if (previous !== payload.phase) emit('phase', { phase: payload.phase, previous, round: round() });
      else emit('change', { reason: 'phase' });
    },

    'game:timer-start': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      const endsAt = payload.ends_at ?? payload.timer_ends_at ?? null;
      patchLobby({ timer_ends_at: endsAt });
      setTimer(payload.phase || phase(), endsAt);
      emit('timer', { ...payload, endsAt: data.timer.endsAt });
    },

    'game:timer-end': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      data.timer = { ...data.timer, endsAt: Math.min(data.timer.endsAt || now(), now()) };
      emit('timer', { ...payload, ended: true });
    },

    'game:attribute-revealed': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      const attribute = payload.attribute;
      const updated = patchPlayer(payload.player_id, (player) => {
        const list = Array.isArray(player.revealed_attributes) ? player.revealed_attributes.slice() : [];
        if (attribute && !list.includes(attribute)) list.push(attribute);
        const revealed = { ...(player.revealed || {}) };
        if (attribute && payload.value) revealed[attribute] = payload.value;
        return { revealed_attributes: list, revealed };
      });
      const isMe = sameId(payload.player_id, myPlayerId());
      if (isMe && (payload.mode === undefined || payload.mode === 'player')) data.myRevealRound = payload.round !== undefined ? Number(payload.round) : round();
      emit('revealed', { ...payload, player: updated, isMe });
    },

    'game:timer-paused': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      const wasPaused = isPaused();
      data.pause = {
        paused: true,
        remainingMs: Number(payload.remaining_ms) || 0,
        autoResumeAt: parseTime(payload.auto_resume_at),
        phase: payload.phase || phase(),
      };
      data.pauseVotes = null;
      pauseTimerScale(data.pause.phase, data.pause.remainingMs);
      if (!wasPaused) emit('pause', { paused: true });
      emit('change', { reason: 'pause' });
    },

    'game:timer-resumed': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      const wasPaused = isPaused();
      data.pause = null;
      data.pauseVotes = null;
      setTimer(payload.phase || phase(), payload.ends_at);
      if (wasPaused) emit('pause', { paused: false });
      emit('change', { reason: 'pause' });
    },

    'game:pause-votes': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      data.pauseVotes = {
        phase: payload.phase,
        action: payload.action,
        votes: Number(payload.votes) || 0,
        needed: Number(payload.needed) || 0,
      };
      emit('change', { reason: 'pause-votes' });
    },

    'game:discussion-votes': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      const previous = data.discussionVotes;
      data.discussionVotes = {
        round: Number(payload.round ?? round()),
        open: Boolean(payload.open),
        eligible: Number(payload.eligible) || 0,
        needed: Number(payload.needed) || 0,
        skip: { votes: Number(payload.skip && payload.skip.votes) || 0, needed: Number(payload.skip && payload.skip.needed) || 0 },
        extra_reveal: {
          votes: Number(payload.extra_reveal && payload.extra_reveal.votes) || 0,
          needed: Number(payload.extra_reveal && payload.extra_reveal.needed) || 0,
          used: Boolean(payload.extra_reveal && payload.extra_reveal.used),
        },
      };
      emit('discussion-votes', { current: data.discussionVotes, previous });
      emit('change', { reason: 'discussion-votes' });
    },

    'game:extra-reveal-activated': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      emit('extra-reveal', { round: payload.round ?? round(), limit: Number(payload.limit) || 2 });
    },

    'game:vote-cast': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      syncVoteKey();
      const voter = payload.voter_id ?? payload.player_id;
      if (voter !== undefined && voter !== null) {
        const target = payload.target_id === undefined ? null : payload.target_id;
        data.localVotes.set(String(voter), target === null ? null : String(target));
      }
      emit('vote-cast', { ...payload, isMe: sameId(voter, myPlayerId()) });
    },

    'game:player-eliminated': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      const id = toId(payload.player_id ?? payload.player);
      const extra = { status: 'eliminated', eliminated_in_round: payload.round ?? round(), connected: false };
      if (payload.character) extra.revealed = payload.character;
      if (payload.revealed) extra.revealed = payload.revealed;
      const updated = patchPlayer(id, (player) => ({ ...extra, connected: player.connected }));
      data.disconnects.delete(String(id));
      const isMe = sameId(id, myPlayerId());
      if (isMe && data.state && data.state.me) data.state = { ...data.state, me: { ...data.state.me, status: 'eliminated' } };
      emit('eliminated', { ...payload, playerId: id, player: updated, isMe });
    },

    'game:action-card-used': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      const isMe = sameId(payload.player_id, myPlayerId());
      emit('card-used', { ...payload, isMe, player: playerById(payload.player_id), target: playerById(payload.target_id) });
    },

    'game:event': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      const entry = { ...payload, round: payload.round ?? round(), received_at: new Date(now()).toISOString() };
      data.events.push(entry);
      emit('event', entry);
    },

    'game:new-round': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      const fields = { current_round: payload.round };
      if (payload.total_rounds !== undefined) fields.total_rounds = payload.total_rounds;
      if (payload.phase) fields.phase = payload.phase;
      if (payload.timer_ends_at !== undefined) fields.timer_ends_at = payload.timer_ends_at;
      fields.status = 'playing';
      patchLobby(fields);
      if (payload.timer_ends_at !== undefined) setTimer(payload.phase || phase(), payload.timer_ends_at);
      data.localVotes.clear();
      syncVoteKey();
      emit('new-round', { round: payload.round, total: payload.total_rounds ?? (lobby() && lobby().total_rounds) });
    },

    'game:finished': (payload) => {
      if (!isForCurrentLobby(payload)) return;
      const winners = Array.isArray(payload.winners) ? payload.winners.map(toId) : null;
      data.finished = { winners, reason: payload.reason || null };
      patchLobby({ status: 'finished', phase: 'finished', timer_ends_at: null, finished_at: payload.finished_at || new Date(now()).toISOString() });
      data.timer = { phase: 'finished', endsAt: null, total: null };
      emit('finished', { ...data.finished });
    },

    'game:event-personal': (payload) => {
      if (!isForCurrentLobby(payload) || !payload.text) return;
      emit('event-personal', payload);
    },

    'game:action-card-result': (payload) => {
      if (!payload || !payload.result) return;
      addPrivateResult({ ...payload.result, player_card_id: payload.player_card_id });
      emit('card-result', payload);
    },

    'chat:message': (message) => addChatMessage(message),
  };

  function bindSocket(socketClient) {
    Object.entries(handlers).forEach(([event, handler]) => socketClient.on(event, handler));
    socketClient.on('resync', ({ state }) => {
      if (state) applyState(state, { source: 'resync' });
    });
  }

  // ---------------------------------------------------------------- winners

  /** Переможці: з game:finished або (після перезавантаження) — усі, хто не вибув. */
  function winners() {
    if (data.finished && Array.isArray(data.finished.winners)) {
      return data.finished.winners.map((id) => playerById(id)).filter(Boolean);
    }
    const fromState = data.state && data.state.game && Array.isArray(data.state.game.winners) ? data.state.game.winners : null;
    if (fromState) return fromState.map((id) => playerById(toId(id))).filter(Boolean);
    return participants().filter((player) => ALIVE_STATUSES.includes(player.status));
  }

  function losers() {
    const ids = new Set(winners().map((player) => String(player.id)));
    return participants()
      .filter((player) => !ids.has(String(player.id)))
      .sort((a, b) => (Number(b.eliminated_in_round) || 0) - (Number(a.eliminated_in_round) || 0));
  }

  function addPrivateResult(result) {
    if (result) data.privateResults.push({ ...result, round: round() });
  }

  global.gameStore = {
    ATTRIBUTES,
    on,
    emit,
    bindSocket,
    applyState,
    resetAll,
    setUser(user) {
      data.user = user || null;
      emit('change', { reason: 'user' });
    },
    get user() {
      return data.user;
    },
    get state() {
      return data.state;
    },
    get chat() {
      return data.chat;
    },
    get unread() {
      return data.unread;
    },
    get activeChannel() {
      return data.activeChannel;
    },
    get events() {
      return data.events;
    },
    get finishedInfo() {
      return data.finished;
    },
    get privateResults() {
      return data.privateResults;
    },
    get chatHistoryLoaded() {
      return data.chatHistoryLoaded;
    },
    set chatHistoryLoaded(value) {
      data.chatHistoryLoaded = Boolean(value);
    },
    sameId,
    now,
    lobby,
    players,
    playerById,
    participants,
    alivePlayers,
    spectatorPlayers,
    me,
    myPlayerId,
    myPlayer,
    myStatus,
    settings,
    status,
    phase,
    round,
    isInGame,
    isFinished,
    isGameHost,
    isOwner,
    isSpectator,
    isActivePlayer,
    revealOrder,
    timerRemaining,
    timerProgress,
    isPaused,
    pauseVotes,
    get pause() {
      return data.pause;
    },
    get timer() {
      return data.timer;
    },
    disconnectDeadline: (playerId) => data.disconnects.get(String(playerId)) || null,
    mergeChat(messages) {
      mergeChat(messages);
      emit('change', { reason: 'chat-history' });
    },
    setActiveChannel,
    chatChannels,
    canWrite,
    chatMaxLength,
    myCharacter,
    myRevealed,
    nextReveal,
    hiddenAttributes,
    revealsThisRound,
    revealLimit,
    revealedThisRound,
    revealState,
    discussionVotes,
    canVoteDiscussion,
    voteInfo,
    myVoteWeight: () => {
      const mine = me();
      return mine && Number.isFinite(Number(mine.vote_weight)) ? Number(mine.vote_weight) : 1;
    },
    voteBonusOf: (playerId) => {
      const list = data.state && data.state.game && Array.isArray(data.state.game.vote_bonuses) ? data.state.game.vote_bonuses : [];
      const bonus = list.find((entry) => String(entry.player_id) === String(playerId));
      return bonus ? Number(bonus.weight) || 1 + (Number(bonus.extra) || 0) : null;
    },
    myVoteBonus: () => {
      const mine = me();
      return mine && mine.vote_bonus ? mine.vote_bonus : null;
    },
    canVote,
    voteTargets,
    actionCards,
    cardData,
    cardRequirements,
    cardAttributeOptions,
    cardState,
    unusedCardsCount,
    winners,
    losers,
    addPrivateResult,
    markRevealed(roundNumber) {
      data.myRevealRound = roundNumber;
    },
    setLocalVote(targetId) {
      const myId = myPlayerId();
      if (myId !== null) data.localVotes.set(String(myId), targetId === null ? null : String(targetId));
      emit('change', { reason: 'my-vote' });
    },
  };
})(window);

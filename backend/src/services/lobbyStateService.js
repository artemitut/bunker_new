'use strict';

const models = require('../models');
const { CHARACTER_ATTRIBUTES } = require('../utils/constants');
const characterService = require('./characterService');
const settingsService = require('./settingsService');
const { participantsOf } = require('./gameService');
const chatService = require('./chatService');
const modifiers = require('./game/modifiers');
const revealService = require('./game/reveal');
const actionCardRegistry = require('./game/actionCards');
const discussionVotes = require('./game/discussionVotes');
const lobbySettings = require('./lobbySettings');
const pauseService = require('./game/pause');

const { Lobby, Player, User, PlayerCharacter, PlayerActionCard, Vote } = models;

/** Налаштування, які бачать клієнти (для таймерів і підказок інтерфейсу). */
const PUBLIC_SETTING_KEYS = [
  'discussion_timer_seconds',
  'vote_timer_seconds',
  'reveal_timer_seconds',
  'result_timer_seconds',
  'event_timer_seconds',
  'action_cards_per_player',
  'min_players',
  'max_players',
  'attribute_reveal_order',
  'auto_start_when_ready',
  'events_enabled',
  'anonymous_voting',
  'allow_self_vote',
  'tie_rule',
  'chat_max_length',
  'disconnect_timeout_seconds',
];

const IN_GAME_STATUSES = ['playing', 'voting'];

/**
 * Умови старту (розділ 5.1, крок 3).
 * reasons — ключі i18n з параметрами, щоб клієнт показав, чого бракує.
 */
function checkStartConditions(lobby, players, settings) {
  const participants = participantsOf(lobby, players);
  const readyCount = participants.filter((player) => player.is_ready).length;
  const minPlayers = Number(settings.min_players) || 4;
  const reasons = [];

  if (lobby.status !== 'waiting') reasons.push({ code: 'errors.game_already_started', params: {} });
  if (participants.length < minPlayers) {
    reasons.push({ code: 'errors.not_enough_players', params: { min: minPlayers, count: participants.length } });
  }
  if (participants.length > lobby.max_players) {
    reasons.push({ code: 'errors.too_many_players', params: { max: lobby.max_players } });
  }
  if (readyCount < participants.length) {
    reasons.push({ code: 'errors.not_all_ready', params: { ready: readyCount, count: participants.length } });
  }
  if (lobby.has_host && !players.some((player) => player.is_host)) {
    reasons.push({ code: 'errors.no_host', params: {} });
  }

  return {
    can_start: reasons.length === 0,
    reasons,
    player_count: participants.length,
    ready_count: readyCount,
    min_players: minPlayers,
    max_players: lobby.max_players,
    auto_start: !lobby.has_host && Boolean(settings.auto_start_when_ready),
  };
}

function publicSettings(settings) {
  const result = {};
  for (const key of PUBLIC_SETTING_KEYS) if (key in settings) result[key] = settings[key];
  return result;
}

/** Відкриті характеристики гравця: розкриті, а у вибулого — усі (розділ 5.2). */
function visibleAttributes(player, { gameOver = false } = {}) {
  // Вибулі — відкриті повністю; після фіналу гри відкриваються всі персонажі
  if (player.status === 'eliminated' || gameOver) return [...CHARACTER_ATTRIBUTES];
  return Array.isArray(player.revealed_attributes) ? player.revealed_attributes : [];
}

function serializePlayer(player, character, { gameOver = false } = {}) {
  const user = player.user || {};
  return {
    id: player.id,
    user_id: player.user_id,
    nickname: player.nickname,
    avatar_color: user.avatar_color || '#4f8cff',
    is_guest: Boolean(user.is_guest),
    status: player.status,
    is_host: player.is_host,
    is_ready: player.is_ready,
    seat_number: player.seat_number,
    connected: Boolean(player.socket_id) && !player.disconnected_at,
    disconnected_at: player.disconnected_at,
    eliminated_in_round: player.eliminated_in_round,
    revealed_attributes: visibleAttributes(player, { gameOver }),
    // Лише відкриті характеристики: приховані ніколи не потрапляють до інших клієнтів (розділ 6)
    revealed: characterService.characterSnapshot(character, visibleAttributes(player, { gameOver })),
  };
}

/** Коротка публічна інформація про лобі (для пошуку за кодом). */
function lobbySummary(lobby, players) {
  const participants = participantsOf(lobby, players);
  const host = players.find((player) => player.is_host);
  return {
    id: lobby.id,
    code: lobby.code,
    name: lobby.name,
    status: lobby.status,
    has_host: lobby.has_host,
    max_players: lobby.max_players,
    player_count: participants.length,
    host_nickname: host ? host.nickname : null,
    joinable: lobby.status === 'waiting' && participants.length < lobby.max_players,
  };
}

async function loadLobbyBundle(lobbyId, { transaction } = {}) {
  const lobby = await Lobby.findByPk(lobbyId, { transaction });
  if (!lobby) return null;
  const players = await Player.findAll({
    where: { lobby_id: lobbyId },
    include: [{ model: User, as: 'user', attributes: ['id', 'username', 'avatar_color', 'is_guest'] }],
    order: [['seat_number', 'ASC NULLS LAST'], ['id', 'ASC']],
    transaction,
  });
  const playerIds = players.map((player) => player.id);
  const characters = playerIds.length
    ? await PlayerCharacter.findAll({ where: { player_id: playerIds }, transaction })
    : [];
  const votes = IN_GAME_STATUSES.includes(lobby.status) || lobby.status === 'finished'
    ? await Vote.findAll({ where: { lobby_id: lobbyId, round_number: lobby.current_round }, order: [['id', 'ASC']], transaction })
    : [];
  return {
    lobby,
    players,
    votes,
    charactersByPlayer: new Map(characters.map((character) => [character.player_id, character])),
  };
}

/** Легкий контекст лише для читання game_state (модифікатори, порядок розкриття). */
function readContext(lobby, players = []) {
  const isGameHost = (player) => Boolean(lobby.has_host && player.is_host);
  return {
    lobby,
    lobbyId: lobby.id,
    gs: JSON.parse(JSON.stringify(lobby.game_state || {})),
    get round() {
      return lobby.current_round;
    },
    isGameHost,
    // Ті самі визначення, що й у GameContext: живі = active + disconnected, без ведучого
    alive: () => players.filter((p) => ['active', 'disconnected'].includes(p.status) && !isGameHost(p)),
    active: () => players.filter((p) => p.status === 'active' && !isGameHost(p)),
  };
}

/**
 * Стан голосування для клієнта. В анонімному режимі не видно, хто за кого голосував;
 * підсумки видно лише після закриття голосування.
 */
function buildVoteState(bundle, me, rctx) {
  const { lobby, votes } = bundle;
  const gs = rctx.gs;
  const anonymous = Boolean((gs.settings || {}).anonymous_voting);
  const verdict = gs.verdict && ['result', 'finished'].includes(lobby.phase) ? gs.verdict : null;
  const myVote = me ? votes.find((vote) => vote.voter_id === me.id) : null;
  return {
    anonymous,
    round: lobby.current_round,
    voted: votes.map((vote) => vote.voter_id),
    my_target_id: myVote ? myVote.target_id : null,
    votes: anonymous ? null : votes.map((vote) => ({ voter_id: vote.voter_id, target_id: vote.target_id })),
    candidates: gs.revote && Array.isArray(gs.revote.candidates) ? gs.revote.candidates : null,
    is_revote: Boolean(gs.revote),
    immune: modifiers.immunePlayerIds(rctx),
    results: verdict
      ? Object.entries(verdict.totals || {})
        .map(([playerId, count]) => ({ player_id: Number(playerId), votes: count }))
        .sort((a, b) => b.votes - a.votes)
      : null,
    verdict: verdict
      ? {
          eliminate: verdict.eliminate || [],
          tie: Boolean(verdict.tie),
          cancelled: Boolean(verdict.cancelled),
          saved_by_immunity: verdict.saved_by_immunity || [],
        }
      : null,
  };
}

/**
 * Повний стан лобі для конкретного користувача.
 * Власний персонаж і картки дій — лише у блоці `me`.
 */
async function buildState(bundle, viewerUserId, { transaction, includeChat = false } = {}) {
  const { lobby, players, charactersByPlayer } = bundle;
  const inGame = IN_GAME_STATUSES.includes(lobby.status) || lobby.status === 'finished';
  const rctx = readContext(lobby, players);
  const settings = await settingsService.getLobbySettings(lobby);
  const me = players.find((player) => player.user_id === viewerUserId) || null;
  const gameState = lobby.game_state || {};

  let meBlock = null;
  if (me) {
    const actionCards = IN_GAME_STATUSES.includes(lobby.status) || lobby.status === 'finished'
      ? await PlayerActionCard.findAll({ where: { player_id: me.id }, order: [['id', 'ASC']], transaction })
      : [];
    const blocked = inGame && modifiers.isBlocked(rctx, me.id);
    const isPlaying = inGame && ['active', 'disconnected'].includes(me.status) && !(lobby.has_host && me.is_host);
    meBlock = {
      player_id: me.id,
      status: me.status,
      is_host: me.is_host,
      is_ready: me.is_ready,
      is_game_host: lobby.has_host && me.is_host,
      character: characterService.characterSnapshot(charactersByPlayer.get(me.id)),
      // Вільний порядок: можна відкрити будь-яку з hidden_attributes, поки reveals_this_round < reveal_limit
      revealed_this_round: isPlaying ? revealService.revealedThisRound(rctx, me) : false,
      reveals_this_round: isPlaying ? revealService.revealsThisRound(rctx, me) : 0,
      reveal_limit: isPlaying ? revealService.revealLimit(rctx) : 0,
      can_reveal: Boolean(isPlaying && me.status === 'active' && ['discussion', 'reveal'].includes(lobby.phase)
        && revealService.canReveal(rctx, me)),
      hidden_attributes: isPlaying ? revealService.hiddenAttributes(rctx, me) : [],
      // Обов'язкова норма розкриттів раунду (1, або 2 після додаткового відкриття) і скільки ще бракує
      required_reveals_this_round: isPlaying ? revealService.requiredReveals(rctx, me) : 0,
      missing_reveals: isPlaying ? revealService.missingReveals(rctx, me) : 0,
      next_reveal: isPlaying ? revealService.nextReveal(rctx, me) : null,
      // Вага мого голосу в найближчому голосуванні (картки ×2, бонус події +1) і бонус від події, якщо є
      vote_weight: isPlaying && IN_GAME_STATUSES.includes(lobby.status) ? modifiers.voteWeight(rctx, me.id) : 0,
      vote_bonus: isPlaying && IN_GAME_STATUSES.includes(lobby.status)
        ? modifiers.voteBonuses(rctx).find((bonus) => bonus.player_id === me.id) || null
        : null,
      blocked,
      action_cards: actionCards.map((card) => ({
        id: card.id,
        is_used: card.is_used,
        used_in_round: card.used_in_round,
        blocked,
        usable_now: Boolean(
          isPlaying && !card.is_used && !blocked && me.status === 'active'
          && actionCardRegistry.isUsableInPhase((card.card_snapshot || {}).timing, lobby.phase)
        ),
        card: card.card_snapshot,
        result: card.use_result ? card.use_result.private || card.use_result.public || null : null,
      })),
    };
  }

  return {
    lobby: {
      id: lobby.id,
      code: lobby.code,
      name: lobby.name,
      status: lobby.status,
      phase: lobby.phase,
      has_host: lobby.has_host,
      host_id: lobby.host_id,
      max_players: lobby.max_players,
      current_round: lobby.current_round,
      total_rounds: lobby.total_rounds,
      timer_ends_at: lobby.timer_ends_at,
      started_at: lobby.started_at,
      finished_at: lobby.finished_at,
      settings: publicSettings(settings),
    },
    game: lobby.status === 'waiting'
      ? null
      : {
          // required_skills — об'єкти { code, name_uk, name_en, name_de } для відображення трьома мовами
          disaster: gameState.disaster
            ? { ...gameState.disaster, required_skills: gameState.disaster.required_skills_info || gameState.disaster.required_skills || [] }
            : null,
          bunker_capacity: gameState.bunker_capacity || null,
          initial_player_count: gameState.initial_player_count || null,
          round: lobby.current_round,
          total_rounds: lobby.total_rounds,
          phase: lobby.phase,
          timer_ends_at: lobby.timer_ends_at,
          timer_expired: Boolean(gameState.timer_expired),
          alive_count: players.filter((p) => ['active', 'disconnected'].includes(p.status) && !(lobby.has_host && p.is_host)).length,
          immune: modifiers.immunePlayerIds(rctx),
          // Додаткові голоси від подій («Голос молоді», «Рада старійшин»…) — публічні, про них пише системний чат
          vote_bonuses: IN_GAME_STATUSES.includes(lobby.status) ? modifiers.voteBonuses(rctx) : [],
          blocked: Object.keys(gameState.blocked || {}).map(Number).filter((id) => modifiers.isBlocked(rctx, id)),
          voluntary_exit_open: Boolean(gameState.voluntary_exit && gameState.voluntary_exit.open),
          skip_vote_round: gameState.skip_vote_round || null,
          // Голосування в обговоренні: пропуск до голосування і додаткове розкриття (лічильники X/Y)
          discussion_votes: discussionVotes.summary(
            gameState,
            lobby.current_round,
            players.filter((p) => p.status === 'active' && !(lobby.has_host && p.is_host)).map((p) => p.id),
            lobby.phase,
            me ? me.id : null
          ),
          extra_reveal_used_this_round: discussionVotes.extraRevealUsed(gameState, lobby.current_round),
          reveal_limit: revealService.revealLimit(rctx),
          // Хто ще не виконав норму розкриттів: доки вона не виконана, достроковий перехід до голосування заблоковано
          reveals_pending_count: IN_GAME_STATUSES.includes(lobby.status) ? revealService.pendingRevealers(rctx).length : 0,
          // Пауза таймера (discussion / voting); isPaused / pausedRemainingMs — camelCase-псевдоніми тих самих полів
          ...pauseService.publicState(gameState, lobby),
          isPaused: pauseService.publicState(gameState, lobby).is_paused,
          pausedRemainingMs: pauseService.publicState(gameState, lobby).paused_remaining_ms,
          pause_votes: IN_GAME_STATUSES.includes(lobby.status)
            ? { ...pauseService.summary(rctx, me ? me.id : null), enabled: !lobby.has_host }
            : null,
          // Журнал подій: лише ті, що вже спрацювали (подія бункера прихована до спрацювання)
          events: (gameState.event_log || []).map(({ outcome, ...entry }) => entry),
          winners: gameState.winners || null,
          finish_reason: gameState.finish_reason || null,
        },
    vote: inGame ? buildVoteState(bundle, me, rctx) : null,
    players: players.map((player) => serializePlayer(player, charactersByPlayer.get(player.id), {
      gameOver: lobby.status === 'finished' && Boolean(lobby.game_state),
    })),
    start: lobby.status === 'waiting' ? checkStartConditions(lobby, players, settings) : null,
    // Правила партії: організатор (власник лобі) редагує 8 параметрів до старту, інші бачать їх лише для читання
    settings_editor: {
      can_edit: lobby.status === 'waiting' && Boolean(me && me.is_host),
      editable_keys: [...lobbySettings.EDITABLE_KEYS],
      limits: lobbySettings.limitsFor(lobby),
      admin_only: ['disconnect_timeout_seconds'],
    },
    me: meBlock,
    chat: includeChat && me ? await chatService.getHistoryFor(lobby, me) : undefined,
    server_time: new Date().toISOString(),
  };
}

module.exports = {
  checkStartConditions,
  lobbySummary,
  loadLobbyBundle,
  buildState,
  serializePlayer,
  IN_GAME_STATUSES,
};

'use strict';

const { Op } = require('sequelize');
const models = require('../../models');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const { LOBBY_STATUSES } = require('../../utils/constants');
const realtime = require('../../socket/realtime');
const chatService = require('../chatService');
const presenceService = require('../presenceService');
const { participantsOf } = require('../gameService');

const { sequelize, Lobby, Player, User, GameRound, ChatMessage } = models;

const ACTIVE_STATUSES = ['waiting', 'playing', 'voting'];
const IN_GAME_STATUSES = ['playing', 'voting'];
const ALIVE_PLAYER_STATUSES = ['active', 'disconnected'];
const MAX_LIMIT = 200;

function lobbyService() {
  // Ліниве підключення: lobbyService тягне socket-шар, а адмін-сервіси мають завантажуватися незалежно
  return require('../lobbyService');
}

function playerStats(lobby, players) {
  const participants = participantsOf(lobby, players);
  return {
    total: participants.length,
    alive: participants.filter((p) => ALIVE_PLAYER_STATUSES.includes(p.status)).length,
    ready: participants.filter((p) => p.is_ready).length,
    online: players.filter((p) => Boolean(p.socket_id)).length,
    eliminated: participants.filter((p) => p.status === 'eliminated').length,
    spectators: players.filter((p) => p.status === 'spectator').length,
  };
}

function serializeLobby(lobby, players) {
  const state = lobby.game_state || {};
  return {
    id: lobby.id,
    code: lobby.code,
    name: lobby.name,
    status: lobby.status,
    phase: lobby.phase,
    has_host: lobby.has_host,
    max_players: lobby.max_players,
    current_round: lobby.current_round,
    total_rounds: lobby.total_rounds,
    bunker_capacity: state.bunker_capacity ?? null,
    disaster: state.disaster
      ? { id: state.disaster.id, code: state.disaster.code, name_uk: state.disaster.name_uk, name_en: state.disaster.name_en, name_de: state.disaster.name_de }
      : null,
    owner: lobby.host ? { id: lobby.host.id, username: lobby.host.username } : null,
    players: playerStats(lobby, players),
    player_list: players.map((p) => ({
      id: p.id,
      user_id: p.user_id,
      nickname: p.nickname,
      status: p.status,
      is_host: p.is_host,
      is_ready: p.is_ready,
      online: Boolean(p.socket_id),
    })),
    timer_ends_at: lobby.timer_ends_at,
    created_at: lobby.createdAt,
    started_at: lobby.started_at,
    finished_at: lobby.finished_at,
  };
}

/**
 * GET /admin/lobbies — за замовчуванням активні лобі (waiting / playing / voting).
 * status: один зі статусів, `active` (за замовчуванням) або `all`; search — код або назва.
 */
async function list(query = {}) {
  const where = {};
  const status = typeof query.status === 'string' ? query.status : 'active';
  if (status === 'active' || status === '') where.status = ACTIVE_STATUSES;
  else if (LOBBY_STATUSES.includes(status)) where.status = status;
  else if (status !== 'all') where.status = ACTIVE_STATUSES;

  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 64) : '';
  if (search) {
    const pattern = `%${search.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
    where[Op.or] = [{ code: { [Op.iLike]: pattern } }, { name: { [Op.iLike]: pattern } }];
  }

  const limit = Math.min(Math.max(Number.parseInt(query.limit, 10) || 50, 1), MAX_LIMIT);
  const page = Math.max(Number.parseInt(query.page, 10) || 1, 1);

  const { rows, count } = await Lobby.findAndCountAll({
    where,
    include: [{ model: User, as: 'host', attributes: ['id', 'username'] }],
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
    limit,
    offset: (page - 1) * limit,
    distinct: true,
  });

  const players = rows.length
    ? await Player.findAll({
      where: { lobby_id: rows.map((lobby) => lobby.id) },
      order: [['seat_number', 'ASC NULLS LAST'], ['id', 'ASC']],
    })
    : [];
  const byLobby = new Map();
  for (const player of players) {
    if (!byLobby.has(player.lobby_id)) byLobby.set(player.lobby_id, []);
    byLobby.get(player.lobby_id).push(player);
  }

  const statusCounts = await Lobby.findAll({
    attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
    group: ['status'],
    raw: true,
  });

  return {
    items: rows.map((lobby) => serializeLobby(lobby, byLobby.get(lobby.id) || [])),
    total: count,
    page,
    limit,
    pages: Math.max(1, Math.ceil(count / limit)),
    counts: Object.fromEntries(LOBBY_STATUSES.map((s) => [s, Number((statusCounts.find((c) => c.status === s) || {}).count || 0)])),
  };
}

/**
 * POST /admin/lobbies/:id/finish — примусове завершення.
 * Під час гри живі учасники оголошуються переможцями (розділ 5.1, крок 6);
 * лобі в очікуванні просто закривається. Відкриті раунди отримують ended_at,
 * таймер фази скидається, тож автомат станів більше не виконує переходів для цього лобі.
 */
async function finish(lobbyId, admin) {
  let result;
  const messages = [];
  let playerIds = [];

  await sequelize.transaction(async (transaction) => {
    const lobby = await Lobby.findByPk(lobbyId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!lobby) throw new AppError(404, 'errors.lobby_not_found');
    if (lobby.status === 'finished') throw new AppError(409, 'errors.lobby_finished');

    const players = await Player.findAll({ where: { lobby_id: lobby.id }, order: [['seat_number', 'ASC NULLS LAST'], ['id', 'ASC']], transaction });
    playerIds = players.map((p) => p.id);
    const wasInGame = IN_GAME_STATUSES.includes(lobby.status);
    const winners = wasInGame ? participantsOf(lobby, players).filter((p) => ALIVE_PLAYER_STATUSES.includes(p.status)) : [];
    const now = new Date();

    lobby.status = 'finished';
    lobby.phase = 'finished';
    lobby.timer_ends_at = null;
    lobby.finished_at = now;
    lobby.game_state = {
      ...(lobby.game_state || {}),
      // Поля, які читає ігровий рушій і стан лобі (Етап 3)
      winners: winners.map((p) => p.id),
      finish_reason: 'admin',
      voluntary_exit: null,
      finished: {
        reason: 'admin',
        by_admin_id: admin.id,
        at: now.toISOString(),
        was_in_game: wasInGame,
        winners: winners.map((p) => p.id),
      },
    };
    lobby.changed('game_state', true);
    await lobby.save({ transaction });

    await GameRound.update({ ended_at: now }, { where: { lobby_id: lobby.id, ended_at: null }, transaction });
    // Тайм-аути відключення більше не потрібні: гра закрита для всіх
    await Player.update({ disconnected_at: null }, { where: { lobby_id: lobby.id }, transaction });

    messages.push(await chatService.addSystemMessage(lobby.id, 'chat.system.game_finished_by_admin', {}, { transaction, type: 'event' }));
    if (winners.length) {
      messages.push(await chatService.addSystemMessage(
        lobby.id,
        'chat.system.game_finished',
        { winners: winners.map((p) => p.nickname) },
        { transaction, type: 'event' }
      ));
    }

    result = {
      lobby_id: lobby.id,
      code: lobby.code,
      was_in_game: wasInGame,
      winners: winners.map((p) => ({ player_id: p.id, user_id: p.user_id, nickname: p.nickname })),
    };
  });

  playerIds.forEach((id) => presenceService.cancel(id));
  // Серверний таймер фази більше не потрібен (рушій і так ігнорує завершені лобі)
  require('../game/timerService').clear(lobbyId);
  for (const message of messages) realtime.toLobby(lobbyId, 'chat:message', message);
  realtime.toLobby(lobbyId, 'game:phase-changed', { lobby_id: lobbyId, phase: 'finished', round: null });
  realtime.toLobby(lobbyId, 'game:finished', {
    lobby_id: lobbyId,
    reason: 'admin',
    winners: result.winners.map((w) => w.player_id),
    winner_players: result.winners,
  });
  try {
    await lobbyService().broadcastState(lobbyId);
  } catch (err) {
    logger.error(`Admin finish: broadcast failed for lobby ${lobbyId}: ${err.stack || err.message}`);
  }

  logger.info(`Admin ${admin.username}: finished lobby ${result.code} (${result.winners.length} winner(s))`);
  return result;
}

/** DELETE /admin/lobbies/:id — видаляє лобі з гравцями, голосами, раундами та чатом (ON DELETE CASCADE). */
async function remove(lobbyId, admin) {
  let removed;
  let playerIds = [];

  await sequelize.transaction(async (transaction) => {
    const lobby = await Lobby.findByPk(lobbyId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!lobby) throw new AppError(404, 'errors.lobby_not_found');
    const players = await Player.findAll({ where: { lobby_id: lobby.id }, attributes: ['id'], transaction });
    playerIds = players.map((p) => p.id);
    const messageCount = await ChatMessage.count({ where: { lobby_id: lobby.id }, transaction });
    removed = { lobby_id: lobby.id, code: lobby.code, status: lobby.status, players: players.length, messages: messageCount };
    await lobby.destroy({ transaction });
  });

  playerIds.forEach((id) => presenceService.cancel(id));
  if (removed.status !== 'finished') {
    realtime.toLobby(lobbyId, 'game:finished', { lobby_id: lobbyId, reason: 'deleted', winners: [] });
  }
  realtime.toLobby(lobbyId, 'lobby:deleted', { lobby_id: lobbyId, reason: 'admin' });
  const io = realtime.getIO();
  if (io) io.in(realtime.lobbyRoom(lobbyId)).socketsLeave(realtime.lobbyRoom(lobbyId));

  logger.info(`Admin ${admin.username}: deleted lobby ${removed.code} (${removed.players} player(s))`);
  return { deleted: true, ...removed };
}

module.exports = { list, finish, remove, ACTIVE_STATUSES };

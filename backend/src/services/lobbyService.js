'use strict';

const { Op } = require('sequelize');
const models = require('../models');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');
const { CHARACTER_ATTRIBUTES } = require('../utils/constants');
const realtime = require('../socket/realtime');
const settingsService = require('./settingsService');
const lobbySettings = require('./lobbySettings');
const chatService = require('./chatService');
const gameService = require('./gameService');
const stateService = require('./lobbyStateService');

const { sequelize, Lobby, Player, User } = models;

const ACTIVE_LOBBY_STATUSES = ['waiting', 'playing', 'voting'];
const IN_GAME_STATUSES = stateService.IN_GAME_STATUSES;
const ALIVE_PLAYER_STATUSES = ['active', 'disconnected'];
const MAX_SEATS = 16;

// ───────────────────────── допоміжні функції ─────────────────────────

function normalizeNickname(raw, fallback) {
  const value = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 32);
  return value || String(fallback).slice(0, 32);
}

/** Унікальний (без урахування регістру) нікнейм у межах лобі. */
function uniqueNickname(players, nickname) {
  const taken = new Set(players.map((player) => player.nickname.toLowerCase()));
  if (!taken.has(nickname.toLowerCase())) return nickname;
  for (let i = 2; i < 100; i += 1) {
    const suffix = ` ${i}`;
    const candidate = `${nickname.slice(0, 32 - suffix.length)}${suffix}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${nickname.slice(0, 25)} ${Date.now() % 1000000}`;
}

function firstFreeSeat(players) {
  const used = new Set(players.map((player) => player.seat_number).filter(Boolean));
  for (let seat = 1; seat <= MAX_SEATS; seat += 1) if (!used.has(seat)) return seat;
  return null;
}

async function lockLobby(lobbyId, transaction) {
  const lobby = await Lobby.findByPk(lobbyId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!lobby) throw new AppError(404, 'errors.lobby_not_found');
  return lobby;
}

async function loadPlayers(lobbyId, transaction) {
  return Player.findAll({
    where: { lobby_id: lobbyId },
    include: [{ model: User, as: 'user', attributes: ['id', 'username', 'avatar_color', 'is_guest'] }],
    order: [['seat_number', 'ASC NULLS LAST'], ['id', 'ASC']],
    transaction,
  });
}

/**
 * Лобі, у якому користувач зараз «зайнятий»: очікування, або гра, де він ще живий чи веде гру.
 * Вибулі гравці та спостерігачі можуть піти в інше лобі.
 */
async function findActiveMembership(userId, { transaction, excludeLobbyId } = {}) {
  const players = await Player.findAll({
    where: { user_id: userId },
    include: [{ model: Lobby, as: 'lobby', where: { status: ACTIVE_LOBBY_STATUSES } }],
    order: [['id', 'DESC']],
    transaction,
  });
  return (
    players.find((player) => {
      if (excludeLobbyId && player.lobby_id === excludeLobbyId) return false;
      if (player.lobby.status === 'waiting') return true;
      return ALIVE_PLAYER_STATUSES.includes(player.status) || (player.lobby.has_host && player.is_host);
    }) || null
  );
}

async function assertNotBusyElsewhere(userId, transaction, excludeLobbyId) {
  const membership = await findActiveMembership(userId, { transaction, excludeLobbyId });
  if (membership) {
    throw new AppError(409, 'errors.already_in_other_lobby', {
      lobby_id: membership.lobby_id,
      code: membership.lobby.code,
    });
  }
}

/**
 * Виконує зміну лобі в транзакції, а після коміту — розсилає події та персональний стан.
 * fn(transaction, effects) додає в effects функції, які виконаються після коміту.
 */
async function mutateLobby(lobbyId, fn) {
  const effects = [];
  const result = await sequelize.transaction((transaction) => fn(transaction, effects));
  for (const effect of effects) {
    try {
      await effect();
    } catch (err) {
      logger.error(`Lobby ${lobbyId}: post-commit effect failed: ${err.stack || err.message}`);
    }
  }
  if (!(result && result.deleted)) await broadcastState(lobbyId);
  return result;
}

/** Розсилає кожному учаснику його персональний стан лобі (`lobby:state`). */
async function broadcastState(lobbyId) {
  const bundle = await stateService.loadLobbyBundle(lobbyId);
  if (!bundle) return;
  for (const player of bundle.players) {
    const state = await stateService.buildState(bundle, player.user_id);
    realtime.toUser(player.user_id, 'lobby:state', state);
  }
}

async function getStateForUser(lobbyId, userId, options = {}) {
  const bundle = await stateService.loadLobbyBundle(lobbyId);
  if (!bundle) throw new AppError(404, 'errors.lobby_not_found');
  return stateService.buildState(bundle, userId, options);
}

function emitChat(effects, lobbyId, message) {
  effects.push(() => realtime.toLobby(lobbyId, 'chat:message', message));
}

// ───────────────────────── публічні операції ─────────────────────────

/** POST /lobby — створення лобі з унікальним 6-символьним кодом. */
async function createLobby(user, { name, max_players: maxPlayersRaw, has_host: hasHost = false, nickname }) {
  const settings = await settingsService.getGlobalSettings();
  const minAllowed = Number(settings.min_players) || 4;
  const maxAllowed = Math.min(Number(settings.max_players) || MAX_SEATS, MAX_SEATS);
  const maxPlayers = maxPlayersRaw === undefined ? Math.min(12, maxAllowed) : maxPlayersRaw;
  if (maxPlayers < minAllowed || maxPlayers > maxAllowed) {
    throw new AppError(422, 'errors.validation', [
      { field: 'max_players', code: 'validation.max_players', params: { min: minAllowed, max: maxAllowed } },
    ]);
  }

  let lobbyId;
  await sequelize.transaction(async (transaction) => {
    await assertNotBusyElsewhere(user.id, transaction);
    const lobby = await Lobby.create(
      {
        code: await Lobby.generateUniqueCode({ transaction }),
        name: String(name).trim(),
        host_id: user.id,
        max_players: maxPlayers,
        has_host: Boolean(hasHost),
        status: 'waiting',
        phase: 'waiting',
        // Лобі успадковує поточні значення адміністратора; організатор може змінити їх до старту
        settings: lobbySettings.inheritedDefaults(settings),
      },
      { transaction }
    );
    lobbyId = lobby.id;
    const player = await Player.create(
      {
        lobby_id: lobby.id,
        user_id: user.id,
        nickname: normalizeNickname(nickname, user.username),
        is_host: true,
        is_ready: false,
        status: hasHost ? 'spectator' : 'active',
        seat_number: hasHost ? null : 1,
      },
      { transaction }
    );
    await chatService.addSystemMessage(
      lobby.id,
      'chat.system.lobby_created',
      { name: lobby.name, code: lobby.code, nickname: player.nickname, has_host: lobby.has_host },
      { transaction }
    );
  });

  realtime.joinUserToLobby(user.id, lobbyId);
  return getStateForUser(lobbyId, user.id);
}

/** GET /lobby/code/:code — коротка інформація для входу. */
async function getLobbyByCode(code) {
  const lobby = await Lobby.findOne({ where: { code: String(code).toUpperCase() } });
  if (!lobby) throw new AppError(404, 'errors.lobby_not_found');
  const players = await Player.findAll({ where: { lobby_id: lobby.id } });
  return stateService.lobbySummary(lobby, players);
}

/** GET /lobby/:id — повний стан для учасника, коротка інформація для інших. */
async function getLobby(user, lobbyId) {
  const bundle = await stateService.loadLobbyBundle(lobbyId);
  if (!bundle) throw new AppError(404, 'errors.lobby_not_found');
  const isMember = bundle.players.some((player) => player.user_id === user.id);
  if (isMember) return { member: true, state: await stateService.buildState(bundle, user.id, { includeChat: true }) };
  return { member: false, summary: stateService.lobbySummary(bundle.lobby, bundle.players) };
}

/** Поточне активне лобі користувача (для перепідключення після перезавантаження сторінки). */
async function getCurrentLobby(user) {
  const membership = await findActiveMembership(user.id);
  if (!membership) return null;
  return getStateForUser(membership.lobby_id, user.id);
}

/** POST /lobby/:id/join — вхід, поки лобі у статусі waiting. Повторний вхід учасника ідемпотентний. */
async function joinLobby(user, lobbyId, { nickname } = {}) {
  const result = await mutateLobby(lobbyId, async (transaction, effects) => {
    const lobby = await lockLobby(lobbyId, transaction);
    const players = await loadPlayers(lobbyId, transaction);
    const existing = players.find((player) => player.user_id === user.id);
    if (existing) {
      effects.push(() => realtime.joinUserToLobby(user.id, lobbyId));
      return { rejoined: true };
    }

    if (lobby.status !== 'waiting') throw new AppError(409, 'errors.lobby_not_waiting');
    await assertNotBusyElsewhere(user.id, transaction, lobbyId);

    const participants = gameService.participantsOf(lobby, players);
    if (participants.length >= lobby.max_players) throw new AppError(409, 'errors.lobby_full');
    const seat = firstFreeSeat(players);
    if (!seat) throw new AppError(409, 'errors.lobby_full');

    const player = await Player.create(
      {
        lobby_id: lobbyId,
        user_id: user.id,
        nickname: uniqueNickname(players, normalizeNickname(nickname, user.username)),
        status: 'active',
        is_host: false,
        is_ready: false,
        seat_number: seat,
      },
      { transaction }
    );
    player.user = user;
    const message = await chatService.addSystemMessage(lobbyId, 'chat.system.player_joined', { nickname: player.nickname }, { transaction });

    const payload = { lobby_id: lobbyId, player: stateService.serializePlayer(player, null) };
    effects.push(() => realtime.joinUserToLobby(user.id, lobbyId));
    effects.push(() => realtime.toLobby(lobbyId, 'lobby:player-joined', payload));
    emitChat(effects, lobbyId, message);
    return { rejoined: false };
  });

  return { ...result, state: await getStateForUser(lobbyId, user.id) };
}

/** POST /lobby/:id/ready — встановлює (або перемикає) готовність. */
async function setReady(user, lobbyId, ready) {
  await mutateLobby(lobbyId, async (transaction, effects) => {
    const lobby = await lockLobby(lobbyId, transaction);
    const player = await Player.findOne({ where: { lobby_id: lobbyId, user_id: user.id }, transaction });
    if (!player) throw new AppError(403, 'errors.not_in_lobby');
    if (lobby.status !== 'waiting') throw new AppError(409, 'errors.game_already_started');
    if (lobby.has_host && player.is_host) throw new AppError(409, 'errors.host_cannot_ready');

    player.is_ready = typeof ready === 'boolean' ? ready : !player.is_ready;
    await player.save({ transaction, fields: ['is_ready'] });
    const payload = { lobby_id: lobbyId, player_id: player.id, is_ready: player.is_ready };
    effects.push(() => realtime.toLobby(lobbyId, 'lobby:player-ready', payload));
    emitChat(effects, lobbyId, await chatService.addSystemMessage(
      lobbyId,
      player.is_ready ? 'chat.system.player_ready' : 'chat.system.player_not_ready',
      { nickname: player.nickname },
      { transaction }
    ));
  });

  await maybeAutoStart(lobbyId);
  return getStateForUser(lobbyId, user.id);
}

/**
 * PATCH /lobby/:id/settings — організатор змінює правила партії в кімнаті очікування.
 * Лише власник лобі (організатор) і лише в статусі waiting. Після зміни готовність усіх скидається,
 * у чат іде системне повідомлення, а всім розсилається новий lobby:state.
 */
async function updateSettings(user, lobbyId, input) {
  await mutateLobby(lobbyId, async (transaction, effects) => {
    const lobby = await lockLobby(lobbyId, transaction);
    const players = await loadPlayers(lobbyId, transaction);
    const me = players.find((player) => player.user_id === user.id);
    if (!me) throw new AppError(403, 'errors.not_in_lobby');
    if (!me.is_host) throw new AppError(403, 'errors.not_owner');
    if (lobby.status !== 'waiting') throw new AppError(409, 'errors.game_already_started');

    const changes = lobbySettings.validateChanges(lobby, input);
    const current = await settingsService.getLobbySettings(lobby);
    const changed = Object.keys(changes).filter((key) => current[key] !== changes[key]);
    // Ті самі значення — нічого не змінено: готовність не скидаємо, чат не засмічуємо
    if (!changed.length) return;

    lobby.settings = { ...(lobby.settings || {}), ...changes };
    lobby.changed('settings', true);
    await lobby.save({ transaction, fields: ['settings'] });

    // Ніхто не потрапить у гру зі зміненими правилами без повторного підтвердження
    const unready = players.filter((player) => player.is_ready);
    if (unready.length) {
      await Player.update({ is_ready: false }, { where: { lobby_id: lobbyId, is_ready: true }, transaction });
      for (const player of unready) {
        const payload = { lobby_id: lobbyId, player_id: player.id, is_ready: false };
        effects.push(() => realtime.toLobby(lobbyId, 'lobby:player-ready', payload));
      }
    }

    emitChat(effects, lobbyId, await chatService.addSystemMessage(
      lobbyId,
      'chat.system.lobby_settings_updated',
      {
        nickname: me.nickname,
        settings: changed.map((key) => ({ key: `settings.keys.${key}` })),
        count: changed.length,
      },
      { transaction }
    ));
    effects.push(() => realtime.toLobby(lobbyId, 'lobby:settings-updated', {
      lobby_id: lobbyId,
      changed,
      by: me.id,
    }));
  });
  return getStateForUser(lobbyId, user.id);
}

/**
 * POST /lobby/:id/start — ручний старт.
 * З ведучим стартує ведучий; без ведучого — власник лобі (якщо автостарт вимкнено або ще не спрацював).
 */
async function startGame(user, lobbyId) {
  await mutateLobby(lobbyId, async (transaction, effects) => {
    const lobby = await lockLobby(lobbyId, transaction);
    const players = await loadPlayers(lobbyId, transaction);
    const me = players.find((player) => player.user_id === user.id);
    if (!me) throw new AppError(403, 'errors.not_in_lobby');
    if (!me.is_host) throw new AppError(403, lobby.has_host ? 'errors.not_host' : 'errors.not_owner');

    const settings = await settingsService.getLobbySettings(lobby);
    const conditions = stateService.checkStartConditions(lobby, players, settings);
    if (!conditions.can_start) {
      // Код помилки — перша причина; її параметри та повний список причин ідуть у details
      const [first] = conditions.reasons;
      throw new AppError(409, first.code, { ...first.params, reasons: conditions.reasons });
    }

    await gameService.startGame(lobby, players, settings, transaction, effects);
  });
  return getStateForUser(lobbyId, user.id);
}

/** Автостарт без ведучого: усі готові й гравців не менше мінімуму (розділ 5.1, крок 3). */
async function maybeAutoStart(lobbyId) {
  try {
    await mutateLobby(lobbyId, async (transaction, effects) => {
      const lobby = await lockLobby(lobbyId, transaction);
      if (lobby.status !== 'waiting' || lobby.has_host) return { started: false };
      const settings = await settingsService.getLobbySettings(lobby);
      if (!settings.auto_start_when_ready) return { started: false };
      const players = await loadPlayers(lobbyId, transaction);
      if (!stateService.checkStartConditions(lobby, players, settings).can_start) return { started: false };

      await gameService.startGame(lobby, players, settings, transaction, effects);
      logger.info(`Lobby ${lobby.code}: game auto-started with ${players.length} players`);
      return { started: true };
    });
  } catch (err) {
    logger.error(`Lobby ${lobbyId}: auto-start failed: ${err.stack || err.message}`);
  }
}

/**
 * Вихід гравця з лобі (добровільний або через тайм-аут відключення).
 * - Очікування: запис гравця видаляється, власник/ведучий передається іншому, порожнє лобі видаляється.
 * - Гра: гравець вибуває (усі характеристики відкриваються); якщо пішов ведучий — гра переходить в автоматичний режим.
 */
async function removePlayer(lobby, players, player, reason, transaction, effects) {
  const lobbyId = lobby.id;
  const nickname = player.nickname;

  if (lobby.status === 'waiting') {
    const wasHost = player.is_host;
    await player.destroy({ transaction });
    const remaining = players.filter((p) => p.id !== player.id);

    if (remaining.length === 0) {
      await lobby.destroy({ transaction });
      return { deleted: true };
    }

    if (wasHost) {
      const newOwner = [...remaining].sort((a, b) => a.id - b.id)[0];
      newOwner.is_host = true;
      await newOwner.save({ transaction, fields: ['is_host'] });
      lobby.has_host = false;
      lobby.host_id = newOwner.user_id;
      await lobby.save({ transaction, fields: ['has_host', 'host_id'] });
      emitChat(effects, lobbyId, await chatService.addSystemMessage(
        lobbyId, 'chat.system.host_changed', { nickname: newOwner.nickname }, { transaction }
      ));
    }
  } else if (IN_GAME_STATUSES.includes(lobby.status)) {
    if (ALIVE_PLAYER_STATUSES.includes(player.status)) {
      player.status = 'eliminated';
      player.eliminated_in_round = lobby.current_round;
      player.revealed_attributes = [...CHARACTER_ATTRIBUTES];
      const payload = { lobby_id: lobbyId, player_id: player.id, round: lobby.current_round, reason };
      effects.push(() => realtime.toLobby(lobbyId, 'game:player-eliminated', payload));
    }
    if (lobby.has_host && player.is_host) {
      player.is_host = false;
      lobby.has_host = false;
      await lobby.save({ transaction, fields: ['has_host'] });
      emitChat(effects, lobbyId, await chatService.addSystemMessage(lobbyId, 'chat.system.game_host_left', { nickname }, { transaction }));
    }
    player.socket_id = null;
    player.disconnected_at = null;
    await player.save({ transaction });
    // Склад змінився: рушій перевірить фінал, завершення голосування та таймер
    effects.push(() => require('./game/engine').checkProgress(lobbyId));

    const alive = players.filter((p) => ALIVE_PLAYER_STATUSES.includes(p.id === player.id ? player.status : p.status));
    if (alive.length === 0) {
      lobby.status = 'finished';
      lobby.phase = 'finished';
      lobby.finished_at = new Date();
      lobby.timer_ends_at = null;
      await lobby.save({ transaction });
      emitChat(effects, lobbyId, await chatService.addSystemMessage(lobbyId, 'chat.system.game_abandoned', {}, { transaction }));
      effects.push(() => realtime.toLobby(lobbyId, 'game:finished', { lobby_id: lobbyId, winners: [], reason: 'abandoned' }));
    }
  } else {
    player.socket_id = null;
    player.disconnected_at = null;
    await player.save({ transaction, fields: ['socket_id', 'disconnected_at'] });
  }

  const messageKey = reason === 'timeout' ? 'chat.system.player_timed_out' : 'chat.system.player_left';
  emitChat(effects, lobbyId, await chatService.addSystemMessage(lobbyId, messageKey, { nickname }, { transaction }));
  effects.push(() =>
    realtime.toLobby(lobbyId, 'lobby:player-left', { lobby_id: lobbyId, player_id: player.id, reason })
  );
  return { deleted: false };
}

/** POST /lobby/:id/leave */
async function leaveLobby(user, lobbyId) {
  let removedPlayerId = null;
  await mutateLobby(lobbyId, async (transaction, effects) => {
    const lobby = await lockLobby(lobbyId, transaction);
    const players = await loadPlayers(lobbyId, transaction);
    const player = players.find((p) => p.user_id === user.id);
    if (!player) throw new AppError(403, 'errors.not_in_lobby');
    removedPlayerId = player.id;
    const result = await removePlayer(lobby, players, player, 'left', transaction, effects);
    // Кімнату гравець залишає після розсилки подій, щоб отримати підтвердження свого виходу
    effects.push(() => realtime.removeUserFromLobby(user.id, lobbyId));
    return result;
  });
  if (removedPlayerId) require('./presenceService').cancel(removedPlayerId);
  return { left: true, lobby_id: lobbyId };
}

// ───────────────────────── присутність / перепідключення ─────────────────────────

/**
 * Прив'язує з'єднання Socket.IO до гравця (вхід у кімнату або перепідключення).
 * Відключений гравець повертається у статус active.
 */
async function attachSocket(user, lobbyId, socketId) {
  let attachedPlayerId = null;
  await mutateLobby(lobbyId, async (transaction, effects) => {
    const lobby = await lockLobby(lobbyId, transaction);
    const player = await Player.findOne({ where: { lobby_id: lobbyId, user_id: user.id }, transaction });
    if (!player) throw new AppError(403, 'errors.not_in_lobby');

    const wasDisconnected = Boolean(player.disconnected_at) || player.status === 'disconnected';
    player.socket_id = socketId;
    player.disconnected_at = null;
    if (player.status === 'disconnected') player.status = 'active';
    await player.save({ transaction, fields: ['socket_id', 'disconnected_at', 'status'] });
    attachedPlayerId = player.id;

    if (wasDisconnected && lobby.status !== 'finished') {
      const payload = { lobby_id: lobbyId, player_id: player.id };
      effects.push(() => realtime.toLobby(lobbyId, 'lobby:player-reconnected', payload));
      emitChat(effects, lobbyId, await chatService.addSystemMessage(
        lobbyId, 'chat.system.player_reconnected', { nickname: player.nickname }, { transaction }
      ));
    }
  });
  require('./presenceService').cancel(attachedPlayerId);
  return getStateForUser(lobbyId, user.id, { includeChat: true });
}

/**
 * Обробка розриву з'єднання: гравець не вибуває одразу — запускається тайм-аут очікування.
 * Діє лише якщо цей сокет був останнім прив'язаним до гравця.
 */
async function handleSocketDisconnect(socketId) {
  const players = await Player.findAll({
    where: { socket_id: socketId },
    include: [{ model: Lobby, as: 'lobby', attributes: ['id', 'status'] }],
  });
  for (const candidate of players) {
    const lobbyId = candidate.lobby_id;
    let timeoutMs = null;
    await mutateLobby(lobbyId, async (transaction, effects) => {
      const lobby = await lockLobby(lobbyId, transaction);
      const player = await Player.findByPk(candidate.id, { transaction });
      if (!player || player.socket_id !== socketId) return;

      const now = new Date();
      player.socket_id = null;
      if (lobby.status === 'finished') {
        await player.save({ transaction, fields: ['socket_id'] });
        return;
      }
      player.disconnected_at = now;
      if (IN_GAME_STATUSES.includes(lobby.status) && player.status === 'active') player.status = 'disconnected';
      await player.save({ transaction, fields: ['socket_id', 'disconnected_at', 'status'] });

      const settings = await settingsService.getLobbySettings(lobby);
      timeoutMs = (Number(settings.disconnect_timeout_seconds) || 120) * 1000;
      const payload = {
        lobby_id: lobbyId,
        player_id: player.id,
        timeout_ends_at: new Date(now.getTime() + timeoutMs).toISOString(),
      };
      effects.push(() => realtime.toLobby(lobbyId, 'lobby:player-disconnected', payload));
      if (IN_GAME_STATUSES.includes(lobby.status)) effects.push(() => require('./game/engine').checkProgress(lobbyId));
      emitChat(effects, lobbyId, await chatService.addSystemMessage(
        lobbyId,
        'chat.system.player_disconnected',
        { nickname: player.nickname, seconds: Math.round(timeoutMs / 1000) },
        { transaction }
      ));
    });
    if (timeoutMs !== null) require('./presenceService').schedule(candidate.id, timeoutMs);
  }
}

/**
 * Викликається після спливання тайм-ауту відключення.
 * @returns {{ retryInMs?: number }} якщо тайм-аут ще не минув (наприклад, після рестарту)
 */
async function expireDisconnectedPlayer(playerId) {
  const candidate = await Player.findByPk(playerId);
  if (!candidate || !candidate.disconnected_at) return {};
  let retryInMs;
  await mutateLobby(candidate.lobby_id, async (transaction, effects) => {
    const lobby = await lockLobby(candidate.lobby_id, transaction);
    const players = await loadPlayers(lobby.id, transaction);
    const player = players.find((p) => p.id === playerId);
    if (!player || !player.disconnected_at || player.socket_id) return { deleted: false };
    if (lobby.status === 'finished') return { deleted: false };

    const settings = await settingsService.getLobbySettings(lobby);
    const timeoutMs = (Number(settings.disconnect_timeout_seconds) || 120) * 1000;
    const elapsed = Date.now() - new Date(player.disconnected_at).getTime();
    if (elapsed < timeoutMs) {
      retryInMs = timeoutMs - elapsed;
      return { deleted: false };
    }
    logger.info(`Lobby ${lobby.code}: player ${player.nickname} timed out after disconnect`);
    return removePlayer(lobby, players, player, 'timeout', transaction, effects);
  });
  return retryInMs ? { retryInMs } : {};
}

/**
 * Після рестарту сервера всі старі з'єднання недійсні: позначаємо їх відключеними
 * і повертаємо список { playerId, remainingMs } для відновлення тайм-аутів.
 */
async function recoverPresenceAfterRestart() {
  const now = new Date();
  const players = await Player.findAll({
    where: { [Op.or]: [{ socket_id: { [Op.ne]: null } }, { disconnected_at: { [Op.ne]: null } }] },
    include: [{ model: Lobby, as: 'lobby', where: { status: ACTIVE_LOBBY_STATUSES } }],
  });

  const timers = [];
  for (const player of players) {
    if (player.socket_id) {
      player.socket_id = null;
      if (!player.disconnected_at) player.disconnected_at = now;
      if (IN_GAME_STATUSES.includes(player.lobby.status) && player.status === 'active') player.status = 'disconnected';
      await player.save({ fields: ['socket_id', 'disconnected_at', 'status'] });
    }
    const settings = await settingsService.getLobbySettings(player.lobby);
    const timeoutMs = (Number(settings.disconnect_timeout_seconds) || 120) * 1000;
    const remainingMs = Math.max(0, new Date(player.disconnected_at).getTime() + timeoutMs - now.getTime());
    timers.push({ playerId: player.id, remainingMs });
  }
  return timers;
}

module.exports = {
  createLobby,
  getLobbyByCode,
  getLobby,
  getCurrentLobby,
  joinLobby,
  setReady,
  updateSettings,
  startGame,
  maybeAutoStart,
  leaveLobby,
  attachSocket,
  handleSocketDisconnect,
  expireDisconnectedPlayer,
  recoverPresenceAfterRestart,
  broadcastState,
  getStateForUser,
  findActiveMembership,
};

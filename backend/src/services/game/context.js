'use strict';

const models = require('../../models');
const AppError = require('../../utils/AppError');
const realtime = require('../../socket/realtime');
const chatService = require('../chatService');

const { sequelize, Lobby, Player, User, PlayerCharacter } = models;

const IN_GAME_STATUSES = ['playing', 'voting'];
const ALIVE_STATUSES = ['active', 'disconnected'];

/** Поля game_state, що скидаються на початку кожного раунду (модифікатори з until_round прибирає modifiers.prune). */
function freshRoundState() {
  return {
    revote: null,
    revote_count: 0,
    verdict: null,
    vote_changes: {},
  };
}

/**
 * Контекст ігрової операції: заблоковане лобі, гравці, персонажі, робоча копія game_state
 * і черга подій, які буде розіслано лише після коміту транзакції.
 */
class GameContext {
  constructor({ lobby, players, characters, transaction, effects }) {
    this.lobby = lobby;
    this.players = players;
    this.characters = characters;
    this.transaction = transaction;
    this.effects = effects;
    this.gs = JSON.parse(JSON.stringify(lobby.game_state || {}));
    this.dirty = false;
  }

  get settings() {
    return this.gs.settings || {};
  }

  get round() {
    return this.lobby.current_round;
  }

  get lobbyId() {
    return this.lobby.id;
  }

  player(id) {
    const numeric = Number(id);
    return this.players.find((player) => player.id === numeric) || null;
  }

  byUser(userId) {
    return this.players.find((player) => player.user_id === userId) || null;
  }

  /** Живі учасники гри (активні або тимчасово відключені). */
  alive() {
    return this.players.filter((player) => ALIVE_STATUSES.includes(player.status) && !this.isGameHost(player));
  }

  /** Активні (підключені) гравці — лише вони голосують і грають картки. */
  active() {
    return this.players.filter((player) => player.status === 'active' && !this.isGameHost(player));
  }

  isGameHost(player) {
    return Boolean(this.lobby.has_host && player && player.is_host);
  }

  isAlive(player) {
    return Boolean(player) && ALIVE_STATUSES.includes(player.status) && !this.isGameHost(player);
  }

  character(playerId) {
    return this.characters.get(playerId) || null;
  }

  emit(event, payload) {
    const lobbyId = this.lobby.id;
    this.effects.push(() => realtime.toLobby(lobbyId, event, { lobby_id: lobbyId, ...payload }));
  }

  emitUser(userId, event, payload) {
    const lobbyId = this.lobby.id;
    this.effects.push(() => realtime.toUser(userId, event, { lobby_id: lobbyId, ...payload }));
  }

  after(fn) {
    this.effects.push(fn);
  }

  /** Системне повідомлення чату (ключ i18n + параметри), розсилається після коміту. */
  async message(key, params = {}, { type = 'system', channel = 'main' } = {}) {
    const message = await chatService.addSystemMessage(this.lobby.id, key, params, {
      transaction: this.transaction,
      type,
      channel,
    });
    this.effects.push(() => chatService.emitMessage(message));
    return message;
  }

  async save() {
    this.lobby.game_state = this.gs;
    this.lobby.changed('game_state', true);
    await this.lobby.save({ transaction: this.transaction });
  }
}

async function loadPlayers(lobbyId, transaction) {
  return Player.findAll({
    where: { lobby_id: lobbyId },
    include: [{ model: User, as: 'user', attributes: ['id', 'username', 'avatar_color', 'is_guest'] }],
    order: [['seat_number', 'ASC NULLS LAST'], ['id', 'ASC']],
    transaction,
  });
}

async function loadContext(lobbyId, transaction, effects) {
  const lobby = await Lobby.findByPk(lobbyId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!lobby) throw new AppError(404, 'errors.lobby_not_found');
  const players = await loadPlayers(lobbyId, transaction);
  const characters = await PlayerCharacter.findAll({
    where: { player_id: players.map((player) => player.id) },
    transaction,
  });
  return new GameContext({
    lobby,
    players,
    characters: new Map(characters.map((character) => [character.player_id, character])),
    transaction,
    effects,
  });
}

/**
 * Виконує ігрову операцію атомарно (рядок лобі заблоковано FOR UPDATE),
 * потім розсилає події та персональний стан кожному учаснику.
 * @param {number} lobbyId
 * @param {(ctx: GameContext) => Promise<any>} fn
 * @param {{ requireInGame?: boolean }} options
 */
async function runGame(lobbyId, fn, { requireInGame = true } = {}) {
  const effects = [];
  const result = await sequelize.transaction(async (transaction) => {
    const ctx = await loadContext(lobbyId, transaction, effects);
    if (requireInGame && !IN_GAME_STATUSES.includes(ctx.lobby.status)) {
      throw new AppError(409, ctx.lobby.status === 'finished' ? 'errors.lobby_finished' : 'errors.game_not_started');
    }
    const value = await fn(ctx);
    await ctx.save();
    return value;
  });
  await flushEffects(lobbyId, effects);
  return result;
}

async function flushEffects(lobbyId, effects) {
  const logger = require('../../utils/logger');
  for (const effect of effects) {
    try {
      await effect();
    } catch (err) {
      logger.error(`Lobby ${lobbyId}: post-commit effect failed: ${err.stack || err.message}`);
    }
  }
  await require('../lobbyService').broadcastState(lobbyId);
}

module.exports = {
  GameContext,
  loadContext,
  runGame,
  flushEffects,
  freshRoundState,
  IN_GAME_STATUSES,
  ALIVE_STATUSES,
};

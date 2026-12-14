'use strict';

const { ChatMessage, Lobby, Player } = require('../models');
const AppError = require('../utils/AppError');
const realtime = require('../socket/realtime');
const { CHAT_MAX_LENGTH } = require('../utils/constants');

const IN_GAME_STATUSES = ['playing', 'voting'];
const ALIVE = ['active', 'disconnected'];
const RATE_WINDOW_MS = 10000;
const rateBuckets = new Map();

function serializeMessage(message, nickname) {
  return {
    id: message.id,
    lobby_id: message.lobby_id,
    player_id: message.player_id,
    nickname: nickname || null,
    type: message.type,
    channel: message.channel,
    content: message.content,
    metadata: message.metadata || {},
    created_at: message.createdAt || message.created_at || null,
  };
}

/** Розсилає повідомлення у відповідний канал: main — усій кімнаті лобі, spectators — лише спостерігачам. */
function emitMessage(message) {
  if (message.channel === 'spectators') realtime.toSpectators(message.lobby_id, 'chat:message', message);
  else realtime.toLobby(message.lobby_id, 'chat:message', message);
}

/**
 * Системне повідомлення зберігається як ключ i18n + параметри,
 * щоб кожен клієнт показав його своєю мовою (розділ 12 специфікації).
 */
async function addSystemMessage(lobbyId, key, params = {}, { transaction, type = 'system', channel = 'main' } = {}) {
  const message = await ChatMessage.create(
    { lobby_id: lobbyId, player_id: null, type, channel, content: key, metadata: { key, params } },
    { transaction }
  );
  return serializeMessage(message);
}

/** Чи бачить гравець канал спостерігачів і в які канали може писати. */
function channelAccess(lobby, player) {
  const inGame = IN_GAME_STATUSES.includes(lobby.status);
  const isGameHost = lobby.has_host && player.is_host;
  if (!inGame) return { read: ['main', 'spectators'], write: ['main'] };
  if (isGameHost) return { read: ['main', 'spectators'], write: ['main', 'spectators'] };
  if (ALIVE.includes(player.status)) return { read: ['main'], write: ['main'] };
  return { read: ['main', 'spectators'], write: ['spectators'] };
}

/** Захист від XSS: екранування HTML і видалення керівних символів. */
function sanitize(text) {
  return String(text)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .trim();
}

function takeRateToken(key, limit) {
  const now = Date.now();
  const stamps = (rateBuckets.get(key) || []).filter((stamp) => now - stamp < RATE_WINDOW_MS);
  if (stamps.length >= limit) {
    rateBuckets.set(key, stamps);
    return false;
  }
  stamps.push(now);
  rateBuckets.set(key, stamps);
  return true;
}

async function loadMembership(user, lobbyId) {
  const lobby = await Lobby.findByPk(lobbyId);
  if (!lobby) throw new AppError(404, 'errors.lobby_not_found');
  const player = await Player.findOne({ where: { lobby_id: lobbyId, user_id: user.id } });
  if (!player) throw new AppError(403, 'errors.not_in_lobby');
  return { lobby, player };
}

/** chat:send — повідомлення гравця з перевіркою каналу, довжини та частоти. */
async function sendPlayerMessage(user, lobbyId, { content, channel }) {
  const { lobby, player } = await loadMembership(user, lobbyId);
  const access = channelAccess(lobby, player);
  const target = channel || access.write[0];
  if (!access.write.includes(target)) throw new AppError(403, 'errors.spectator_forbidden');

  const settings = (lobby.game_state && lobby.game_state.settings) || {};
  const maxLength = Math.min(Number(settings.chat_max_length) || CHAT_MAX_LENGTH, CHAT_MAX_LENGTH);
  if (typeof content !== 'string' || content.trim() === '') throw new AppError(422, 'errors.chat_empty');
  if (content.trim().length > maxLength) throw new AppError(422, 'errors.chat_too_long', { max: maxLength });
  const text = sanitize(content);
  if (!text) throw new AppError(422, 'errors.chat_empty');
  if (!takeRateToken(`${lobbyId}:${user.id}`, Number(settings.chat_messages_per_10s) || 5)) {
    throw new AppError(429, 'errors.chat_rate_limited');
  }

  const message = await ChatMessage.create({
    lobby_id: lobbyId,
    player_id: player.id,
    type: 'chat',
    channel: target,
    content: text.slice(0, CHAT_MAX_LENGTH),
    metadata: {},
  });
  const payload = serializeMessage(message, player.nickname);
  emitMessage(payload);
  return payload;
}

async function getRecentMessages(lobbyId, channels, limit = 50) {
  const rows = await ChatMessage.findAll({
    where: { lobby_id: lobbyId, channel: channels },
    include: [{ model: Player, as: 'player', attributes: ['nickname'] }],
    order: [['created_at', 'DESC'], ['id', 'DESC']],
    limit,
  });
  return rows.reverse().map((row) => serializeMessage(row, row.player ? row.player.nickname : null));
}

/** Історія чату для гравця: { main, spectators } з урахуванням прав доступу. */
async function getHistoryFor(lobby, player, limit = 50) {
  const access = channelAccess(lobby, player);
  const result = { main: [], spectators: [] };
  for (const channel of access.read) result[channel] = await getRecentMessages(lobby.id, [channel], limit);
  return result;
}

async function getHistory(user, lobbyId, channel) {
  const { lobby, player } = await loadMembership(user, lobbyId);
  const history = await getHistoryFor(lobby, player);
  if (channel) {
    if (!channelAccess(lobby, player).read.includes(channel)) throw new AppError(403, 'errors.spectator_forbidden');
    return { messages: history[channel] };
  }
  return { messages: [...history.main, ...history.spectators].sort((a, b) => a.id - b.id), ...history };
}

module.exports = {
  addSystemMessage,
  sendPlayerMessage,
  getRecentMessages,
  getHistory,
  getHistoryFor,
  channelAccess,
  emitMessage,
  serializeMessage,
  sanitize,
};

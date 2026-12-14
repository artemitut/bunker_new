'use strict';

const { Op } = require('sequelize');
const models = require('../../models');
const realtime = require('../../socket/realtime');
const { LOBBY_STATUSES } = require('../../utils/constants');
const { SCHEMAS } = require('./dictionarySchemas');

const { sequelize, User, Lobby, Player, ChatMessage, GameRound, Vote, GameSetting } = models;

const DAY_MS = 24 * 60 * 60 * 1000;

async function countByStatus() {
  const rows = await Lobby.findAll({
    attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
    group: ['status'],
    raw: true,
  });
  return Object.fromEntries(LOBBY_STATUSES.map((status) => [status, Number((rows.find((r) => r.status === status) || {}).count || 0)]));
}

async function dictionaryCounts() {
  const result = {};
  for (const [key, schema] of Object.entries(SCHEMAS)) {
    const [total, active] = await Promise.all([schema.model.count(), schema.model.count({ where: { is_active: true } })]);
    result[key] = { total, active, label_key: schema.labelKey };
  }
  return result;
}

/** GET /admin/stats — лічильники для панелі «Статистика». */
async function getStats() {
  const since = new Date(Date.now() - DAY_MS);
  const [
    usersTotal,
    guestsTotal,
    adminsTotal,
    blockedTotal,
    newUsers24h,
    activeUsers24h,
    lobbies,
    gamesFinished24h,
    playersOnline,
    messagesTotal,
    roundsTotal,
    votesTotal,
    settingsTotal,
    dictionaries,
  ] = await Promise.all([
    User.count({ where: { is_guest: false } }),
    User.count({ where: { is_guest: true } }),
    User.count({ where: { role: 'admin' } }),
    User.count({ where: { is_active: false } }),
    User.count({ where: { createdAt: { [Op.gte]: since } } }),
    User.count({ where: { last_login: { [Op.gte]: since } } }),
    countByStatus(),
    Lobby.count({ where: { status: 'finished', finished_at: { [Op.gte]: since } } }),
    Player.count({
      where: { socket_id: { [Op.ne]: null } },
      include: [{ model: Lobby, as: 'lobby', attributes: [], where: { status: ['waiting', 'playing', 'voting'] } }],
    }),
    ChatMessage.count(),
    GameRound.count(),
    Vote.count(),
    GameSetting.count(),
    dictionaryCounts(),
  ]);

  const io = realtime.getIO();
  const dictionaryTotal = Object.values(dictionaries).reduce((sum, d) => sum + d.total, 0);

  return {
    users: {
      total: usersTotal,
      guests: guestsTotal,
      admins: adminsTotal,
      blocked: blockedTotal,
      new_24h: newUsers24h,
      active_24h: activeUsers24h,
    },
    lobbies: {
      by_status: lobbies,
      active: lobbies.waiting + lobbies.playing + lobbies.voting,
      games_playing: lobbies.playing + lobbies.voting,
      games_finished: lobbies.finished,
      games_finished_24h: gamesFinished24h,
    },
    players_online: playersOnline,
    sockets_connected: io ? io.of('/').sockets.size : 0,
    messages_total: messagesTotal,
    rounds_total: roundsTotal,
    votes_total: votesTotal,
    settings_total: settingsTotal,
    dictionary_entries: dictionaryTotal,
    dictionaries,
    server: {
      uptime_seconds: Math.round(process.uptime()),
      memory_mb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      node: process.version,
    },
    generated_at: new Date().toISOString(),
  };
}

module.exports = { getStats };

'use strict';

const logger = require('../../utils/logger');

/**
 * Серверні таймери фаз (розділ 5.4). Джерело правди — lobbies.timer_ends_at у БД;
 * тут лише setTimeout, що будить рушій. Після рестарту таймери відновлюються з БД.
 */
const timers = new Map();

function engine() {
  return require('./engine');
}

function clear(lobbyId) {
  const timer = timers.get(lobbyId);
  if (timer) {
    clearTimeout(timer.handle);
    timers.delete(lobbyId);
  }
}

/**
 * @param {number} lobbyId
 * @param {string} phase фаза, для якої заведено таймер (застарілі спрацювання ігноруються)
 * @param {Date|string|null} endsAt
 */
function schedule(lobbyId, phase, endsAt) {
  clear(lobbyId);
  if (!endsAt) return;
  const endsAtIso = new Date(endsAt).toISOString();
  const delay = Math.max(0, new Date(endsAt).getTime() - Date.now());
  // setTimeout обмежений ~24.8 доби; довші таймери перепланується проміжно
  const MAX_DELAY = 2 ** 31 - 1;
  const handle = setTimeout(() => {
    timers.delete(lobbyId);
    if (delay > MAX_DELAY) {
      schedule(lobbyId, phase, endsAt);
      return;
    }
    engine()
      .onTimer(lobbyId, phase, endsAtIso)
      .catch((err) => logger.error(`Timer for lobby ${lobbyId} failed: ${err.stack || err.message}`));
  }, Math.min(delay, MAX_DELAY));
  handle.unref();
  timers.set(lobbyId, { handle, phase, endsAt: endsAtIso });
}

function has(lobbyId) {
  return timers.has(lobbyId);
}

function clearAll() {
  for (const { handle } of timers.values()) clearTimeout(handle);
  timers.clear();
}

/** Відновлення активних таймерів після перезапуску сервера. */
async function restoreAfterRestart() {
  const { Lobby } = require('../../models');
  const lobbies = await Lobby.findAll({
    where: { status: ['playing', 'voting'] },
    attributes: ['id', 'phase', 'timer_ends_at'],
  });
  for (const lobby of lobbies) {
    if (lobby.timer_ends_at) schedule(lobby.id, lobby.phase, lobby.timer_ends_at);
  }
  if (lobbies.length) logger.info(`Timers: restored ${lobbies.length} active game timer(s)`);
  return lobbies.length;
}

module.exports = { schedule, clear, clearAll, has, restoreAfterRestart };

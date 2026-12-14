'use strict';

const logger = require('../utils/logger');

/**
 * Тайм-аути відключення гравців (розділ 9): гравець не вибуває миттєво,
 * а лише після disconnect_timeout_seconds. Таймери живуть у пам'яті,
 * а після рестарту відновлюються з БД (players.disconnected_at).
 */
const timers = new Map();

function lobbyService() {
  // Ліниве підключення, щоб уникнути циклічної залежності lobbyService ↔ presenceService
  return require('./lobbyService');
}

function cancel(playerId) {
  if (!playerId) return;
  const timer = timers.get(playerId);
  if (timer) {
    clearTimeout(timer);
    timers.delete(playerId);
  }
}

function schedule(playerId, delayMs) {
  cancel(playerId);
  const timer = setTimeout(async () => {
    timers.delete(playerId);
    try {
      const result = await lobbyService().expireDisconnectedPlayer(playerId);
      if (result && result.retryInMs) schedule(playerId, result.retryInMs);
    } catch (err) {
      logger.error(`Presence: failed to expire player ${playerId}: ${err.stack || err.message}`);
    }
  }, Math.max(0, delayMs));
  timer.unref();
  timers.set(playerId, timer);
}

async function restoreAfterRestart() {
  const pending = await lobbyService().recoverPresenceAfterRestart();
  for (const { playerId, remainingMs } of pending) schedule(playerId, remainingMs);
  if (pending.length) logger.info(`Presence: restored ${pending.length} disconnect timer(s)`);
  return pending.length;
}

function clearAll() {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
}

module.exports = { schedule, cancel, restoreAfterRestart, clearAll };

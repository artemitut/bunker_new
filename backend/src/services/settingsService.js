'use strict';

const { GameSetting } = require('../models');

const CACHE_TTL_MS = 5000;
let cache = null;
let cacheExpiresAt = 0;

/**
 * Глобальні налаштування з таблиці game_settings ({ key: value }).
 * Короткий кеш зменшує навантаження; зміни адміна діють щонайпізніше через 5 секунд.
 */
async function getGlobalSettings() {
  const now = Date.now();
  if (cache && now < cacheExpiresAt) return cache;
  cache = await GameSetting.getAllAsMap();
  cacheExpiresAt = now + CACHE_TTL_MS;
  return cache;
}

function invalidateSettingsCache() {
  cache = null;
  cacheExpiresAt = 0;
}

/**
 * Налаштування для конкретного лобі:
 * - під час гри — «заморожені» на старті (зміни адміна діють лише в нових іграх);
 * - до старту — глобальні з перевизначеннями lobby.settings.
 */
async function getLobbySettings(lobby) {
  if (lobby.game_state && lobby.game_state.settings) return { ...lobby.game_state.settings };
  const global = await getGlobalSettings();
  return { ...global, ...(lobby.settings || {}) };
}

module.exports = { getGlobalSettings, getLobbySettings, invalidateSettingsCache };

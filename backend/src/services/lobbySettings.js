'use strict';

const AppError = require('../utils/AppError');
const { TIE_RULES } = require('../utils/constants');

/**
 * Налаштування партії, які організатор лобі може змінити в кімнаті очікування.
 * Ключі — ті самі, що в game_settings (адмінка); camelCase-псевдоніми приймаються для зручності API.
 * Усе інше (зокрема disconnect_timeout_seconds) лишається у віданні адміністратора.
 */
const LOBBY_EDITABLE_SETTINGS = Object.freeze([
  { key: 'discussion_timer_seconds', alias: 'discussionDuration', type: 'integer', min: 30, max: 600 },
  { key: 'vote_timer_seconds', alias: 'votingDuration', type: 'integer', min: 15, max: 180 },
  { key: 'action_cards_per_player', alias: 'actionCardsPerPlayer', type: 'integer', min: 0, max: 5 },
  { key: 'min_players', alias: 'minPlayers', type: 'integer', min: 4, max: 'lobby_max_players' },
  { key: 'anonymous_voting', alias: 'anonymousVoting', type: 'boolean' },
  { key: 'allow_self_vote', alias: 'allowSelfVote', type: 'boolean' },
  { key: 'tie_rule', alias: 'tieRule', type: 'enum', options: TIE_RULES },
  { key: 'events_enabled', alias: 'eventsEnabled', type: 'boolean' },
]);

const EDITABLE_KEYS = Object.freeze(LOBBY_EDITABLE_SETTINGS.map((def) => def.key));
const BY_NAME = new Map(LOBBY_EDITABLE_SETTINGS.flatMap((def) => [[def.key, def], [def.alias, def]]));

/** Параметри лише для адміністратора: спроба змінити їх із лобі відхиляється окремим кодом. */
const ADMIN_ONLY_NAMES = new Set(['disconnect_timeout_seconds', 'disconnectTimeout', 'disconnectTimeoutSeconds']);

/** Межі для конкретного лобі (максимум «мінімуму гравців» — місткість лобі). */
function limitsFor(lobby) {
  const limits = {};
  for (const def of LOBBY_EDITABLE_SETTINGS) {
    if (def.type === 'integer') {
      limits[def.key] = { type: def.type, min: def.min, max: def.max === 'lobby_max_players' ? Number(lobby.max_players) : def.max };
    } else if (def.type === 'enum') {
      limits[def.key] = { type: def.type, options: [...def.options] };
    } else {
      limits[def.key] = { type: def.type };
    }
  }
  return limits;
}

/** Початкові значення лобі: поточні глобальні налаштування адміністратора (лише редаговані ключі). */
function inheritedDefaults(globalSettings) {
  const result = {};
  for (const key of EDITABLE_KEYS) if (globalSettings[key] !== undefined) result[key] = globalSettings[key];
  return result;
}

/**
 * Сувора перевірка змін від організатора. Повертає { key: value } у ключах game_settings.
 * Будь-яка помилка — 422 errors.validation з деталями [{ field, code, params }]; нічого не застосовується частково.
 */
function validateChanges(lobby, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError(422, 'errors.validation', [{ field: 'settings', code: 'validation.lobby_settings_empty' }]);
  }
  const limits = limitsFor(lobby);
  const details = [];
  const changes = {};
  const entries = Object.entries(input).filter(([name]) => name !== 'lobbyId' && name !== 'id');
  if (!entries.length) {
    throw new AppError(422, 'errors.validation', [{ field: 'settings', code: 'validation.lobby_settings_empty' }]);
  }

  for (const [name, value] of entries) {
    if (ADMIN_ONLY_NAMES.has(name)) {
      details.push({ field: name, code: 'validation.setting_admin_only' });
      continue;
    }
    const def = BY_NAME.get(name);
    if (!def) {
      details.push({ field: name, code: 'validation.setting_not_editable' });
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(changes, def.key)) {
      details.push({ field: name, code: 'validation.setting_duplicate' });
      continue;
    }
    const limit = limits[def.key];
    if (def.type === 'integer') {
      if (typeof value !== 'number' || !Number.isInteger(value) || value < limit.min || value > limit.max) {
        details.push({ field: def.key, code: 'validation.setting_range', params: { min: limit.min, max: limit.max } });
        continue;
      }
    } else if (def.type === 'boolean') {
      if (typeof value !== 'boolean') {
        details.push({ field: def.key, code: 'validation.setting_boolean' });
        continue;
      }
    } else if (def.type === 'enum') {
      if (!limit.options.includes(value)) {
        details.push({ field: def.key, code: 'validation.setting_option', params: { options: limit.options.join(', ') } });
        continue;
      }
    }
    changes[def.key] = value;
  }

  if (details.length) throw new AppError(422, 'errors.validation', details);
  return changes;
}

module.exports = {
  LOBBY_EDITABLE_SETTINGS,
  EDITABLE_KEYS,
  limitsFor,
  inheritedDefaults,
  validateChanges,
};

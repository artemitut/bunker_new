'use strict';

/**
 * Єдине джерело значень-перелічень для моделей, міграцій, сидера та сервісів.
 * У БД вони зберігаються як рядки (VARCHAR) з перевіркою на рівні моделі,
 * щоб додавання нового значення не вимагало міграції типу ENUM.
 */

const LOCALES = Object.freeze(['uk', 'en', 'de']);
const DEFAULT_LOCALE = 'uk';

const USER_ROLES = Object.freeze(['player', 'admin']);

const LOBBY_STATUSES = Object.freeze(['waiting', 'playing', 'voting', 'finished']);
const GAME_PHASES = Object.freeze(['waiting', 'discussion', 'reveal', 'voting', 'result', 'event', 'finished']);

const PLAYER_STATUSES = Object.freeze(['active', 'eliminated', 'spectator', 'disconnected']);

const CHAT_MESSAGE_TYPES = Object.freeze(['chat', 'system', 'event', 'vote']);
const CHAT_CHANNELS = Object.freeze(['main', 'spectators']);
const CHAT_MAX_LENGTH = 500;

const RARITIES = Object.freeze(['common', 'uncommon', 'rare', 'epic', 'legendary']);

/** Характеристики персонажа в порядку з розділу 6 специфікації. */
const CHARACTER_ATTRIBUTES = Object.freeze([
  'profession',
  'biology',
  'health',
  'hobby',
  'skill',
  'trait',
  'phobia',
  'personal_item',
]);

const BIOLOGY_GENDERS = Object.freeze(['male', 'female', 'nonbinary']);
const BIOLOGY_ORIENTATIONS = Object.freeze(['heterosexual', 'homosexual', 'bisexual', 'asexual', 'pansexual']);

const HEALTH_SEVERITIES = Object.freeze(['healthy', 'mild', 'moderate', 'severe', 'critical']);
const PHOBIA_SEVERITIES = Object.freeze(['mild', 'moderate', 'severe']);
const TRAIT_TYPES = Object.freeze(['positive', 'negative', 'neutral']);

const PROFESSION_CATEGORIES = Object.freeze([
  'medicine',
  'engineering',
  'science',
  'agriculture',
  'security',
  'education',
  'arts',
  'service',
  'management',
  'trades',
]);

const SKILL_CATEGORIES = Object.freeze(['survival', 'medical', 'technical', 'combat', 'social', 'intellectual', 'creative']);

const ACTION_CARD_TIMINGS = Object.freeze(['before_vote', 'during_vote', 'after_vote', 'anytime']);

const ACTION_CARD_EFFECT_TYPES = Object.freeze([
  'immunity_once',
  'immunity_conditional',
  'swap_one',
  'swap_two',
  'peek_attribute',
  'exchange_attributes',
  'cancel_vote',
  'double_vote',
  'block_action_card',
  'revote',
  'extra_reveal',
  'steal_vote',
  'protect_ally',
  'sabotage',
  'random_event',
]);

const DISASTER_CATEGORIES = Object.freeze(['natural', 'technological', 'biological', 'military', 'cosmic', 'climate']);

const BUNKER_EVENT_TRIGGERS = Object.freeze(['round_start', 'round_end', 'vote_start', 'vote_end', 'random']);

const GAME_EVENT_TYPES = Object.freeze(['between_rounds', 'special_scenario', 'crisis', 'opportunity']);

/** Типи ефектів подій бункера та ігрових подій (обробники реєструються за цим ключем). */
const EVENT_EFFECT_TYPES = Object.freeze([
  'profession_bonus',
  'skill_bonus',
  'cancel_elimination',
  'extra_vote',
  'double_elimination',
  'voluntary_exit',
  'revote',
  'reveal_attribute_all',
  'shuffle_attribute',
  'timer_modifier',
  'capacity_change',
  'grant_action_card',
  'health_change',
  'announcement',
]);

const SETTING_CATEGORIES = Object.freeze(['timers', 'gameplay', 'voting', 'chat', 'connection']);
const SETTING_VALUE_TYPES = Object.freeze(['integer', 'boolean', 'string', 'enum', 'array']);

const TIE_RULES = Object.freeze(['random', 'revote']);

module.exports = {
  LOCALES,
  DEFAULT_LOCALE,
  USER_ROLES,
  LOBBY_STATUSES,
  GAME_PHASES,
  PLAYER_STATUSES,
  CHAT_MESSAGE_TYPES,
  CHAT_CHANNELS,
  CHAT_MAX_LENGTH,
  RARITIES,
  CHARACTER_ATTRIBUTES,
  BIOLOGY_GENDERS,
  BIOLOGY_ORIENTATIONS,
  HEALTH_SEVERITIES,
  PHOBIA_SEVERITIES,
  TRAIT_TYPES,
  PROFESSION_CATEGORIES,
  SKILL_CATEGORIES,
  ACTION_CARD_TIMINGS,
  ACTION_CARD_EFFECT_TYPES,
  DISASTER_CATEGORIES,
  BUNKER_EVENT_TRIGGERS,
  GAME_EVENT_TYPES,
  EVENT_EFFECT_TYPES,
  SETTING_CATEGORIES,
  SETTING_VALUE_TYPES,
  TIE_RULES,
};

'use strict';

const { DICTIONARY_MODELS } = require('../../models');
const {
  RARITIES,
  PROFESSION_CATEGORIES,
  SKILL_CATEGORIES,
  BIOLOGY_GENDERS,
  BIOLOGY_ORIENTATIONS,
  HEALTH_SEVERITIES,
  PHOBIA_SEVERITIES,
  TRAIT_TYPES,
  ACTION_CARD_EFFECT_TYPES,
  ACTION_CARD_TIMINGS,
  DISASTER_CATEGORIES,
  BUNKER_EVENT_TRIGGERS,
  GAME_EVENT_TYPES,
  EVENT_EFFECT_TYPES,
} = require('../../utils/constants');

/**
 * Опис полів кожного довідника для адмін-API.
 * Один і той самий опис використовується для:
 *  - валідації вхідних даних (validators/admin.js);
 *  - білого списку полів при створенні/оновленні (захист від mass assignment);
 *  - побудови таблиць і форм у адмін-панелі (GET /api/admin/meta).
 *
 * Типи полів:
 *  localized        — три колонки <name>_uk/_en/_de (рядок), maxLength;
 *  localized_text   — три колонки <name>_uk/_en/_de (TEXT);
 *  string, integer, decimal, boolean, enum, json (об'єкт), code_list (масив кодів іншого довідника).
 *
 * labelPrefix — префікс ключів i18n для варіантів enum (наприклад, `attributes.genders`).
 */

const COMMON_FIELDS = Object.freeze([
  { name: 'code', type: 'string', required: true, pattern: '^[a-z0-9_]{2,64}$', maxLength: 64, list: true },
  { name: 'name', type: 'localized', required: true, maxLength: 150, list: true },
  { name: 'description', type: 'localized_text', required: false, maxLength: 5000 },
  { name: 'rarity', type: 'enum', options: RARITIES, labelPrefix: 'rarity', default: 'common', list: true, filter: true },
  { name: 'weight', type: 'integer', min: 0, max: 1000, default: 10, list: true },
  { name: 'is_active', type: 'boolean', default: true, list: true },
]);

const EXTRA_DATA_FIELD = Object.freeze({ name: 'extra_data', type: 'json', default: {} });

const SPECIFIC_FIELDS = Object.freeze({
  professions: [
    { name: 'category', type: 'enum', options: PROFESSION_CATEGORIES, labelPrefix: 'attributes.profession_categories', default: 'service', list: true, filter: true },
    { name: 'usefulness_score', type: 'integer', min: 0, max: 10, default: 5, list: true },
  ],
  biologies: [
    { name: 'gender', type: 'enum', options: BIOLOGY_GENDERS, labelPrefix: 'attributes.genders', required: true, list: true, filter: true },
    { name: 'age_min', type: 'integer', min: 14, max: 100, default: 18, list: true },
    { name: 'age_max', type: 'integer', min: 14, max: 100, default: 60, list: true },
    { name: 'orientation', type: 'enum', options: BIOLOGY_ORIENTATIONS, labelPrefix: 'attributes.orientations', required: true, list: true, filter: true },
  ],
  health: [
    { name: 'severity', type: 'enum', options: HEALTH_SEVERITIES, labelPrefix: 'attributes.health_severities', default: 'mild', list: true, filter: true },
    { name: 'is_contagious', type: 'boolean', default: false, list: true },
  ],
  hobbies: [],
  skills: [
    { name: 'category', type: 'enum', options: SKILL_CATEGORIES, labelPrefix: 'attributes.skill_categories', default: 'survival', list: true, filter: true },
    { name: 'usefulness_score', type: 'integer', min: 0, max: 10, default: 5, list: true },
  ],
  traits: [
    { name: 'trait_type', type: 'enum', options: TRAIT_TYPES, labelPrefix: 'attributes.trait_types', default: 'neutral', list: true, filter: true },
  ],
  phobias: [
    { name: 'trigger', type: 'localized', required: true, maxLength: 255 },
    { name: 'severity', type: 'enum', options: PHOBIA_SEVERITIES, labelPrefix: 'attributes.phobia_severities', default: 'moderate', list: true, filter: true },
  ],
  'personal-items': [],
  'action-cards': [
    { name: 'icon', type: 'string', maxLength: 16, default: '🃏', list: true },
    { name: 'effect_type', type: 'enum', options: ACTION_CARD_EFFECT_TYPES, labelPrefix: 'action_cards.effects', required: true, list: true, filter: true },
    { name: 'timing', type: 'enum', options: ACTION_CARD_TIMINGS, labelPrefix: 'action_cards.timings', default: 'anytime', list: true, filter: true },
    { name: 'effect_data', type: 'json', default: {} },
  ],
  disasters: [
    { name: 'category', type: 'enum', options: DISASTER_CATEGORIES, labelPrefix: 'disasters.categories', default: 'natural', list: true, filter: true },
    { name: 'bunker_capacity', type: 'decimal', min: 0.1, max: 0.9, step: 0.01, default: 0.5, list: true },
    { name: 'duration_months', type: 'integer', min: 1, max: 1200, default: 12, list: true },
    { name: 'required_skills', type: 'code_list', source: 'skills', default: [] },
  ],
  'bunker-events': [
    { name: 'trigger', type: 'enum', options: BUNKER_EVENT_TRIGGERS, labelPrefix: 'events.triggers', default: 'round_start', list: true, filter: true },
    { name: 'effect_type', type: 'enum', options: EVENT_EFFECT_TYPES, labelPrefix: 'events.effects', required: true, list: true, filter: true },
    { name: 'effect_data', type: 'json', default: {} },
  ],
  'game-events': [
    { name: 'event_type', type: 'enum', options: GAME_EVENT_TYPES, labelPrefix: 'events.types', default: 'between_rounds', list: true, filter: true },
    { name: 'effect_type', type: 'enum', options: EVENT_EFFECT_TYPES, labelPrefix: 'events.effects', required: true, list: true, filter: true },
    { name: 'effect_data', type: 'json', default: {} },
  ],
});

/** Розділ адмін-панелі, до якого належить довідник (розділ 11 специфікації). */
const SECTIONS = Object.freeze({
  professions: 'dictionaries',
  biologies: 'dictionaries',
  health: 'dictionaries',
  hobbies: 'dictionaries',
  skills: 'dictionaries',
  traits: 'dictionaries',
  phobias: 'dictionaries',
  'personal-items': 'dictionaries',
  'action-cards': 'action_cards',
  disasters: 'disasters_events',
  'bunker-events': 'disasters_events',
  'game-events': 'disasters_events',
});

const LOCALIZED_TYPES = new Set(['localized', 'localized_text']);

function buildSchema(key) {
  const fields = [...COMMON_FIELDS, ...SPECIFIC_FIELDS[key], EXTRA_DATA_FIELD].map((field) => Object.freeze({ ...field }));
  return Object.freeze({
    key,
    model: DICTIONARY_MODELS[key],
    section: SECTIONS[key],
    labelKey: `admin.dictionaries.${key.replace(/-/g, '_')}`,
    fields: Object.freeze(fields),
    byName: Object.freeze(Object.fromEntries(fields.map((field) => [field.name, field]))),
  });
}

const SCHEMAS = Object.freeze(Object.fromEntries(Object.keys(DICTIONARY_MODELS).map((key) => [key, buildSchema(key)])));

const DICTIONARY_KEYS = Object.freeze(Object.keys(SCHEMAS));

function getSchema(key) {
  return Object.prototype.hasOwnProperty.call(SCHEMAS, key) ? SCHEMAS[key] : null;
}

/** Опис для клієнта (без посилань на моделі). */
function publicSchema(schema) {
  return {
    key: schema.key,
    section: schema.section,
    label_key: schema.labelKey,
    fields: schema.fields.map((field) => ({ ...field, options: field.options ? [...field.options] : undefined })),
  };
}

module.exports = { SCHEMAS, DICTIONARY_KEYS, LOCALIZED_TYPES, getSchema, publicSchema };

'use strict';

const models = require('../models');
const AppError = require('../utils/AppError');
const { CHARACTER_ATTRIBUTES } = require('../utils/constants');
const { weightedPick, weightedPickMany, shuffle } = require('../utils/random');

const { CHARACTER_ATTRIBUTE_MODELS, PlayerCharacter, ActionCard } = models;
const FOREIGN_KEYS = PlayerCharacter.ATTRIBUTE_FOREIGN_KEYS;

async function loadActive(Model, transaction) {
  return Model.findAll({ where: { is_active: true }, transaction });
}

/**
 * Вибирає `count` карток із довідника: спершу без повторів (зважено),
 * а якщо карток менше, ніж гравців, — добирає зважено з повторами.
 */
function pickForPlayers(rows, count) {
  const unique = weightedPickMany(rows, count);
  while (unique.length < count) {
    const extra = weightedPick(rows);
    if (!extra) break;
    unique.push(extra);
  }
  return shuffle(unique);
}

/**
 * Генерує `count` персонажів (розділ 6): по одній картці з кожного довідника
 * (лише is_active, з урахуванням weight). Повертає дані для player_characters.
 */
async function generateCharacters(count, { transaction } = {}) {
  const picksByAttribute = {};
  for (const attribute of CHARACTER_ATTRIBUTES) {
    const rows = await loadActive(CHARACTER_ATTRIBUTE_MODELS[attribute], transaction);
    const picks = pickForPlayers(rows, count);
    if (picks.length < count) throw new AppError(409, 'errors.game_content_missing', { attribute });
    picksByAttribute[attribute] = picks;
  }

  const characters = [];
  for (let i = 0; i < count; i += 1) {
    const character = { snapshot: {}, age: null };
    for (const attribute of CHARACTER_ATTRIBUTES) {
      const card = picksByAttribute[attribute][i];
      character[FOREIGN_KEYS[attribute]] = card.id;
      character.snapshot[attribute] = card.toSnapshot();
      if (attribute === 'biology') character.age = card.rollAge();
    }
    characters.push(character);
  }
  return characters;
}

/**
 * Роздає кожному гравцеві `perPlayer` різних карток дій (зважено, лише is_active).
 * @returns {Array<Array<ActionCard>>}
 */
async function dealActionCards(playerCount, perPlayer, { transaction } = {}) {
  if (perPlayer <= 0) return Array.from({ length: playerCount }, () => []);
  const cards = await loadActive(ActionCard, transaction);
  return Array.from({ length: playerCount }, () => weightedPickMany(cards, perPlayer));
}

/**
 * Характеристики персонажа для відправлення клієнту (усі три мови).
 * @param {object} character PlayerCharacter
 * @param {string[]} attributes які характеристики включити
 */
function characterSnapshot(character, attributes = CHARACTER_ATTRIBUTES) {
  if (!character) return {};
  const snapshot = character.snapshot || {};
  const result = {};
  for (const attribute of attributes) {
    if (!snapshot[attribute]) continue;
    result[attribute] = { ...snapshot[attribute] };
    if (attribute === 'biology' && character.age !== null && character.age !== undefined) {
      result[attribute].age = character.age;
    }
  }
  return result;
}

module.exports = { generateCharacters, dealActionCards, characterSnapshot };

'use strict';

/**
 * Розширений пакет початкових даних (extended-seeds).
 *
 * Записи додаються до базового набору Stage 1 у ../index.js. Коди не перетинаються з базовими,
 * тому сидер (який вставляє лише відсутні за `code` записи) просто доповнить довідники,
 * не чіпаючи вже наявних і відредагованих адміністратором рядків.
 *
 * Обсяг: по 50 записів у кожному з 8 довідників персонажа, 15 катастроф,
 * 15 подій бункера, 14 ігрових подій і 15 карток дій — усе трьома мовами (uk, en, de).
 */
module.exports = {
  professions: require('./professions'),
  biologies: require('./biologies'),
  healthConditions: require('./healthConditions'),
  hobbies: require('./hobbies'),
  skills: require('./skills'),
  traits: require('./traits'),
  phobias: require('./phobias'),
  personalItems: require('./personalItems'),
  actionCards: require('./actionCards'),
  disasters: require('./disasters'),
  bunkerEvents: require('./bunkerEvents'),
  gameEvents: require('./gameEvents'),
};

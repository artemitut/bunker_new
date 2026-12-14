'use strict';

const { sequelize, Sequelize } = require('../config/database');

const definitions = [
  require('./User'),
  require('./Profession'),
  require('./Biology'),
  require('./HealthCondition'),
  require('./Hobby'),
  require('./Skill'),
  require('./Trait'),
  require('./Phobia'),
  require('./PersonalItem'),
  require('./ActionCard'),
  require('./Disaster'),
  require('./BunkerEvent'),
  require('./GameEvent'),
  require('./GameSetting'),
  require('./Lobby'),
  require('./Player'),
  require('./PlayerCharacter'),
  require('./PlayerActionCard'),
  require('./Vote'),
  require('./GameRound'),
  require('./ChatMessage'),
];

const models = {};
for (const define of definitions) {
  const model = define(sequelize);
  models[model.name] = model;
}

for (const model of Object.values(models)) {
  if (typeof model.associate === 'function') model.associate(models);
}

/**
 * Довідники, якими керує адміністратор: ключ маршруту адмінки → модель.
 * Використовується сидером, адмін-API та генератором персонажів.
 */
const DICTIONARY_MODELS = Object.freeze({
  professions: models.Profession,
  biologies: models.Biology,
  health: models.HealthCondition,
  hobbies: models.Hobby,
  skills: models.Skill,
  traits: models.Trait,
  phobias: models.Phobia,
  'personal-items': models.PersonalItem,
  'action-cards': models.ActionCard,
  disasters: models.Disaster,
  'bunker-events': models.BunkerEvent,
  'game-events': models.GameEvent,
});

/** Характеристика персонажа → модель довідника. */
const CHARACTER_ATTRIBUTE_MODELS = Object.freeze({
  profession: models.Profession,
  biology: models.Biology,
  health: models.HealthCondition,
  hobby: models.Hobby,
  skill: models.Skill,
  trait: models.Trait,
  phobia: models.Phobia,
  personal_item: models.PersonalItem,
});

module.exports = {
  sequelize,
  Sequelize,
  ...models,
  models,
  DICTIONARY_MODELS,
  CHARACTER_ATTRIBUTE_MODELS,
};

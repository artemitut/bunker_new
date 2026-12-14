'use strict';

const { Model } = require('sequelize');
const { dictionaryAttributes, applyDictionaryMethods } = require('./helpers');

module.exports = (sequelize) => {
  class PersonalItem extends Model {
    static associate(models) {
      PersonalItem.hasMany(models.PlayerCharacter, { foreignKey: 'personal_item_id', as: 'characters' });
    }
  }

  PersonalItem.init({ ...dictionaryAttributes() }, { sequelize, modelName: 'PersonalItem', tableName: 'personal_items' });

  applyDictionaryMethods(PersonalItem);
  return PersonalItem;
};

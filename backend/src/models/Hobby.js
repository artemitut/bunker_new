'use strict';

const { Model } = require('sequelize');
const { dictionaryAttributes, applyDictionaryMethods } = require('./helpers');

module.exports = (sequelize) => {
  class Hobby extends Model {
    static associate(models) {
      Hobby.hasMany(models.PlayerCharacter, { foreignKey: 'hobby_id', as: 'characters' });
    }
  }

  Hobby.init({ ...dictionaryAttributes() }, { sequelize, modelName: 'Hobby', tableName: 'hobbies' });

  applyDictionaryMethods(Hobby);
  return Hobby;
};

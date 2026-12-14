'use strict';

const { Model, DataTypes } = require('sequelize');
const { dictionaryAttributes, applyDictionaryMethods } = require('./helpers');
const { BIOLOGY_GENDERS, BIOLOGY_ORIENTATIONS } = require('../utils/constants');

module.exports = (sequelize) => {
  class Biology extends Model {
    static associate(models) {
      Biology.hasMany(models.PlayerCharacter, { foreignKey: 'biology_id', as: 'characters' });
    }

    /** Випадковий вік у межах діапазону картки. */
    rollAge(random = Math.random) {
      return this.age_min + Math.floor(random() * (this.age_max - this.age_min + 1));
    }
  }

  Biology.init(
    {
      ...dictionaryAttributes(),
      gender: {
        type: DataTypes.STRING(16),
        allowNull: false,
        validate: { isIn: [BIOLOGY_GENDERS] },
      },
      age_min: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 18,
        validate: { min: 14, max: 100 },
      },
      age_max: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 60,
        validate: { min: 14, max: 100 },
      },
      orientation: {
        type: DataTypes.STRING(16),
        allowNull: false,
        validate: { isIn: [BIOLOGY_ORIENTATIONS] },
      },
    },
    {
      sequelize,
      modelName: 'Biology',
      tableName: 'biologies',
      validate: {
        ageRangeIsValid() {
          if (this.age_min > this.age_max) throw new Error('age_min must not exceed age_max');
        },
      },
    }
  );

  applyDictionaryMethods(Biology, { plainFields: ['gender', 'age_min', 'age_max', 'orientation'] });
  return Biology;
};

'use strict';

const bcrypt = require('bcrypt');
const { Model, DataTypes } = require('sequelize');
const { USER_ROLES, LOCALES, DEFAULT_LOCALE } = require('../utils/constants');

const BCRYPT_ROUNDS = 12;

module.exports = (sequelize) => {
  class User extends Model {
    static associate(models) {
      User.hasMany(models.Lobby, { foreignKey: 'host_id', as: 'hostedLobbies' });
      User.hasMany(models.Player, { foreignKey: 'user_id', as: 'players' });
    }

    static async hashPassword(plain) {
      if (typeof plain !== 'string' || plain.length < 6 || plain.length > 72) {
        throw new Error('Password must be between 6 and 72 characters');
      }
      return bcrypt.hash(plain, BCRYPT_ROUNDS);
    }

    async setPassword(plain) {
      this.password_hash = await User.hashPassword(plain);
    }

    async checkPassword(plain) {
      if (!this.password_hash || typeof plain !== 'string') return false;
      return bcrypt.compare(plain, this.password_hash);
    }

    isAdmin() {
      return this.role === 'admin';
    }

    toPublicJSON() {
      return {
        id: this.id,
        username: this.username,
        email: this.email,
        role: this.role,
        is_guest: this.is_guest,
        avatar_color: this.avatar_color,
        locale: this.locale,
        is_active: this.is_active,
        last_login: this.last_login,
        created_at: this.createdAt || this.created_at || null,
      };
    }

    toJSON() {
      const values = { ...this.get() };
      delete values.password_hash;
      return values;
    }
  }

  User.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      username: {
        type: DataTypes.STRING(32),
        allowNull: false,
        unique: true,
        validate: { is: /^[\p{L}\p{N}_.-]{3,32}$/u },
      },
      email: {
        type: DataTypes.STRING(255),
        allowNull: true,
        unique: true,
        validate: { isEmail: true },
        set(value) {
          this.setDataValue('email', value ? String(value).trim().toLowerCase() : null);
        },
      },
      password_hash: { type: DataTypes.STRING(255), allowNull: true },
      role: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'player',
        validate: { isIn: [USER_ROLES] },
      },
      is_guest: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      avatar_color: {
        type: DataTypes.STRING(7),
        allowNull: false,
        defaultValue: '#4f8cff',
        validate: { is: /^#[0-9a-fA-F]{6}$/ },
      },
      locale: {
        type: DataTypes.STRING(2),
        allowNull: false,
        defaultValue: DEFAULT_LOCALE,
        validate: { isIn: [LOCALES] },
      },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      last_login: { type: DataTypes.DATE, allowNull: true },
    },
    {
      sequelize,
      modelName: 'User',
      tableName: 'users',
      defaultScope: { attributes: { exclude: ['password_hash'] } },
      scopes: { withPassword: { attributes: { include: ['password_hash'] } } },
    }
  );

  return User;
};

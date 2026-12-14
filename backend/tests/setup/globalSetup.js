'use strict';

/**
 * Готує тестову БД один раз перед усіма тестами:
 * 1) створює її, якщо немає (потрібне право CREATEDB; у docker-compose користувач БД — суперкористувач);
 * 2) застосовує міграції (Umzug);
 * 3) запускає ідемпотентний сидер (довідники UK / EN / DE, налаштування, адміністратор).
 */

require('./env');

const path = require('path');
const { Client } = require('pg');

const ROOT = path.resolve(__dirname, '../../..');

async function ensureDatabase() {
  const name = process.env.DB_NAME;
  if (!/^[a-zA-Z0-9_]+$/.test(name)) throw new Error(`Unsafe test database name "${name}"`);
  const client = new Client({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER || 'bunker',
    password: process.env.DB_PASSWORD || '',
    database: process.env.TEST_DB_MAINTENANCE || 'postgres',
  });
  try {
    await client.connect();
  } catch (err) {
    throw new Error(`Cannot connect to PostgreSQL at ${client.host}:${client.port} as ${client.user}: ${err.message}`);
  }
  try {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!rowCount) {
      try {
        await client.query(`CREATE DATABASE "${name}"`);
      } catch (err) {
        throw new Error(
          `Test database "${name}" does not exist and could not be created (${err.message}). `
          + `Create it once, e.g.: CREATE DATABASE "${name}" OWNER "${client.user}";`
        );
      }
    }
  } finally {
    await client.end();
  }
}

module.exports = async function globalSetup() {
  await ensureDatabase();

  const config = require(path.join(ROOT, 'backend/src/config'));
  const logger = require(path.join(ROOT, 'backend/src/utils/logger'));
  const models = require(path.join(ROOT, 'backend/src/models'));
  const { migrateUp } = require(path.join(ROOT, 'database/migrator'));
  const { runSeeds } = require(path.join(ROOT, 'database/seeds'));

  await models.sequelize.authenticate();
  await migrateUp(models.sequelize, logger);
  await runSeeds({ models, config, logger });
  await models.sequelize.close();
};

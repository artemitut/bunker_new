'use strict';

const { Sequelize } = require('sequelize');
const config = require('./index');
const logger = require('../utils/logger');

const sequelize = new Sequelize(config.db.name, config.db.user, config.db.password, {
  host: config.db.host,
  port: config.db.port,
  dialect: 'postgres',
  logging: config.db.logging ? (sql) => logger.debug(sql) : false,
  pool: {
    max: config.db.poolMax,
    min: 0,
    acquire: 30000,
    idle: 10000,
  },
  dialectOptions: config.db.ssl ? { ssl: { require: true, rejectUnauthorized: false } } : {},
  define: {
    underscored: true,
    timestamps: true,
    freezeTableName: true,
  },
  timezone: '+00:00',
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Очікує готовності PostgreSQL (корисно під час одночасного старту контейнерів).
 */
async function connectWithRetry({
  retries = config.db.connectRetries,
  delayMs = config.db.connectRetryDelayMs,
} = {}) {
  let attempt = 0;
  for (;;) {
    attempt += 1;
    try {
      await sequelize.authenticate();
      logger.info(`Database connected (${config.db.host}:${config.db.port}/${config.db.name})`);
      return sequelize;
    } catch (err) {
      if (attempt >= retries) {
        logger.error(`Database connection failed after ${attempt} attempts: ${err.message}`);
        throw err;
      }
      logger.warn(`Database not ready (attempt ${attempt}/${retries}): ${err.message}`);
      await sleep(delayMs);
    }
  }
}

async function checkDatabase() {
  const started = Date.now();
  await sequelize.query('SELECT 1');
  return { ok: true, latencyMs: Date.now() - started };
}

module.exports = { sequelize, Sequelize, connectWithRetry, checkDatabase };

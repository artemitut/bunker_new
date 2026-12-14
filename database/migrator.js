'use strict';

const path = require('path');
const { Umzug, SequelizeStorage } = require('umzug');
const { Sequelize } = require('sequelize');

/** Ключ advisory-блокування, щоб кілька екземплярів backend не мігрували одночасно. */
const MIGRATION_LOCK_KEY = 482910373;

function createMigrator(sequelize, logger) {
  return new Umzug({
    migrations: {
      glob: ['migrations/*.js', { cwd: __dirname }],
      resolve: ({ name, path: filePath, context }) => {
        const migration = require(filePath);
        return {
          name,
          up: async () => migration.up({ context }),
          down: async () => migration.down({ context }),
        };
      },
    },
    context: { queryInterface: sequelize.getQueryInterface(), Sequelize },
    storage: new SequelizeStorage({ sequelize, tableName: 'schema_migrations' }),
    logger: {
      info: (event) => logger.info(`Migration: ${event.event} ${event.name || ''}`.trim()),
      warn: (event) => logger.warn(`Migration: ${JSON.stringify(event)}`),
      error: (event) => logger.error(`Migration: ${JSON.stringify(event)}`),
      debug: (event) => logger.debug(`Migration: ${JSON.stringify(event)}`),
    },
  });
}

/**
 * Виконує дію з міграціями під advisory-блокуванням PostgreSQL.
 * Блокування живе в окремій транзакції, а міграції — у власних транзакціях.
 */
async function withMigrationLock(sequelize, action) {
  const lockTx = await sequelize.transaction();
  try {
    await sequelize.query('SELECT pg_advisory_xact_lock(:key)', {
      replacements: { key: MIGRATION_LOCK_KEY },
      transaction: lockTx,
    });
    const result = await action();
    await lockTx.commit();
    return result;
  } catch (err) {
    await lockTx.rollback();
    throw err;
  }
}

async function migrateUp(sequelize, logger) {
  const migrator = createMigrator(sequelize, logger);
  return withMigrationLock(sequelize, async () => {
    const applied = await migrator.up();
    logger.info(applied.length ? `Applied ${applied.length} migration(s)` : 'Database schema is up to date');
    return applied;
  });
}

async function migrateDown(sequelize, logger) {
  const migrator = createMigrator(sequelize, logger);
  return withMigrationLock(sequelize, () => migrator.down());
}

async function migrationStatus(sequelize, logger) {
  const migrator = createMigrator(sequelize, logger);
  const [executed, pending] = await Promise.all([migrator.executed(), migrator.pending()]);
  return { executed: executed.map((m) => m.name), pending: pending.map((m) => m.name) };
}

module.exports = { createMigrator, migrateUp, migrateDown, migrationStatus, MIGRATION_LOCK_KEY };

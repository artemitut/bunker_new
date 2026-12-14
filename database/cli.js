#!/usr/bin/env node
'use strict';

/**
 * Керування БД із командного рядка:
 *   node database/cli.js migrate | undo | status | seed | setup | check
 */

const path = require('path');

const BACKEND = path.resolve(__dirname, '../backend/src');
const config = require(path.join(BACKEND, 'config'));
const logger = require(path.join(BACKEND, 'utils/logger'));
const models = require(path.join(BACKEND, 'models'));
const { connectWithRetry } = require(path.join(BACKEND, 'config/database'));
const { migrateUp, migrateDown, migrationStatus } = require('./migrator');
const { runSeeds, validateSeedData, validateSeedModels } = require('./seeds');

const COMMANDS = ['migrate', 'undo', 'status', 'seed', 'setup', 'check'];

async function main() {
  const command = process.argv[2];
  if (!COMMANDS.includes(command)) {
    process.stderr.write(`Usage: node database/cli.js <${COMMANDS.join('|')}>\n`);
    process.exitCode = 1;
    return;
  }

  if (command === 'check') {
    const problems = [...validateSeedData(models), ...(await validateSeedModels(models))];
    if (problems.length) {
      logger.error(`Seed data has ${problems.length} problem(s):\n - ${problems.join('\n - ')}`);
      process.exitCode = 1;
    } else {
      logger.info('Seed data is valid: all records have UK / EN / DE texts and correct references');
    }
    return;
  }

  const { sequelize } = models;
  await connectWithRetry();
  try {
    switch (command) {
      case 'migrate':
        await migrateUp(sequelize, logger);
        break;
      case 'undo':
        await migrateDown(sequelize, logger);
        break;
      case 'status': {
        const status = await migrationStatus(sequelize, logger);
        logger.info(`Executed: ${status.executed.join(', ') || '—'}`);
        logger.info(`Pending: ${status.pending.join(', ') || '—'}`);
        break;
      }
      case 'seed':
        await runSeeds({ models, config, logger });
        break;
      case 'setup':
        await migrateUp(sequelize, logger);
        await runSeeds({ models, config, logger });
        break;
      default:
        break;
    }
  } finally {
    await sequelize.close();
  }
}

main().catch((err) => {
  logger.error(err.stack || err.message);
  process.exit(1);
});

'use strict';

const http = require('http');
const path = require('path');
const config = require('./config');
const logger = require('./utils/logger');
const models = require('./models');
const { connectWithRetry } = require('./config/database');
const { createApp } = require('./app');
const { initSocket } = require('./socket');
const presenceService = require('./services/presenceService');
const timerService = require('./services/game/timerService');
const realtime = require('./socket/realtime');
const { migrateUp } = require(path.resolve(__dirname, '../../database/migrator'));
const { runSeeds } = require(path.resolve(__dirname, '../../database/seeds'));

const SHUTDOWN_TIMEOUT_MS = 10000;

async function start() {
  const warnings = config.validate();
  warnings.forEach((warning) => logger.warn(`Config: ${warning}`));

  await connectWithRetry();

  if (config.startup.runMigrations) await migrateUp(models.sequelize, logger);
  if (config.startup.runSeeds) await runSeeds({ models, config, logger });

  // Після рестарту: старі з'єднання недійсні, тайм-аути відключення відновлюються з БД
  await presenceService.restoreAfterRestart();
  await timerService.restoreAfterRestart();

  const app = createApp();
  const server = http.createServer(app);
  const io = initSocket(server);

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, () => {
      server.off('error', reject);
      resolve();
    });
  });
  logger.info(`Bunker backend listening on port ${config.port} (${config.env})`);

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`${signal} received, shutting down gracefully`);

    const forceExit = setTimeout(() => {
      logger.error('Graceful shutdown timed out, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    presenceService.clearAll();
    timerService.clearAll();
    realtime.setShuttingDown();
    // io.close() закриває і всі з'єднання Socket.IO, і HTTP-сервер
    io.close(async () => {
      try {
        await models.sequelize.close();
        logger.info('Shutdown complete');
        process.exit(0);
      } catch (err) {
        logger.error(`Error during shutdown: ${err.message}`);
        process.exit(1);
      }
    });
    server.closeIdleConnections();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  return server;
}

process.on('unhandledRejection', (reason) => {
  logger.error(`Unhandled rejection: ${reason instanceof Error ? reason.stack : reason}`);
});
process.on('uncaughtException', (err) => {
  logger.error(`Uncaught exception: ${err.stack || err.message}`);
  process.exit(1);
});

if (require.main === module) {
  start().catch((err) => {
    logger.error(`Startup failed: ${err.stack || err.message}`);
    process.exit(1);
  });
}

module.exports = { start };

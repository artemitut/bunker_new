'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const config = require('./config');
const requestLogger = require('./middleware/requestLogger');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const apiRouter = require('./routes');

function buildCorsOptions() {
  if (!config.corsOrigin || config.corsOrigin === '*') {
    return { origin: true, credentials: true };
  }
  const allowed = config.corsOrigin.split(',').map((origin) => origin.trim()).filter(Boolean);
  return {
    origin(origin, callback) {
      // Запити без Origin (curl, healthcheck, той самий домен через Nginx) дозволені
      if (!origin || allowed.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
  };
}

function createApp() {
  const app = express();

  // За Nginx: коректні req.ip / req.protocol з X-Forwarded-*
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
  app.use(cors(buildCorsOptions()));
  app.use(express.json({ limit: '100kb' }));
  app.use(requestLogger);

  app.use('/api', apiRouter);
  app.use('/api', notFoundHandler);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };

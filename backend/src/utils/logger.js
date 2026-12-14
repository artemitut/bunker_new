'use strict';

const fs = require('fs');
const winston = require('winston');
const config = require('../config');

const transports = [
  new winston.transports.Console({
    format: config.isProduction
      ? winston.format.combine(winston.format.timestamp(), winston.format.json())
      : winston.format.combine(
          winston.format.colorize(),
          winston.format.timestamp({ format: 'HH:mm:ss' }),
          winston.format.printf(({ timestamp, level, message, ...meta }) => {
            const rest = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
            return `${timestamp} ${level}: ${message}${rest}`;
          })
        ),
  }),
];

if (!config.isTest) {
  try {
    fs.mkdirSync(config.logDir, { recursive: true });
    transports.push(
      new winston.transports.File({
        filename: `${config.logDir}/error.log`,
        level: 'error',
        maxsize: 10 * 1024 * 1024,
        maxFiles: 5,
      }),
      new winston.transports.File({
        filename: `${config.logDir}/combined.log`,
        maxsize: 20 * 1024 * 1024,
        maxFiles: 5,
      })
    );
  } catch (err) {
    // Каталог логів недоступний (наприклад, файлова система лише для читання) — пишемо лише в консоль
    process.stderr.write(`Logger: file logging disabled (${err.message})\n`);
  }
}

const logger = winston.createLogger({
  level: config.logLevel,
  format: winston.format.combine(
    winston.format.errors({ stack: true }),
    winston.format.splat(),
    winston.format.json()
  ),
  defaultMeta: { service: 'bunker-backend' },
  transports,
});

module.exports = logger;

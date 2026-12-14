'use strict';

const path = require('path');

require('dotenv').config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

const SUPPORTED_LOCALES = Object.freeze(['uk', 'en', 'de']);
const DEFAULT_LOCALE = 'uk';

const INSECURE_DEFAULTS = new Set([
  'change_this_admin_password',
  'change_this_db_password',
  'change_this_to_a_long_random_secret_at_least_32_chars',
  'admin',
  'password',
  'changeme',
  'change_me',
]);

function str(name, fallback) {
  const value = process.env[name];
  if (value === undefined || value === '') return fallback;
  return value;
}

function int(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) {
    throw new Error(`Environment variable ${name} must be an integer, got "${raw}"`);
  }
  return parsed;
}

function bool(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).toLowerCase());
}

const env = str('NODE_ENV', 'development');
const isProduction = env === 'production';

const config = {
  env,
  isProduction,
  isTest: env === 'test',
  port: int('PORT', 3000),
  logLevel: str('LOG_LEVEL', isProduction ? 'info' : 'debug'),
  logDir: str('LOG_DIR', path.resolve(__dirname, '../../../logs')),
  corsOrigin: str('CORS_ORIGIN', isProduction ? '' : '*'),

  db: {
    host: str('DB_HOST', 'localhost'),
    port: int('DB_PORT', 5432),
    name: str('DB_NAME', 'bunker'),
    user: str('DB_USER', 'bunker'),
    password: str('DB_PASSWORD', ''),
    ssl: bool('DB_SSL', false),
    poolMax: int('DB_POOL_MAX', 20),
    logging: bool('DB_LOGGING', false),
    connectRetries: int('DB_CONNECT_RETRIES', 30),
    connectRetryDelayMs: int('DB_CONNECT_RETRY_DELAY_MS', 2000),
  },

  jwt: {
    secret: str('JWT_SECRET', isProduction ? '' : 'dev_only_insecure_jwt_secret_change_me_please'),
    expiresIn: str('JWT_EXPIRES_IN', '7d'),
  },

  admin: {
    username: str('ADMIN_USERNAME', 'admin'),
    password: str('ADMIN_PASSWORD', ''),
    email: str('ADMIN_EMAIL', ''),
  },

  rateLimit: {
    windowMs: int('RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000),
    apiMax: int('RATE_LIMIT_API_MAX', 600),
    authMax: int('RATE_LIMIT_AUTH_MAX', 20),
    guestMax: int('RATE_LIMIT_GUEST_MAX', 30),
    socketEventsPer10s: int('RATE_LIMIT_SOCKET_EVENTS_PER_10S', 40),
  },

  startup: {
    runMigrations: bool('RUN_MIGRATIONS_ON_START', true),
    runSeeds: bool('RUN_SEEDS_ON_START', true),
  },

  locales: SUPPORTED_LOCALES,
  defaultLocale: DEFAULT_LOCALE,
};

/**
 * Перевіряє конфігурацію. У production небезпечні значення за замовчуванням заборонені.
 * Повертає масив попереджень (для development) або кидає помилку (production).
 */
function validateConfig(cfg = config) {
  const problems = [];

  if (!cfg.db.password) problems.push('DB_PASSWORD is not set');
  if (!cfg.jwt.secret || cfg.jwt.secret.length < 32) {
    problems.push('JWT_SECRET must be at least 32 characters long');
  }
  if (INSECURE_DEFAULTS.has(cfg.jwt.secret)) problems.push('JWT_SECRET uses an insecure default value');
  if (!cfg.admin.password) problems.push('ADMIN_PASSWORD is not set');
  if (cfg.admin.password && cfg.admin.password.length < 8) {
    problems.push('ADMIN_PASSWORD must be at least 8 characters long');
  }
  if (INSECURE_DEFAULTS.has(cfg.admin.password)) problems.push('ADMIN_PASSWORD uses an insecure default value');
  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(cfg.admin.username)) {
    problems.push('ADMIN_USERNAME must be 3-32 characters: letters, digits, "_", "." or "-"');
  }
  if (cfg.isProduction && (!cfg.corsOrigin || cfg.corsOrigin === '*')) {
    problems.push('CORS_ORIGIN must be set to the site domain in production');
  }

  if (cfg.isProduction && problems.length > 0) {
    throw new Error(`Invalid production configuration:\n - ${problems.join('\n - ')}`);
  }
  return problems;
}

config.validate = validateConfig;

module.exports = config;

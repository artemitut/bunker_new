'use strict';

/**
 * Змінні середовища для тестів. Виконується до завантаження коду бекенду
 * (Jest setupFiles і globalSetup), тож config/index.js бачить уже тестові значення.
 *
 * - Базові значення беруться з кореневого .env (DB_HOST, DB_USER, DB_PASSWORD…).
 * - БД: TEST_DB_NAME або `${DB_NAME}_test` — робоча БД ніколи не використовується.
 * - Ліміти запитів підняті, щоб тести не впиралися в rate limiting.
 */

const path = require('path');

require('dotenv').config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

process.env.NODE_ENV = 'test';

const baseName = process.env.DB_NAME || 'bunker';
process.env.DB_NAME = process.env.TEST_DB_NAME || (baseName.endsWith('_test') ? baseName : `${baseName}_test`);

process.env.LOG_LEVEL = process.env.TEST_LOG_LEVEL || 'error';
process.env.DB_LOGGING = 'false';
process.env.DB_CONNECT_RETRIES = process.env.DB_CONNECT_RETRIES || '3';
process.env.DB_CONNECT_RETRY_DELAY_MS = process.env.DB_CONNECT_RETRY_DELAY_MS || '1000';

process.env.RATE_LIMIT_API_MAX = '100000';
process.env.RATE_LIMIT_AUTH_MAX = '100000';
process.env.RATE_LIMIT_GUEST_MAX = '100000';
process.env.RATE_LIMIT_SOCKET_EVENTS_PER_10S = '100000';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  process.env.JWT_SECRET = 'jest_only_secret_value_that_is_long_enough_0123456789';
}
if (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 8) {
  process.env.ADMIN_PASSWORD = 'JestAdmin!2026';
}

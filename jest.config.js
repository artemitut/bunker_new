'use strict';

/**
 * Jest: інтеграційні тести бекенду (backend/tests).
 * Тести працюють з окремою тестовою БД PostgreSQL (DB_NAME + "_test" або TEST_DB_NAME),
 * яку globalSetup створює (якщо її немає), мігрує й заповнює сидами.
 */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/backend/tests'],
  testMatch: ['**/*.test.js'],
  setupFiles: ['<rootDir>/backend/tests/setup/env.js'],
  globalSetup: '<rootDir>/backend/tests/setup/globalSetup.js',
  testTimeout: 30000,
  maxWorkers: 1,
  verbose: true,
};

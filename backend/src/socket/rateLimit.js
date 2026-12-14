'use strict';

/**
 * Простий ліміт подій на одне з'єднання (ковзне вікно).
 */
function createSocketLimiter(maxEvents, windowMs = 10000) {
  const stamps = [];
  return {
    take() {
      const now = Date.now();
      while (stamps.length && now - stamps[0] > windowMs) stamps.shift();
      if (stamps.length >= maxEvents) return false;
      stamps.push(now);
      return true;
    },
  };
}

module.exports = { createSocketLimiter };

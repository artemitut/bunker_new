'use strict';

/**
 * Місткість бункера.
 * - Рахуються лише учасники гри (без ведучого в режимі «з ведучим»).
 * - Масштаб: половина гравців, округлення вниз; жорсткий мінімум — 2 місця:
 *   4–5 гравців → 2, 6–7 → 3, 8–9 → 4, 10–11 → 5, …, 16 → 8.
 * - Кількість раундів = гравці − місткість (по одному виключенню за раунд), тож при 4–16 гравцях
 *   завжди є щонайменше 2 раунди, а гра завершується, коли живих ≤ місткості.
 */
const MIN_BUNKER_CAPACITY = 2;

function bunkerCapacity(playersCount) {
  const count = Math.max(0, Math.floor(Number(playersCount) || 0));
  return Math.max(MIN_BUNKER_CAPACITY, Math.floor(count / 2));
}

/**
 * Обмеження місткості після подій / карток: не менше MIN_BUNKER_CAPACITY (або більшого min)
 * і не більше max (якщо задано).
 */
function clampCapacity(value, { min = MIN_BUNKER_CAPACITY, max = Infinity } = {}) {
  const floor = Math.max(MIN_BUNKER_CAPACITY, Math.floor(Number(min) || MIN_BUNKER_CAPACITY));
  const ceiling = Math.max(floor, Number.isFinite(Number(max)) ? Math.floor(Number(max)) : Infinity);
  const numeric = Math.floor(Number(value));
  return Math.min(ceiling, Math.max(floor, Number.isFinite(numeric) ? numeric : floor));
}

module.exports = { MIN_BUNKER_CAPACITY, bunkerCapacity, clampCapacity };

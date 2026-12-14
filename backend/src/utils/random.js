'use strict';

const crypto = require('crypto');

/** Криптостійке випадкове число в [0, 1). */
function random() {
  return crypto.randomInt(0, 2 ** 47) / 2 ** 47;
}

function randomInt(min, max) {
  return crypto.randomInt(min, max + 1);
}

/**
 * Зважений випадковий вибір. Елементи з weight <= 0 ніколи не обираються.
 * @returns {*} елемент або null, якщо вибирати нема з чого
 */
function weightedPick(items, getWeight = (item) => item.weight) {
  const candidates = items.filter((item) => Number(getWeight(item)) > 0);
  const total = candidates.reduce((sum, item) => sum + Number(getWeight(item)), 0);
  if (total <= 0) return null;
  let roll = random() * total;
  for (const item of candidates) {
    roll -= Number(getWeight(item));
    if (roll < 0) return item;
  }
  return candidates[candidates.length - 1];
}

/**
 * Зважений вибір `count` різних елементів (без повторів, поки вистачає елементів).
 */
function weightedPickMany(items, count, getWeight = (item) => item.weight) {
  const pool = items.filter((item) => Number(getWeight(item)) > 0);
  const picked = [];
  while (picked.length < count && pool.length > 0) {
    const item = weightedPick(pool, getWeight);
    picked.push(item);
    pool.splice(pool.indexOf(item), 1);
  }
  return picked;
}

function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

module.exports = { random, randomInt, weightedPick, weightedPickMany, shuffle };

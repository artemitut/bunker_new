'use strict';

const models = require('../../models');
const { CHARACTER_ATTRIBUTES, HEALTH_SEVERITIES } = require('../../utils/constants');
const { weightedPick, shuffle } = require('../../utils/random');
const { characterSnapshot } = require('../characterService');

const { CHARACTER_ATTRIBUTE_MODELS, PlayerCharacter, HealthCondition } = models;
const FOREIGN_KEYS = PlayerCharacter.ATTRIBUTE_FOREIGN_KEYS;

function isAttribute(value) {
  return CHARACTER_ATTRIBUTES.includes(value);
}

function revealedOf(player) {
  return Array.isArray(player.revealed_attributes) ? player.revealed_attributes : [];
}

function hiddenOf(player) {
  const revealed = revealedOf(player);
  return CHARACTER_ATTRIBUTES.filter((attribute) => !revealed.includes(attribute));
}

/**
 * Текст значення характеристики трьома мовами для параметрів чату ({ uk, en, de }).
 * Для біології додається вік.
 */
function valueText(character, attribute) {
  const snapshot = characterSnapshot(character, [attribute])[attribute];
  if (!snapshot) return { uk: '', en: '', de: '' };
  const suffix = attribute === 'biology' && snapshot.age ? `, ${snapshot.age}` : '';
  return {
    uk: `${snapshot.name_uk || ''}${suffix}`,
    en: `${snapshot.name_en || ''}${suffix}`,
    de: `${snapshot.name_de || ''}${suffix}`,
  };
}

async function setCard(ctx, character, attribute, card) {
  character[FOREIGN_KEYS[attribute]] = card.id;
  character.snapshot = { ...(character.snapshot || {}), [attribute]: card.toSnapshot() };
  if (attribute === 'biology') character.age = card.rollAge();
  character.changed('snapshot', true);
  await character.save({ transaction: ctx.transaction });
}

/**
 * Замінює характеристику гравця новою випадковою картою (зважено, лише is_active),
 * намагаючись не повторювати карти інших живих гравців.
 * @param {(card) => boolean} [filter] додатковий фільтр кандидатів
 */
async function rerollAttribute(ctx, player, attribute, filter = null) {
  const character = ctx.character(player.id);
  if (!character) return null;
  const currentCode = character.snapshot && character.snapshot[attribute] && character.snapshot[attribute].code;
  const usedCodes = new Set(
    ctx.alive()
      .map((p) => ctx.character(p.id))
      .filter(Boolean)
      .map((c) => c.snapshot && c.snapshot[attribute] && c.snapshot[attribute].code)
  );
  const rows = await CHARACTER_ATTRIBUTE_MODELS[attribute].findAll({
    where: { is_active: true },
    transaction: ctx.transaction,
  });
  const base = rows.filter((row) => row.code !== currentCode && (!filter || filter(row)));
  const fresh = base.filter((row) => !usedCodes.has(row.code));
  const card = weightedPick(fresh.length ? fresh : base);
  if (!card) return null;
  await setCard(ctx, character, attribute, card);
  return card;
}

/** Обмін характеристикою між двома гравцями (разом із віком для біології). */
async function swapAttribute(ctx, playerA, playerB, attribute) {
  const a = ctx.character(playerA.id);
  const b = ctx.character(playerB.id);
  if (!a || !b) return false;
  const fk = FOREIGN_KEYS[attribute];
  const snapA = (a.snapshot || {})[attribute];
  const snapB = (b.snapshot || {})[attribute];
  [a[fk], b[fk]] = [b[fk], a[fk]];
  a.snapshot = { ...a.snapshot, [attribute]: snapB };
  b.snapshot = { ...b.snapshot, [attribute]: snapA };
  if (attribute === 'biology') [a.age, b.age] = [b.age, a.age];
  a.changed('snapshot', true);
  b.changed('snapshot', true);
  await a.save({ transaction: ctx.transaction });
  await b.save({ transaction: ctx.transaction });
  return true;
}

/**
 * Числовий вік персонажа. Основне джерело — структуроване поле player_characters.age
 * (випадкове значення в межах age_min..age_max біології). Для старих або змінених вручну записів
 * без нього вік шукається як число 1–120 у назві біології будь-якою мовою
 * (напр. «Жінка, бісексуальна, 23», «Woman, bisexual, 23», «Frau, bisexuell, 23»).
 * @returns {number|null}
 */
function ageOf(character) {
  if (!character) return null;
  const direct = Number(character.age);
  if (character.age !== null && character.age !== undefined && Number.isFinite(direct) && direct > 0) return Math.floor(direct);
  const biology = (character.snapshot || {}).biology || {};
  for (const key of ['name_uk', 'name_en', 'name_de', 'name']) {
    const text = typeof biology[key] === 'string' ? biology[key] : '';
    const matches = text.match(/\d{1,3}/g) || [];
    for (const match of matches.reverse()) {
      const value = Number(match);
      if (value >= 1 && value <= 120) return value;
    }
  }
  return null;
}

function severityIndex(severity) {
  const index = HEALTH_SEVERITIES.indexOf(severity);
  return index === -1 ? 0 : index;
}

/**
 * Зміна здоров'я (події): worsen — на `steps` ступенів тяжкості гірше,
 * heal — здоров'я з тяжкістю `set_severity`, infect — заразна хвороба.
 */
async function changeHealth(ctx, player, { change = 'worsen', steps = 1, set_severity: setSeverity = 'healthy' } = {}) {
  const character = ctx.character(player.id);
  if (!character) return null;
  const current = (character.snapshot || {}).health || {};
  const currentIndex = severityIndex(current.severity);
  let filter;
  if (change === 'heal') {
    filter = (row) => row.severity === setSeverity;
  } else if (change === 'infect') {
    filter = (row) => row.is_contagious;
  } else {
    const targetIndex = Math.min(currentIndex + Math.max(1, Number(steps) || 1), HEALTH_SEVERITIES.length - 1);
    filter = (row) => severityIndex(row.severity) === targetIndex;
  }
  let card = await rerollAttribute(ctx, player, 'health', filter);
  if (!card && change === 'worsen') {
    // Немає карти рівно потрібної тяжкості — беремо будь-яку гіршу за поточну
    card = await rerollAttribute(ctx, player, 'health', (row) => severityIndex(row.severity) > currentIndex);
  }
  return card;
}

async function anyContagious(ctx) {
  return ctx.alive().some((p) => {
    const c = ctx.character(p.id);
    return c && c.snapshot && c.snapshot.health && c.snapshot.health.is_contagious;
  });
}

function pickRandom(list, count = 1) {
  return shuffle(list).slice(0, count);
}

module.exports = {
  isAttribute,
  revealedOf,
  hiddenOf,
  valueText,
  rerollAttribute,
  swapAttribute,
  changeHealth,
  anyContagious,
  pickRandom,
  ageOf,
  severityIndex,
  HealthCondition,
};

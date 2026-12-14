'use strict';

/**
 * Компактний запис тексту трьома мовами: L('Українська', 'English', 'Deutsch').
 * Сидер розгортає такі поля в колонки `<field>_uk`, `<field>_en`, `<field>_de`.
 */
const LOCALIZED = Symbol.for('bunker.localized');

function L(uk, en, de) {
  const value = { uk, en, de };
  Object.defineProperty(value, LOCALIZED, { value: true, enumerable: false });
  return Object.freeze(value);
}

function isLocalized(value) {
  return Boolean(value && typeof value === 'object' && value[LOCALIZED] === true);
}

module.exports = { L, isLocalized };

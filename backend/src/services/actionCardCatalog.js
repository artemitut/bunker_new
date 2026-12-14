'use strict';

const { ActionCard } = require('../models');
const { LOCALES, ACTION_CARD_TIMINGS } = require('../utils/constants');

/**
 * Довідник усіх активних карток дій (GET /api/game/action-cards).
 * Віддає лише загальні дані з таблиці action_cards — жодної інформації про те,
 * які картки на руках у гравців у будь-якій партії.
 */

const TIMING_ORDER = ACTION_CARD_TIMINGS;

function localized(card, field) {
  const result = {};
  for (const locale of LOCALES) result[locale] = card[`${field}_${locale}`] || '';
  return result;
}

/** Вимоги до цілі та характеристик у вигляді, зручному для UI. */
function targetInfo(card) {
  const data = card.effect_data || {};
  const conditionTexts = LOCALES.every((locale) => typeof data[`condition_${locale}`] === 'string')
    ? Object.fromEntries(LOCALES.map((locale) => [locale, data[`condition_${locale}`]]))
    : null;
  const target = data.scope === 'all_other_players' ? 'all_other_players' : (data.target || 'none');
  const attributeMode = (() => {
    if (card.effect_type === 'extra_reveal' && data.random_attribute) return 'random';
    if (Array.isArray(data.allowed_attributes) && data.allowed_attributes.length) return 'allowed';
    if (data.attribute_choice === false) return 'random';
    if (['swap_one', 'swap_two', 'peek_attribute', 'exchange_attributes', 'extra_reveal'].includes(card.effect_type)) return 'choice';
    return 'none';
  })();
  return {
    target,
    requires_second_target: Boolean(data.requires_second_target),
    allow_self: Boolean(data.allow_self),
    attribute: attributeMode,
    attribute_count: attributeMode === 'none' ? 0 : Math.max(1, Number(data.count) || (card.effect_type === 'swap_two' ? 2 : 1)),
    allowed_attributes: Array.isArray(data.allowed_attributes) ? data.allowed_attributes : null,
    excluded_attributes: Array.isArray(data.excluded_attributes) ? data.excluded_attributes : [],
    revealed_only: Boolean(data.revealed_only),
    hidden_only: Boolean(data.hidden_only),
    blind: Boolean(data.blind),
    visible_to: data.visible_to || null,
    multiplier: data.multiplier ? Number(data.multiplier) : null,
    duration_votes: data.duration_votes ? Number(data.duration_votes) : null,
    duration_rounds: data.duration_rounds ? Number(data.duration_rounds) : null,
    condition: conditionTexts,
  };
}

async function listActionCards() {
  const cards = await ActionCard.findAll({ where: { is_active: true }, order: [['id', 'ASC']] });
  const items = cards
    .map((card) => ({
      id: card.id,
      code: card.code,
      name: localized(card, 'name'),
      description: localized(card, 'description'),
      rarity: card.rarity,
      timing: card.timing,
      effect_type: card.effect_type,
      icon: card.icon || null,
      ...targetInfo(card),
    }))
    .sort((a, b) => TIMING_ORDER.indexOf(a.timing) - TIMING_ORDER.indexOf(b.timing) || a.id - b.id);
  return { items, timings: TIMING_ORDER, total: items.length };
}

module.exports = { listActionCards, targetInfo, TIMING_ORDER };

'use strict';

const AppError = require('../../utils/AppError');
const { CHARACTER_ATTRIBUTES } = require('../../utils/constants');
const { characterSnapshot } = require('../characterService');
const { revealedOf, valueText, isAttribute, pickRandom } = require('./attributes');

/**
 * Рекомендований порядок розкриття з налаштувань (attribute_reveal_order).
 * Він лише підказка: гравець може відкрити будь-яку ще закриту характеристику в довільному порядку,
 * а за цим порядком сервер відкриває характеристику автоматично, якщо гравець не встиг.
 */
function revealOrder(ctx) {
  const order = Array.isArray(ctx.gs.reveal_order) && ctx.gs.reveal_order.length
    ? ctx.gs.reveal_order.filter(isAttribute)
    : [...CHARACTER_ATTRIBUTES];
  const rest = CHARACTER_ATTRIBUTES.filter((attribute) => !order.includes(attribute));
  return [...new Set([...order, ...rest])];
}

/** Ще закриті характеристики гравця (у рекомендованому порядку). */
function hiddenAttributes(ctx, player) {
  const revealed = revealedOf(player);
  return revealOrder(ctx).filter((attribute) => !revealed.includes(attribute));
}

/** Підказка «що відкрити далі» (перша закрита за рекомендованим порядком) або null. */
function nextReveal(ctx, player) {
  return hiddenAttributes(ctx, player)[0] || null;
}

function roundReveals(ctx) {
  ctx.gs.round_reveals = ctx.gs.round_reveals || {};
  ctx.gs.round_reveals[ctx.round] = ctx.gs.round_reveals[ctx.round] || {};
  return ctx.gs.round_reveals[ctx.round];
}

/**
 * Скільки характеристик гравець відкрив сам (або автоматично за таймером) у поточному раунді.
 * Примусові розкриття карток дій і подій (mode: forced) сюди не входять.
 */
function revealsThisRound(ctx, player) {
  const map = (ctx.gs.round_reveals || {})[ctx.round] || {};
  return Array.isArray(map[player.id]) ? map[player.id].length : 0;
}

/** Чи активоване в поточному раунді додаткове відкриття (голосуванням гравців). */
function extraRevealActive(ctx) {
  return Number(ctx.gs.extra_reveal_round) === Number(ctx.round);
}

/** Ліміт добровільних розкриттів за раунд: 1, або 2 після успішного голосування за додаткове відкриття. */
function revealLimit(ctx) {
  return extraRevealActive(ctx) ? 2 : 1;
}

/**
 * Обов'язкова норма розкриттів гравця в поточному раунді (requiredRevealsThisRound):
 * ліміт раунду (1, або 2 після голосування за додаткове відкриття), але не більше, ніж гравець
 * ще фізично може відкрити (уже відкрите в раунді + закриті картки).
 */
function requiredReveals(ctx, player) {
  return Math.min(revealLimit(ctx), revealsThisRound(ctx, player) + hiddenAttributes(ctx, player).length);
}

/** Скільки обов'язкових розкриттів гравцю ще бракує в цьому раунді. */
function missingReveals(ctx, player) {
  return Math.max(0, requiredReveals(ctx, player) - revealsThisRound(ctx, player));
}

/** Обов'язкову норму раунду виконано (на 1-му розкритті для ліміту 1, на 2-му — для ліміту 2). */
function revealedThisRound(ctx, player) {
  return missingReveals(ctx, player) === 0;
}

/** Чи може гравець відкрити ще одну характеристику в цьому раунді. */
function canReveal(ctx, player) {
  return revealsThisRound(ctx, player) < revealLimit(ctx) && hiddenAttributes(ctx, player).length > 0;
}

/** Живі гравці, які ще не виконали обов'язкову норму розкриттів раунду. */
function pendingRevealers(ctx) {
  return ctx.alive().filter((player) => missingReveals(ctx, player) > 0);
}

/**
 * Відкриває характеристику для всіх.
 * @param {{ mode?: 'player'|'auto'|'forced', silent?: boolean }} options
 *   player — звичайне розкриття (зараховується як розкриття раунду), auto — автоматичне після таймера,
 *   forced — через картку/подію (не зараховується).
 */
async function revealAttribute(ctx, player, attribute, { mode = 'player', silent = false } = {}) {
  const revealed = revealedOf(player);
  if (revealed.includes(attribute)) return false;
  player.revealed_attributes = [...revealed, attribute];
  await player.save({ transaction: ctx.transaction, fields: ['revealed_attributes'] });

  if (mode !== 'forced') {
    const map = roundReveals(ctx);
    map[player.id] = [...(map[player.id] || []), attribute];
  }

  const character = ctx.character(player.id);
  ctx.emit('game:attribute-revealed', {
    player_id: player.id,
    attribute,
    value: characterSnapshot(character, [attribute])[attribute] || null,
    mode,
  });
  if (!silent) {
    await ctx.message(mode === 'auto' ? 'chat.system.auto_revealed' : 'chat.system.attribute_revealed', {
      nickname: player.nickname,
      attribute: { key: `attributes.${attribute}` },
      value: valueText(character, attribute),
    });
  }
  return true;
}

/**
 * Автоматичне розкриття для тих, хто не виконав норму раунду до кінця обговорення:
 * сервер відкриває випадкові закриті характеристики, доки норму не буде досягнуто.
 * Кожне розкриття пишеться в системний чат (chat.system.auto_revealed). Повертає кількість розкриттів.
 */
async function autoReveal(ctx) {
  let count = 0;
  for (const player of pendingRevealers(ctx)) {
    while (missingReveals(ctx, player) > 0) {
      const [attribute] = pickRandom(hiddenAttributes(ctx, player), 1);
      if (!attribute || !(await revealAttribute(ctx, player, attribute, { mode: 'auto' }))) break;
      count += 1;
    }
  }
  return count;
}

/** game:reveal — перевірки фази, статусу й ліміту; характеристику гравець обирає сам у будь-якому порядку. */
async function playerReveal(ctx, player, attribute) {
  if (!['discussion', 'reveal'].includes(ctx.lobby.phase)) throw new AppError(409, 'errors.wrong_phase');
  if (!player || ctx.isGameHost(player)) throw new AppError(403, 'errors.spectator_forbidden');
  if (player.status !== 'active') throw new AppError(403, 'errors.player_not_active');
  if (attribute !== undefined && attribute !== null && !isAttribute(attribute)) {
    throw new AppError(422, 'errors.attribute_invalid');
  }
  const hidden = hiddenAttributes(ctx, player);
  if (!hidden.length) throw new AppError(409, 'errors.attribute_already_revealed');
  if (revealsThisRound(ctx, player) >= revealLimit(ctx)) {
    throw new AppError(409, 'errors.reveal_limit', { limit: revealLimit(ctx) });
  }

  const chosen = attribute || hidden[0];
  if (!hidden.includes(chosen)) throw new AppError(409, 'errors.attribute_already_revealed');

  await revealAttribute(ctx, player, chosen, { mode: 'player' });
  return { attribute: chosen, reveals_this_round: revealsThisRound(ctx, player), reveal_limit: revealLimit(ctx) };
}

module.exports = {
  revealOrder,
  nextReveal,
  hiddenAttributes,
  revealsThisRound,
  revealLimit,
  extraRevealActive,
  canReveal,
  requiredReveals,
  missingReveals,
  revealedThisRound,
  pendingRevealers,
  revealAttribute,
  autoReveal,
  playerReveal,
};

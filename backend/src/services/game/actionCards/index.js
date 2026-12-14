'use strict';

const { PlayerActionCard } = require('../../../models');
const AppError = require('../../../utils/AppError');
const mods = require('../modifiers');
const { handlers } = require('./handlers');

/** Фази, у які дозволено картку з певним timing (розділ 7). */
const TIMING_PHASES = Object.freeze({
  anytime: ['discussion', 'reveal', 'voting', 'result', 'event'],
  before_vote: ['discussion', 'reveal'],
  during_vote: ['voting'],
  after_vote: ['result'],
});

function isUsableInPhase(timing, phase) {
  return (TIMING_PHASES[timing] || []).includes(phase);
}

function registeredEffects() {
  return Object.keys(handlers);
}

/**
 * game:use-action-card. Сервер перевіряє: власника, одноразовість, блокування, фазу (timing),
 * статус гравця; ефект виконує обробник із реєстру за effect_type.
 */
async function useActionCard(ctx, actor, playerCardId, params = {}) {
  if (!actor || ctx.isGameHost(actor)) throw new AppError(403, 'errors.spectator_forbidden');
  if (actor.status !== 'active') throw new AppError(403, 'errors.player_not_active');

  const playerCard = await PlayerActionCard.findByPk(playerCardId, { transaction: ctx.transaction });
  if (!playerCard) throw new AppError(404, 'errors.card_not_found');
  if (playerCard.player_id !== actor.id) throw new AppError(403, 'errors.card_not_owned');
  if (playerCard.is_used) throw new AppError(409, 'errors.card_already_used');

  const card = playerCard.card_snapshot || {};
  if (mods.isBlocked(ctx, actor.id)) {
    await ctx.message('chat.system.card_blocked_attempt', { nickname: actor.nickname });
    throw new AppError(409, 'errors.card_blocked');
  }
  if (!isUsableInPhase(card.timing, ctx.lobby.phase)) {
    throw new AppError(409, 'errors.card_wrong_timing', { timing: { key: `action_cards.timings.${card.timing}` } });
  }
  const handler = handlers[card.effect_type];
  if (!handler) throw new AppError(409, 'errors.card_not_found');

  const outcome = (await handler(ctx, { actor, card, data: card.effect_data || {}, params })) || {};

  playerCard.is_used = true;
  playerCard.used_in_round = ctx.round;
  playerCard.used_at = new Date();
  playerCard.use_result = {
    phase: ctx.lobby.phase,
    target_id: outcome.targetId || null,
    public: outcome.publicResult || null,
    private: outcome.privateResult || null,
  };
  await playerCard.save({ transaction: ctx.transaction });

  const cardName = { uk: card.name_uk, en: card.name_en, de: card.name_de };
  const target = outcome.targetId ? ctx.player(outcome.targetId) : null;
  await ctx.message(target ? 'chat.system.action_card_used_on' : 'chat.system.action_card_used', {
    nickname: actor.nickname,
    card: cardName,
    ...(target ? { target: target.nickname } : {}),
  });
  if (outcome.chat) await ctx.message(outcome.chat.key, outcome.chat.params);

  const { effect_data: effectData, ...publicCard } = card;
  ctx.emit('game:action-card-used', {
    player_id: actor.id,
    player_card_id: playerCard.id,
    card: { ...publicCard, effect_data: effectData },
    target_id: outcome.targetId || null,
    result: outcome.publicResult || null,
    round: ctx.round,
    phase: ctx.lobby.phase,
  });
  if (outcome.privateResult) ctx.emitUser(actor.user_id, 'game:action-card-result', { player_card_id: playerCard.id, result: outcome.privateResult });
  if (outcome.notifyTarget && target) ctx.emitUser(target.user_id, 'game:action-card-result', { player_card_id: playerCard.id, result: outcome.notifyTarget });

  return { card_id: playerCard.id, effect_type: card.effect_type, target_id: outcome.targetId || null, result: outcome.privateResult || outcome.publicResult || null };
}

module.exports = { useActionCard, isUsableInPhase, registeredEffects, TIMING_PHASES };

'use strict';

const AppError = require('../../../utils/AppError');
const { CHARACTER_ATTRIBUTES } = require('../../../utils/constants');
const { characterSnapshot } = require('../../characterService');
const mods = require('../modifiers');
const attrs = require('../attributes');
const reveal = require('../reveal');
const voting = require('../voting');

/**
 * Реєстр обробників карток дій за effect_type (розділ 7).
 * Кожен обробник: async (ctx, { actor, card, data, params }) → { chat, publicResult, privateResult }
 *  - chat: { key, params } — системне повідомлення для всіх;
 *  - publicResult — бачать усі (game:action-card-used);
 *  - privateResult — лише власник картки ({ key, params, data }).
 * Нову картку можна додати, зареєструвавши тут новий effect_type, без зміни ядра.
 */

function requireTarget(ctx, params, { allowSelf = false, actor, alive = true } = {}) {
  const id = params.targetId ?? params.target_id;
  if (id === undefined || id === null) throw new AppError(422, 'errors.card_target_required');
  const target = ctx.player(id);
  if (!target || ctx.isGameHost(target)) throw new AppError(404, 'errors.target_not_found');
  if (alive && !ctx.isAlive(target)) throw new AppError(409, 'errors.target_not_active');
  if (!allowSelf && actor && target.id === actor.id) throw new AppError(422, 'errors.card_target_required');
  return target;
}

function allowedAttributes(data, { excludeDefault = [] } = {}) {
  let list = Array.isArray(data.allowed_attributes) && data.allowed_attributes.length
    ? data.allowed_attributes.filter((a) => CHARACTER_ATTRIBUTES.includes(a))
    : [...CHARACTER_ATTRIBUTES];
  const excluded = Array.isArray(data.excluded_attributes) ? data.excluded_attributes : excludeDefault;
  list = list.filter((a) => !excluded.includes(a));
  return list;
}

function requireAttribute(params, allowed) {
  const attribute = params.attribute;
  if (!attribute || !CHARACTER_ATTRIBUTES.includes(attribute)) throw new AppError(422, 'errors.attribute_invalid');
  if (!allowed.includes(attribute)) throw new AppError(422, 'errors.attribute_invalid');
  return attribute;
}

function attributeParam(attribute) {
  return { key: `attributes.${attribute}` };
}

function emitIfRevealed(ctx, player, attribute) {
  if (!attrs.revealedOf(player).includes(attribute)) return;
  ctx.emit('game:attribute-revealed', {
    player_id: player.id,
    attribute,
    value: characterSnapshot(ctx.character(player.id), [attribute])[attribute] || null,
    mode: 'forced',
  });
}

const handlers = {
  /** Імунітет на одне голосування; з fallback=next_most_votes після голосування виключення переходить до наступного. */
  async immunity_once(ctx, { actor, data }) {
    if (ctx.lobby.phase === 'result') {
      const verdict = ctx.gs.verdict;
      if (!verdict || !verdict.eliminate.includes(actor.id)) throw new AppError(409, 'errors.card_condition_failed');
      const excluded = new Set([...verdict.eliminate, ...(verdict.immune || [])]);
      const replacement = data.fallback === 'next_most_votes'
        ? ctx.alive()
          .filter((p) => !excluded.has(p.id) && !mods.hasFullImmunity(ctx, p.id))
          .sort((a, b) => (verdict.totals[b.id] || 0) - (verdict.totals[a.id] || 0))[0]
        : null;
      verdict.eliminate = verdict.eliminate.filter((id) => id !== actor.id);
      if (replacement && (verdict.totals[replacement.id] || 0) > 0) verdict.eliminate.push(replacement.id);
      verdict.saved_by_immunity = [...(verdict.saved_by_immunity || []), actor.id];
      await ctx.message('chat.system.immunity_saved', { nickname: actor.nickname });
      return { publicResult: { saved: actor.id, replacement: replacement ? replacement.id : null } };
    }
    mods.addImmunity(ctx, actor.id, {
      type: 'immunity_once',
      until_round: mods.untilRound(ctx, data.duration_votes || 1),
      source: 'card',
    });
    return { chat: { key: 'chat.system.card_immunity', params: { nickname: actor.nickname } } };
  },

  async immunity_conditional(ctx, { actor, data }) {
    mods.addImmunity(ctx, actor.id, {
      type: 'immunity_conditional',
      condition: data.condition === 'tie' ? 'tie' : 'max_votes',
      max_votes: Number(data.max_votes_against ?? data.max_votes ?? 2),
      until_round: mods.untilRound(ctx, data.duration_votes || 1),
      source: 'card',
    });
    return { chat: { key: 'chat.system.card_immunity', params: { nickname: actor.nickname } } };
  },

  async protect_ally(ctx, { actor, data, params }) {
    const target = requireTarget(ctx, params, { actor, allowSelf: Boolean(data.allow_self) });
    mods.addImmunity(ctx, target.id, {
      type: 'protect_ally',
      until_round: mods.untilRound(ctx, data.duration_votes || 1),
      source: 'card',
      by: actor.id,
    });
    return {
      targetId: target.id,
      chat: { key: 'chat.system.card_protect_ally', params: { nickname: actor.nickname, target: target.nickname } },
    };
  },

  async sabotage(ctx, { actor, data, params }) {
    const target = requireTarget(ctx, params, { actor });
    const types = Array.isArray(data.removes) && data.removes.length
      ? data.removes
      : ['immunity_once', 'immunity_conditional', 'protect_ally', 'event_immunity'];
    if (!mods.removeImmunities(ctx, target.id, types)) throw new AppError(409, 'errors.card_condition_failed');
    return {
      targetId: target.id,
      chat: { key: 'chat.system.card_sabotage', params: { nickname: actor.nickname, target: target.nickname } },
    };
  },

  async swap_one(ctx, payload) {
    return swapOwn(ctx, payload, 1);
  },

  async swap_two(ctx, payload) {
    return swapOwn(ctx, payload, 2);
  },

  async peek_attribute(ctx, { actor, data, params }) {
    const target = requireTarget(ctx, params, { actor });
    const count = Math.max(1, Number(data.count) || 1);
    const hidden = attrs.hiddenOf(target).filter((a) => allowedAttributes(data).includes(a));
    if (!hidden.length) throw new AppError(409, 'errors.card_condition_failed');
    let chosen;
    if (data.attribute_choice === false) {
      chosen = attrs.pickRandom(hidden, count);
    } else {
      const requested = Array.isArray(params.attributes) ? params.attributes : [params.attribute].filter(Boolean);
      if (!requested.length) throw new AppError(422, 'errors.attribute_invalid');
      chosen = [...new Set(requested)].slice(0, count);
      if (chosen.some((a) => !hidden.includes(a))) throw new AppError(409, 'errors.attribute_already_revealed');
    }
    const values = characterSnapshot(ctx.character(target.id), chosen);
    return {
      targetId: target.id,
      chat: { key: 'chat.system.card_peek', params: { nickname: actor.nickname, target: target.nickname } },
      privateResult: {
        key: 'game.card_result.peek',
        params: { target: target.nickname, attributes: chosen.map(attributeParam) },
        data: { target_id: target.id, values },
      },
    };
  },

  async exchange_attributes(ctx, { actor, data, params }) {
    const target = requireTarget(ctx, params, { actor });
    const allowed = allowedAttributes(data, { excludeDefault: ['biology'] });
    const attribute = data.attribute_choice === false
      ? attrs.pickRandom(allowed, 1)[0]
      : requireAttribute(params, allowed);
    const revealedBoth = attrs.revealedOf(actor).includes(attribute) && attrs.revealedOf(target).includes(attribute);
    const hiddenBoth = !attrs.revealedOf(actor).includes(attribute) && !attrs.revealedOf(target).includes(attribute);
    if (data.revealed_only && !revealedBoth) throw new AppError(409, 'errors.card_condition_failed');
    if (data.hidden_only && !hiddenBoth) throw new AppError(409, 'errors.card_condition_failed');
    await attrs.swapAttribute(ctx, actor, target, attribute);
    emitIfRevealed(ctx, actor, attribute);
    emitIfRevealed(ctx, target, attribute);
    // blind — обмін «наосліп»: власник не дізнається, що отримав, доки не відкриє характеристику
    const privateResult = data.blind
      ? { key: 'game.card_result.exchange_blind', params: { target: target.nickname, attribute: attributeParam(attribute) } }
      : {
          key: 'game.card_result.exchange',
          params: { target: target.nickname, attribute: attributeParam(attribute) },
          data: { values: characterSnapshot(ctx.character(actor.id), [attribute]) },
        };
    return {
      targetId: target.id,
      chat: {
        key: 'chat.system.card_exchange',
        params: { nickname: actor.nickname, target: target.nickname, attribute: attributeParam(attribute) },
      },
      privateResult,
      notifyTarget: data.blind
        ? null
        : { key: 'game.card_result.exchanged_with_you', params: { nickname: actor.nickname, attribute: attributeParam(attribute) } },
    };
  },

  async cancel_vote(ctx, { actor, params }) {
    const target = requireTarget(ctx, params, { actor });
    mods.setVoteMod(ctx, 'cancelled', target.id, true);
    return { targetId: target.id, chat: { key: 'chat.system.card_cancel_vote', params: { target: target.nickname } } };
  },

  async double_vote(ctx, { actor, data }) {
    mods.setVoteMod(ctx, 'multiplier', actor.id, Math.max(2, Number(data.multiplier) || 2));
    return { chat: { key: 'chat.system.card_double_vote', params: { nickname: actor.nickname, multiplier: Number(data.multiplier) || 2 } } };
  },

  async block_action_card(ctx, { actor, data, params }) {
    const until = mods.untilRound(ctx, data.duration_rounds || data.duration_votes || 1);
    if (data.scope === 'all_other_players') {
      const others = ctx.alive().filter((p) => p.id !== actor.id);
      for (const player of others) mods.block(ctx, player.id, until);
      return { chat: { key: 'chat.system.card_block_all', params: { nickname: actor.nickname } } };
    }
    const target = requireTarget(ctx, params, { actor });
    mods.block(ctx, target.id, until);
    return { targetId: target.id, chat: { key: 'chat.system.card_block', params: { target: target.nickname } } };
  },

  async revote(ctx, { actor, data }) {
    const verdict = ctx.gs.verdict;
    if (!verdict) throw new AppError(409, 'errors.wrong_phase');
    if (data.only_if_self_eliminated && !verdict.eliminate.includes(actor.id)) {
      throw new AppError(409, 'errors.card_condition_failed');
    }
    ctx.gs.pending_card_revote = { keep_action_effects: Boolean(data.keep_action_effects), slots: verdict.eliminate.length };
    return { chat: { key: 'chat.system.card_revote', params: { nickname: actor.nickname } } };
  },

  async extra_reveal(ctx, { actor, data, params }) {
    const target = requireTarget(ctx, params, { actor, allowSelf: data.target === 'self' });
    const hidden = attrs.hiddenOf(target).filter((a) => allowedAttributes(data).includes(a));
    if (!hidden.length) throw new AppError(409, 'errors.card_condition_failed');
    let attribute;
    if (data.random_attribute || data.attribute_choice === false) attribute = attrs.pickRandom(hidden, 1)[0];
    else {
      attribute = requireAttribute(params, allowedAttributes(data));
      if (!hidden.includes(attribute)) throw new AppError(409, 'errors.attribute_already_revealed');
    }
    await reveal.revealAttribute(ctx, target, attribute, { mode: 'forced' });
    return {
      targetId: target.id,
      publicResult: { attribute },
      chat: { key: 'chat.system.card_extra_reveal', params: { nickname: actor.nickname, target: target.nickname, attribute: attributeParam(attribute) } },
    };
  },

  async steal_vote(ctx, { actor, data, params }) {
    if (data.mode === 'reflect_first_against_self') {
      const current = Number(mods.voteMod(ctx, 'reflect', actor.id)) || 0;
      mods.setVoteMod(ctx, 'reflect', actor.id, current + (Number(data.count) || 1));
      return { chat: { key: 'chat.system.card_reflect', params: { nickname: actor.nickname } } };
    }
    const voter = requireTarget(ctx, params, { actor });
    const newTargetId = params.secondTargetId ?? params.second_target_id;
    if (newTargetId === undefined || newTargetId === null) throw new AppError(422, 'errors.card_target_required');
    const newTarget = ctx.player(newTargetId);
    if (!newTarget || ctx.isGameHost(newTarget)) throw new AppError(404, 'errors.target_not_found');
    if (!ctx.isAlive(newTarget)) throw new AppError(409, 'errors.target_not_active');
    if (newTarget.id === voter.id && !ctx.settings.allow_self_vote) throw new AppError(409, 'errors.self_vote_forbidden');
    const allowed = voting.candidatesAllowed(ctx);
    if (allowed && !allowed.includes(newTarget.id)) throw new AppError(409, 'errors.vote_not_allowed');
    mods.setVoteMod(ctx, 'redirect', voter.id, newTarget.id);
    return {
      targetId: voter.id,
      publicResult: { new_target_id: newTarget.id },
      chat: { key: 'chat.system.card_steal_vote', params: { nickname: actor.nickname, target: voter.nickname } },
    };
  },

  async random_event(ctx, { actor, data }) {
    const events = require('../events');
    const entry = data.source === 'bunker_events'
      ? await events.triggerRandomBunkerEvent(ctx, { ignoreChance: Boolean(data.ignore_chance), source: 'card' })
      : await events.triggerGameEvent(ctx, { source: 'card', excludeTypes: data.exclude_event_types || [] });
    if (!entry) throw new AppError(409, 'errors.card_condition_failed');
    return {
      publicResult: { event: entry.event.code, kind: entry.kind },
      chat: { key: 'chat.system.card_random_event', params: { nickname: actor.nickname } },
    };
  },
};

/** Заміна власних характеристик новими випадковими (swap_one / swap_two). */
async function swapOwn(ctx, { actor, data, params }, defaultCount) {
  const count = Math.max(1, Number(data.count) || defaultCount);
  const allowed = allowedAttributes(data, { excludeDefault: ['biology'] });
  let chosen;
  if (data.attribute_choice === false || allowed.length <= count) {
    chosen = data.attribute_choice === false ? attrs.pickRandom(allowed, count) : allowed.slice(0, count);
  } else {
    const requested = Array.isArray(params.attributes) ? params.attributes : [params.attribute].filter(Boolean);
    chosen = [...new Set(requested)];
    if (chosen.length !== count || chosen.some((a) => !allowed.includes(a))) {
      throw new AppError(422, 'errors.attribute_invalid', { count });
    }
  }
  const replaced = [];
  for (const attribute of chosen) {
    const card = await attrs.rerollAttribute(ctx, actor, attribute);
    if (card) {
      replaced.push(attribute);
      emitIfRevealed(ctx, actor, attribute);
    }
  }
  if (!replaced.length) throw new AppError(409, 'errors.card_condition_failed');
  return {
    publicResult: { attributes: replaced.filter((a) => attrs.revealedOf(actor).includes(a)), count: replaced.length },
    chat: { key: 'chat.system.card_swap', params: { nickname: actor.nickname, count: replaced.length } },
    privateResult: {
      key: 'game.card_result.swap',
      params: { attributes: replaced.map(attributeParam) },
      data: { values: characterSnapshot(ctx.character(actor.id), replaced) },
    },
  };
}

module.exports = { handlers };

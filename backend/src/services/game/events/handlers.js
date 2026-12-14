'use strict';

const { MIN_BUNKER_CAPACITY, clampCapacity } = require('../../../utils/capacity');
const { CHARACTER_ATTRIBUTES } = require('../../../utils/constants');
const { weightedPickMany, random } = require('../../../utils/random');
const { ActionCard, PlayerActionCard } = require('../../../models');
const mods = require('../modifiers');
const attrs = require('../attributes');
const reveal = require('../reveal');

/**
 * Обробники ефектів подій бункера та ігрових подій за effect_type (розділ 8).
 * Кожен отримує (ctx, effectData, meta) і повертає короткий опис застосованого ефекту.
 * Нові типи додаються сюди без зміни рушія.
 */

function durationOf(data) {
  return data.duration_rounds || data.duration_votes || 1;
}

function codeOf(ctx, player, attribute) {
  const character = ctx.character(player.id);
  return character && character.snapshot && character.snapshot[attribute] ? character.snapshot[attribute].code : null;
}

function grantImmunity(ctx, players, data) {
  const until = mods.untilRound(ctx, durationOf(data));
  for (const player of players) mods.addImmunity(ctx, player.id, { type: 'event_immunity', until_round: until, source: 'event' });
  return players.map((player) => player.id);
}

/** Вибір цільових гравців: random_active_player | all_active_players | most_severe_revealed. */
function selectTargets(ctx, data, { count = 1 } = {}) {
  const alive = ctx.alive();
  const amount = Number(data.count) || count;
  switch (data.target || data.recipient) {
    case 'all_active_players':
      return alive;
    case 'most_severe_revealed': {
      const revealed = alive.filter((player) => attrs.revealedOf(player).includes('health'));
      const pool = revealed.length ? revealed : alive;
      return [...pool]
        .sort((a, b) => {
          const sa = attrs.severityIndex(((ctx.character(a.id) || {}).snapshot || {}).health?.severity);
          const sb = attrs.severityIndex(((ctx.character(b.id) || {}).snapshot || {}).health?.severity);
          return sb - sa;
        })
        .slice(0, amount);
    }
    default:
      return attrs.pickRandom(alive, amount);
  }
}

async function grantCards(ctx, players, count) {
  const cards = await ActionCard.findAll({ where: { is_active: true }, transaction: ctx.transaction });
  const granted = [];
  for (const player of players) {
    const picks = weightedPickMany(cards, count);
    for (const card of picks) {
      await PlayerActionCard.create(
        { player_id: player.id, action_card_id: card.id, card_snapshot: card.toSnapshot() },
        { transaction: ctx.transaction }
      );
    }
    if (picks.length) {
      granted.push(player.id);
      await ctx.message('chat.system.new_card_granted', { nickname: player.nickname });
    }
  }
  return granted;
}

const handlers = {
  async profession_bonus(ctx, data) {
    const codes = data.profession_codes || [];
    const players = ctx.alive().filter((player) => codes.includes(codeOf(ctx, player, 'profession')));
    return { immune: grantImmunity(ctx, players, data) };
  },

  async skill_bonus(ctx, data) {
    let codes = data.skill_codes || [];
    if (data.skill_source === 'disaster_required_skills') codes = (ctx.gs.disaster && ctx.gs.disaster.required_skills) || [];
    const players = ctx.alive().filter((player) => {
      if (data.revealed_only && !attrs.revealedOf(player).includes('skill')) return false;
      return codes.includes(codeOf(ctx, player, 'skill'));
    });
    return { immune: grantImmunity(ctx, players, data) };
  },

  async cancel_elimination(ctx) {
    // На vote_end скасовує вже винесений вердикт, інакше — найближче голосування
    if (ctx.gs.verdict && ctx.lobby.phase === 'voting') {
      ctx.gs.verdict.eliminate = [];
      ctx.gs.verdict.cancelled = true;
    } else {
      ctx.gs.cancel_elimination = true;
    }
    return { cancelled: true };
  },

  async extra_vote(ctx, data) {
    const active = ctx.active();
    let chosen = [];
    const age = (player) => (ctx.character(player.id) || {}).age || 0;
    if (data.selection === 'oldest_active') chosen = [...active].sort((a, b) => age(b) - age(a)).slice(0, 1);
    else if (data.selection === 'youngest_active') chosen = [...active].sort((a, b) => age(a) - age(b)).slice(0, 1);
    else if (data.selection === 'profession') {
      chosen = active.filter((player) => (data.profession_codes || []).includes(codeOf(ctx, player, 'profession')));
    } else chosen = attrs.pickRandom(active, 1);
    const until = mods.untilRound(ctx, durationOf(data));
    for (const player of chosen) {
      const current = Number(mods.voteMod(ctx, 'extra', player.id)) || 0;
      mods.setVoteMod(ctx, 'extra', player.id, current + (Number(data.extra_weight) || 1), until);
    }
    return { players: chosen.map((player) => player.id) };
  },

  async double_elimination(ctx, data) {
    const remaining = ctx.alive().length - (Number(ctx.gs.bunker_capacity) || MIN_BUNKER_CAPACITY);
    const eliminations = Number(data.eliminations) || 2;
    if (remaining < Math.max(eliminations, Number(data.min_remaining_rounds) || 0)) return { skipped: true };
    ctx.gs.pending_eliminations = eliminations;
    return { eliminations };
  },

  async voluntary_exit(ctx, data) {
    ctx.gs.voluntary_exit = {
      open: true,
      round: ctx.round,
      reward: data.reward || null,
      reward_duration_votes: Number(data.reward_duration_votes) || 1,
    };
    return { open: true };
  },

  async revote(ctx, data) {
    // На vote_end — негайне переголосування; між раундами — для наступного голосування
    ctx.gs.force_revote = true;
    ctx.gs.force_revote_keep_effects = Boolean(data.keep_action_effects);
    return { revote: true };
  },

  async reveal_attribute_all(ctx, data) {
    const attribute = CHARACTER_ATTRIBUTES.includes(data.attribute) ? data.attribute : 'health';
    const revealed = [];
    for (const player of ctx.alive()) {
      if (await reveal.revealAttribute(ctx, player, attribute, { mode: 'forced' })) revealed.push(player.id);
    }
    return { attribute, players: revealed };
  },

  async shuffle_attribute(ctx, data) {
    const attribute = CHARACTER_ATTRIBUTES.includes(data.attribute) ? data.attribute : 'profession';
    const [a, b] = attrs.pickRandom(ctx.alive(), Math.max(2, Number(data.players) || 2));
    if (!a || !b) return { skipped: true };
    await attrs.swapAttribute(ctx, a, b, attribute);
    for (const player of [a, b]) {
      if (attrs.revealedOf(player).includes(attribute)) {
        ctx.emit('game:attribute-revealed', {
          player_id: player.id,
          attribute,
          value: require('../../characterService').characterSnapshot(ctx.character(player.id), [attribute])[attribute],
          mode: 'forced',
        });
      }
    }
    return { attribute, players: [a.id, b.id] };
  },

  async timer_modifier(ctx, data) {
    mods.addTimerMod(ctx, { ...data, until_round: mods.untilRound(ctx, durationOf(data)) });
    return { phase: data.phase || 'all' };
  },

  async capacity_change(ctx, data) {
    // Місткість ніколи не опускається нижче MIN_BUNKER_CAPACITY (2), навіть якщо подія задає менший мінімум
    const min = Math.max(MIN_BUNKER_CAPACITY, Number(data.min_capacity) || MIN_BUNKER_CAPACITY);
    const max = Math.max(min, (Number(ctx.gs.initial_player_count) || ctx.alive().length) - 1);
    const current = Number(ctx.gs.bunker_capacity) || MIN_BUNKER_CAPACITY;
    const next = clampCapacity(current + (Number(data.delta) || 0), { min, max });
    ctx.gs.bunker_capacity = next;
    await ctx.message('chat.system.capacity_changed', { capacity: next });
    return { capacity: next };
  },

  async grant_action_card(ctx, data) {
    const recipients = data.recipient === 'all_active_players' ? ctx.active() : attrs.pickRandom(ctx.active(), 1);
    return { players: await grantCards(ctx, recipients, Number(data.count) || 1) };
  },

  async health_change(ctx, data) {
    if (data.change === 'infect' && data.requires_contagious_carrier && !(await attrs.anyContagious(ctx))) {
      return { skipped: true };
    }
    const changed = [];
    for (const player of selectTargets(ctx, data)) {
      const card = await attrs.changeHealth(ctx, player, data);
      if (card) changed.push(player.id);
    }
    return { players: changed };
  },

  async announcement(ctx, data) {
    if (data.hint_source === 'random_hidden_attribute') {
      const attribute = CHARACTER_ATTRIBUTES.includes(data.attribute) ? data.attribute : 'health';
      const candidates = ctx.alive().filter((player) => !attrs.revealedOf(player).includes(attribute));
      const [player] = attrs.pickRandom(candidates, 1);
      if (player) {
        // Анонімна підказка: значення без імені власника
        await ctx.message('chat.system.rumor', {
          attribute: { key: `attributes.${attribute}` },
          value: attrs.valueText(ctx.character(player.id), attribute),
        }, { type: 'event' });
      }
    }
    return {};
  },
};

/** Перевірка імовірності спрацювання (effect_data.chance, 0..1). */
function passesChance(data, ignoreChance = false) {
  if (ignoreChance || data.chance === undefined || data.chance === null) return true;
  return random() < Number(data.chance);
}

module.exports = { handlers, passesChance };

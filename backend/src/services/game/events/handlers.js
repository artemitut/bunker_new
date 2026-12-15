'use strict';

const { MIN_BUNKER_CAPACITY, clampCapacity } = require('../../../utils/capacity');
const { CHARACTER_ATTRIBUTES, HEALTH_SEVERITIES } = require('../../../utils/constants');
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

/** Повідомлення «нічого не змінилося»: обробник нічого не застосував, подію не оголошують і не зараховують. */
const SKIPPED = Object.freeze({ skipped: true });

/**
 * Живі гравці, яких стосуватимуться ефекти «на наступне голосування».
 * У фазі result вердикт уже винесено, тож гравці, яких зараз виключать, не отримують бонусів.
 */
function pendingLeaving(ctx) {
  const verdict = ctx.gs.verdict;
  if (ctx.lobby.phase !== 'result' || !verdict || verdict.applied || !Array.isArray(verdict.eliminate)) return [];
  return verdict.eliminate.map(Number);
}

function eligibleForNextVote(ctx) {
  const leaving = pendingLeaving(ctx);
  return ctx.alive().filter((player) => !leaving.includes(player.id));
}

function healthOf(ctx, player) {
  return (((ctx.character(player.id) || {}).snapshot || {}).health) || {};
}

/** Повідомляє власника (особисто) текстом події: announcement_* з effect_data. */
function notifyPrivately(ctx, players, data) {
  const text = data.announcement_uk ? { uk: data.announcement_uk, en: data.announcement_en, de: data.announcement_de } : null;
  if (!text) return;
  for (const player of players) {
    ctx.emitUser(player.user_id, 'game:event-personal', { player_id: player.id, text });
  }
}

/** Розсилає нове значення характеристики, якщо вона вже відкрита (інші мають побачити зміну). */
function emitIfRevealed(ctx, player, attribute) {
  if (!attrs.revealedOf(player).includes(attribute)) return;
  const { characterSnapshot } = require('../../characterService');
  ctx.emit('game:attribute-revealed', {
    player_id: player.id,
    attribute,
    value: characterSnapshot(ctx.character(player.id), [attribute])[attribute] || null,
    mode: 'forced',
  });
}

/** Обирає одного гравця з мінімальним (або максимальним) значенням; рівні значення — випадковий вибір. */
function pickExtreme(players, valueOf, { highest = false } = {}) {
  const scored = players.map((player) => ({ player, value: valueOf(player) })).filter((item) => item.value !== null);
  if (!scored.length) return [];
  const best = highest ? Math.max(...scored.map((item) => item.value)) : Math.min(...scored.map((item) => item.value));
  const tied = scored.filter((item) => item.value === best).map((item) => item.player);
  return attrs.pickRandom(tied, 1);
}

/** Кандидати для зміни здоров'я: лише ті, кому ефект справді щось змінить. */
function healthCandidates(ctx, data, players) {
  const maxIndex = HEALTH_SEVERITIES.length - 1;
  if (data.change === 'heal') {
    const target = data.set_severity || 'healthy';
    return players.filter((player) => healthOf(ctx, player).severity !== target);
  }
  if (data.change === 'infect') return players.filter((player) => !healthOf(ctx, player).is_contagious);
  return players.filter((player) => attrs.severityIndex(healthOf(ctx, player).severity) < maxIndex);
}

/** Вибір цільових гравців: random_active_player | all_active_players | most_severe_revealed. */
function selectTargets(ctx, data, pool) {
  const amount = Math.max(1, Number(data.count) || 1);
  switch (data.target || data.recipient) {
    case 'all_active_players':
      return pool;
    case 'most_severe_revealed': {
      const revealed = pool.filter((player) => attrs.revealedOf(player).includes('health'));
      const source = revealed.length ? revealed : pool;
      return [...attrs.pickRandom(source, source.length)]
        .sort((a, b) => attrs.severityIndex(healthOf(ctx, b).severity) - attrs.severityIndex(healthOf(ctx, a).severity))
        .slice(0, amount);
    }
    default:
      return attrs.pickRandom(pool, amount);
  }
}

async function grantCards(ctx, players, count) {
  const cards = await ActionCard.findAll({ where: { is_active: true }, transaction: ctx.transaction });
  if (!cards.length) return [];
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

/**
 * Кількість раундів після зміни місткості: уже зіграні раунди + скільки ще треба виключити.
 * Використовується лише для відображення «Раунд X з Y»; фінал визначає checkFinished (живих ≤ місць).
 */
function recalcTotalRounds(ctx, capacity) {
  const played = mods.isBetweenRounds(ctx) ? ctx.round : Math.max(0, ctx.round - 1);
  const remaining = Math.max(0, ctx.alive().length - pendingLeaving(ctx).length - capacity);
  ctx.lobby.total_rounds = played + remaining;
}

/** Миттєва зміна таймера поточної фази (подія з картки посеред фази, на яку вона діє). */
function adjustRunningTimer(ctx, data) {
  const phase = data.phase || 'all';
  if (phase !== 'all' && phase !== ctx.lobby.phase) return null;
  if (!['discussion', 'voting'].includes(ctx.lobby.phase)) return null;
  const pause = require('../pause');
  const remaining = pause.remainingMs(ctx);
  if (!remaining) return null;
  const multiplier = data.multiplier === undefined ? 1 : Number(data.multiplier);
  const add = Number(data.add_seconds !== undefined ? data.add_seconds : data.seconds) || 0;
  const minMs = Math.max(5, Number(data.min_seconds) || 5) * 1000;
  const target = Math.max(Math.min(minMs, remaining), Math.round(remaining * multiplier + add * 1000));
  const delta = target - remaining;
  if (!delta) return null;
  pause.shiftTimer(ctx, delta, { minRemainingMs: 1000 });
  return Math.round(delta / 1000);
}

const handlers = {
  async profession_bonus(ctx, data) {
    const codes = data.profession_codes || [];
    const players = eligibleForNextVote(ctx).filter((player) => codes.includes(codeOf(ctx, player, 'profession')));
    if (!players.length) return SKIPPED;
    const immune = grantImmunity(ctx, players, data);
    for (const player of players) await ctx.message('chat.system.event_immunity_granted', { nickname: player.nickname });
    return { immune };
  },

  async skill_bonus(ctx, data) {
    let codes = data.skill_codes || [];
    if (data.skill_source === 'disaster_required_skills') {
      codes = ((ctx.gs.disaster && ctx.gs.disaster.required_skills) || []).map((item) => (typeof item === 'string' ? item : item && item.code));
    }
    const players = eligibleForNextVote(ctx).filter((player) => {
      if (data.revealed_only && !attrs.revealedOf(player).includes('skill')) return false;
      return codes.includes(codeOf(ctx, player, 'skill'));
    });
    if (!players.length) return SKIPPED;
    const immune = grantImmunity(ctx, players, data);
    for (const player of players) await ctx.message('chat.system.event_immunity_granted', { nickname: player.nickname });
    return { immune };
  },

  async cancel_elimination(ctx) {
    // Вердикт уже винесено (vote_end або фаза result до застосування) — скасовується саме він; інакше — найближче голосування
    if (ctx.gs.verdict && !ctx.gs.verdict.applied && !ctx.betweenRounds && ['voting', 'result'].includes(ctx.lobby.phase)) {
      if (!(ctx.gs.verdict.eliminate || []).length) return SKIPPED;
      ctx.gs.verdict.eliminate = [];
      ctx.gs.verdict.cancelled = true;
      return { cancelled: true, applies_to: 'current_vote' };
    }
    if (ctx.gs.cancel_elimination) return SKIPPED;
    ctx.gs.cancel_elimination = true;
    return { cancelled: true, applies_to: 'next_vote' };
  },

  /**
   * Додатковий голос (подвійний голос): найстаршому / наймолодшому живому гравцю, гравцям професії або випадковому.
   * Вік — числовий (player_characters.age або число в назві біології), сервер знає його навіть для закритої біології.
   * Бонус зберігається у vote_mods.extra до кінця голосування раунду, на який він виданий (з переголосуваннями),
   * і прибирається після фази result (modifiers.clearSpentVoteBonuses).
   */
  async extra_vote(ctx, data, meta = {}) {
    const pool = eligibleForNextVote(ctx);
    const age = (player) => attrs.ageOf(ctx.character(player.id));
    let chosen;
    if (data.selection === 'oldest_active') chosen = pickExtreme(pool, age, { highest: true });
    else if (data.selection === 'youngest_active') chosen = pickExtreme(pool, age);
    else if (data.selection === 'profession') {
      chosen = pool.filter((player) => (data.profession_codes || []).includes(codeOf(ctx, player, 'profession')));
    } else chosen = attrs.pickRandom(pool, 1);
    if (!chosen.length) return SKIPPED;

    const until = mods.untilRound(ctx, durationOf(data));
    const extraWeight = Math.max(1, Number(data.extra_weight) || 1);
    for (const player of chosen) {
      const current = Number(mods.voteMod(ctx, 'extra', player.id)) || 0;
      mods.setVoteMod(ctx, 'extra', player.id, current + extraWeight, until, { source: 'event', event: meta.code || null });
      await ctx.message(until > ctx.round ? 'chat.system.extra_vote_granted_next' : 'chat.system.extra_vote_granted', {
        nickname: player.nickname,
        votes: 1 + current + extraWeight,
      });
    }
    return { players: chosen.map((player) => player.id), until_round: until, weight: 1 + extraWeight };
  },

  async double_elimination(ctx, data) {
    const remaining = ctx.alive().length - (Number(ctx.gs.bunker_capacity) || MIN_BUNKER_CAPACITY);
    const eliminations = Number(data.eliminations) || 2;
    if ((Number(ctx.gs.pending_eliminations) || 1) >= eliminations) return SKIPPED;
    if (remaining < Math.max(eliminations, Number(data.min_remaining_rounds) || 0)) return SKIPPED;
    ctx.gs.pending_eliminations = eliminations;
    return { eliminations };
  },

  async voluntary_exit(ctx, data) {
    if (ctx.gs.voluntary_exit && ctx.gs.voluntary_exit.open) return SKIPPED;
    if (ctx.active().length < 2) return SKIPPED;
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
    if (ctx.gs.force_revote) return SKIPPED;
    ctx.gs.force_revote = true;
    ctx.gs.force_revote_keep_effects = Boolean(data.keep_action_effects);
    return { revote: true };
  },

  async reveal_attribute_all(ctx, data) {
    const attribute = CHARACTER_ATTRIBUTES.includes(data.attribute) ? data.attribute : 'health';
    const targets = ctx.alive().filter((player) => !attrs.revealedOf(player).includes(attribute));
    if (!targets.length) return SKIPPED;
    const revealed = [];
    for (const player of targets) {
      if (await reveal.revealAttribute(ctx, player, attribute, { mode: 'forced' })) revealed.push(player.id);
    }
    return { attribute, players: revealed };
  },

  async shuffle_attribute(ctx, data) {
    const attribute = CHARACTER_ATTRIBUTES.includes(data.attribute) ? data.attribute : 'profession';
    const alive = attrs.pickRandom(ctx.alive(), ctx.alive().length);
    // Пара з різними картками, інакше обмін нічого не змінить
    let pair = null;
    for (let i = 0; i < alive.length && !pair; i += 1) {
      for (let j = i + 1; j < alive.length && !pair; j += 1) {
        if (codeOf(ctx, alive[i], attribute) !== codeOf(ctx, alive[j], attribute)) pair = [alive[i], alive[j]];
      }
    }
    if (!pair) return SKIPPED;
    const [a, b] = pair;
    await attrs.swapAttribute(ctx, a, b, attribute);
    for (const player of pair) emitIfRevealed(ctx, player, attribute);
    await ctx.message('chat.system.event_attribute_swapped', {
      first: a.nickname,
      second: b.nickname,
      attribute: { key: `attributes.${attribute}` },
    });
    return { attribute, players: [a.id, b.id] };
  },

  async timer_modifier(ctx, data, meta = {}) {
    mods.addTimerMod(ctx, { ...data, until_round: mods.untilRound(ctx, durationOf(data)) });
    // Подія з картки посеред фази: модифікатор має діяти й на поточний таймер, а не лише на майбутні фази
    const adjusted = meta.source === 'card' || meta.source === 'host' ? adjustRunningTimer(ctx, data) : null;
    return { phase: data.phase || 'all', adjusted_seconds: adjusted };
  },

  async capacity_change(ctx, data) {
    // Місткість ніколи не опускається нижче MIN_BUNKER_CAPACITY (2), навіть якщо подія задає менший мінімум
    const min = Math.max(MIN_BUNKER_CAPACITY, Number(data.min_capacity) || MIN_BUNKER_CAPACITY);
    const max = Math.max(min, (Number(ctx.gs.initial_player_count) || ctx.alive().length) - 1);
    const current = Number(ctx.gs.bunker_capacity) || MIN_BUNKER_CAPACITY;
    const next = clampCapacity(current + (Number(data.delta) || 0), { min, max });
    if (next === current) return SKIPPED;
    ctx.gs.bunker_capacity = next;
    recalcTotalRounds(ctx, next);
    await ctx.message('chat.system.capacity_changed', { capacity: next });
    return { capacity: next, previous: current, total_rounds: ctx.lobby.total_rounds };
  },

  async grant_action_card(ctx, data) {
    const pool = ctx.active();
    const recipients = data.recipient === 'all_active_players' ? pool : attrs.pickRandom(pool, Math.max(1, Number(data.players) || 1));
    if (!recipients.length) return SKIPPED;
    const players = await grantCards(ctx, recipients, Math.max(1, Number(data.count) || 1));
    if (!players.length) return SKIPPED;
    return { players };
  },

  async health_change(ctx, data) {
    if (data.change === 'infect' && data.requires_contagious_carrier && !(await attrs.anyContagious(ctx))) return SKIPPED;
    const pool = healthCandidates(ctx, data, ctx.alive());
    if (!pool.length) return SKIPPED;
    const changed = [];
    for (const player of selectTargets(ctx, data, pool)) {
      const card = await attrs.changeHealth(ctx, player, data);
      if (!card) continue;
      changed.push(player);
      emitIfRevealed(ctx, player, 'health');
    }
    if (!changed.length) return SKIPPED;
    notifyPrivately(ctx, changed, data);
    await ctx.message('chat.system.event_health_changed', { count: changed.length });
    return { players: changed.map((player) => player.id) };
  },

  async announcement(ctx, data) {
    if (data.hint_source !== 'random_hidden_attribute') return SKIPPED;
    // Анонімна підказка: значення закритої характеристики без імені власника.
    // Якщо потрібна характеристика вже відкрита в усіх — береться інша закрита.
    const preferred = CHARACTER_ATTRIBUTES.includes(data.attribute) ? data.attribute : 'health';
    const order = [preferred, ...CHARACTER_ATTRIBUTES.filter((attribute) => attribute !== preferred)];
    for (const attribute of order) {
      const candidates = ctx.alive().filter((player) => !attrs.revealedOf(player).includes(attribute));
      const [player] = attrs.pickRandom(candidates, 1);
      if (!player) continue;
      await ctx.message('chat.system.rumor', {
        attribute: { key: `attributes.${attribute}` },
        value: attrs.valueText(ctx.character(player.id), attribute),
      }, { type: 'event' });
      return { attribute };
    }
    return SKIPPED;
  },
};

/** Перевірка імовірності спрацювання (effect_data.chance, 0..1). */
function passesChance(data, ignoreChance = false) {
  if (ignoreChance || data.chance === undefined || data.chance === null) return true;
  return random() < Number(data.chance);
}

module.exports = { handlers, passesChance, SUPPORTED_EFFECT_TYPES: Object.freeze(Object.keys(handlers)) };

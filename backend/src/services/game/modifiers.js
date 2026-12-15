'use strict';

/**
 * Тимчасові модифікатори гри в game_state: імунітети, вплив на голоси, блокування карток,
 * зміни таймерів. Кожен має until_round — останній раунд, у якому діє.
 */

const FULL_IMMUNITY_TYPES = ['immunity_once', 'protect_ally', 'event_immunity'];

/**
 * Останній раунд дії модифікатора тривалістю `duration` голосувань/раундів.
 * Якщо поточне голосування раунду вже минуло (фази result/event), дія починається з наступного раунду.
 */
function isBetweenRounds(ctx) {
  return Boolean(ctx.betweenRounds) || ['result', 'event'].includes(ctx.lobby.phase);
}

function untilRound(ctx, duration = 1) {
  const startsNextRound = isBetweenRounds(ctx);
  return ctx.round + (startsNextRound ? 1 : 0) + Math.max(1, Number(duration) || 1) - 1;
}

function ensure(ctx) {
  const gs = ctx.gs;
  gs.immunities = gs.immunities || {};
  gs.vote_mods = gs.vote_mods || {};
  for (const key of ['cancelled', 'multiplier', 'extra', 'redirect', 'reflect']) {
    gs.vote_mods[key] = gs.vote_mods[key] || {};
  }
  gs.blocked = gs.blocked || {};
  gs.timer_mods = Array.isArray(gs.timer_mods) ? gs.timer_mods : [];
  return gs;
}

function active(entry, round) {
  return entry && (entry.until_round === undefined || entry.until_round >= round);
}

// ───── імунітети ─────

function addImmunity(ctx, playerId, entry) {
  const gs = ensure(ctx);
  const list = (gs.immunities[playerId] || []).filter((item) => active(item, ctx.round));
  list.push({ until_round: ctx.round, ...entry });
  gs.immunities[playerId] = list;
}

function immunitiesOf(ctx, playerId) {
  const gs = ensure(ctx);
  return (gs.immunities[playerId] || []).filter((item) => active(item, ctx.round));
}

function hasFullImmunity(ctx, playerId) {
  return immunitiesOf(ctx, playerId).some((item) => FULL_IMMUNITY_TYPES.includes(item.type));
}

/** Знімає імунітети зазначених типів; повертає кількість знятих. */
function removeImmunities(ctx, playerId, types) {
  const gs = ensure(ctx);
  const before = gs.immunities[playerId] || [];
  const after = before.filter((item) => !types.includes(item.type));
  gs.immunities[playerId] = after;
  return before.length - after.length;
}

function immunePlayerIds(ctx) {
  const gs = ensure(ctx);
  return Object.keys(gs.immunities)
    .map(Number)
    .filter((id) => immunitiesOf(ctx, id).length > 0);
}

// ───── модифікатори голосу ─────

function setVoteMod(ctx, kind, playerId, value, until = ctx.round, meta = null) {
  const gs = ensure(ctx);
  gs.vote_mods[kind][playerId] = { value, until_round: until, ...(meta || {}) };
}

function voteMod(ctx, kind, playerId) {
  const gs = ensure(ctx);
  const entry = gs.vote_mods[kind][playerId];
  return active(entry, ctx.round) ? entry.value : undefined;
}

/**
 * Додаткові голоси, видані подіями (vote_mods.extra), які ще чекають на голосування або діють у ньому.
 * Публічні: про них пише системний чат, тож клієнти показують бонус біля гравця.
 */
function voteBonuses(ctx) {
  const gs = ensure(ctx);
  return Object.entries(gs.vote_mods.extra)
    .filter(([, entry]) => active(entry, ctx.round) && Number(entry.value) > 0)
    .map(([id, entry]) => ({
      player_id: Number(id),
      extra: Number(entry.value),
      weight: 1 + Number(entry.value),
      until_round: entry.until_round,
      source: entry.source || 'event',
      event: entry.event || null,
    }));
}

/** Вага голосу гравця в поточному голосуванні: множник (картки) + додаткові голоси (події); 0 — голос скасовано. */
function voteWeight(ctx, playerId) {
  if (voteMod(ctx, 'cancelled', playerId)) return 0;
  const multiplier = Number(voteMod(ctx, 'multiplier', playerId)) || 1;
  const extra = Number(voteMod(ctx, 'extra', playerId)) || 0;
  return multiplier + extra;
}

/**
 * Після завершення голосування раунду (фаза result завершена) прибирає бонуси, що діяли лише до кінця цього раунду.
 * Бонуси на наступні раунди (видані в result/event для наступного голосування) лишаються.
 */
function clearSpentVoteBonuses(ctx) {
  const gs = ensure(ctx);
  for (const id of Object.keys(gs.vote_mods.extra)) {
    const entry = gs.vote_mods.extra[id];
    if (!entry || (entry.until_round !== undefined && entry.until_round <= ctx.round)) delete gs.vote_mods.extra[id];
  }
}

/** Скидає разові модифікатори голосування (для переголосування без збереження ефектів карток). */
function resetVoteActionEffects(ctx) {
  const gs = ensure(ctx);
  for (const key of ['cancelled', 'multiplier', 'redirect', 'reflect']) gs.vote_mods[key] = {};
}

// ───── блокування карток ─────

function block(ctx, playerId, until) {
  const gs = ensure(ctx);
  gs.blocked[playerId] = Math.max(gs.blocked[playerId] || 0, until);
}

function isBlocked(ctx, playerId) {
  const gs = ensure(ctx);
  return (gs.blocked[playerId] || 0) >= ctx.round;
}

// ───── таймери ─────

function addTimerMod(ctx, { phase, multiplier, add_seconds: add, seconds, min_seconds: min, until_round: until }) {
  const gs = ensure(ctx);
  gs.timer_mods.push({
    phase: phase || 'all',
    multiplier: multiplier === undefined ? 1 : Number(multiplier),
    add: Number(add !== undefined ? add : seconds) || 0,
    min: Number(min) || 5,
    until_round: until,
  });
}

/** Тривалість фази з урахуванням активних модифікаторів (подій). */
function phaseSeconds(ctx, phase, base) {
  const gs = ensure(ctx);
  let seconds = Number(base) || 0;
  let minimum = 5;
  for (const mod of gs.timer_mods) {
    if (!active(mod, ctx.round) || (mod.phase !== 'all' && mod.phase !== phase)) continue;
    seconds = seconds * mod.multiplier + mod.add;
    minimum = Math.max(minimum, mod.min);
  }
  return Math.max(minimum, Math.round(seconds));
}

/** Прибирає прострочені модифікатори на початку раунду. */
function prune(ctx) {
  const gs = ensure(ctx);
  for (const id of Object.keys(gs.immunities)) {
    gs.immunities[id] = gs.immunities[id].filter((item) => active(item, ctx.round));
    if (!gs.immunities[id].length) delete gs.immunities[id];
  }
  for (const key of Object.keys(gs.vote_mods)) {
    for (const id of Object.keys(gs.vote_mods[key])) {
      if (!active(gs.vote_mods[key][id], ctx.round)) delete gs.vote_mods[key][id];
    }
  }
  for (const id of Object.keys(gs.blocked)) if (gs.blocked[id] < ctx.round) delete gs.blocked[id];
  gs.timer_mods = gs.timer_mods.filter((mod) => active(mod, ctx.round));
}

module.exports = {
  FULL_IMMUNITY_TYPES,
  untilRound,
  isBetweenRounds,
  ensure,
  addImmunity,
  immunitiesOf,
  hasFullImmunity,
  removeImmunities,
  immunePlayerIds,
  setVoteMod,
  voteMod,
  voteBonuses,
  voteWeight,
  clearSpentVoteBonuses,
  resetVoteActionEffects,
  block,
  isBlocked,
  addTimerMod,
  phaseSeconds,
  prune,
};

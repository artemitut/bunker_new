'use strict';

const { MIN_BUNKER_CAPACITY } = require('../../utils/capacity');
const { Vote } = require('../../models');
const AppError = require('../../utils/AppError');
const { shuffle } = require('../../utils/random');
const mods = require('./modifiers');

const MAX_VOTE_CHANGES = 5;

/** Голосують лише активні (підключені) гравці; голос відключених не блокує завершення. */
function eligibleVoters(ctx) {
  return ctx.active();
}

async function roundVotes(ctx) {
  return Vote.findAll({
    where: { lobby_id: ctx.lobbyId, round_number: ctx.round },
    order: [['updated_at', 'ASC'], ['id', 'ASC']],
    transaction: ctx.transaction,
  });
}

async function clearRoundVotes(ctx) {
  await Vote.destroy({ where: { lobby_id: ctx.lobbyId, round_number: ctx.round }, transaction: ctx.transaction });
}

function candidatesAllowed(ctx) {
  return ctx.gs.revote && Array.isArray(ctx.gs.revote.candidates) ? ctx.gs.revote.candidates : null;
}

/** Чи всі, хто може голосувати, вже проголосували. */
async function allVoted(ctx) {
  const voters = eligibleVoters(ctx);
  if (!voters.length) return true;
  const votes = await roundVotes(ctx);
  const voted = new Set(votes.map((vote) => vote.voter_id));
  return voters.every((player) => voted.has(player.id));
}

/** game:vote — голос можна змінювати до завершення голосування. */
async function castVote(ctx, voter, targetId) {
  if (ctx.lobby.phase !== 'voting') throw new AppError(409, 'errors.vote_not_allowed');
  if (!voter || ctx.isGameHost(voter)) throw new AppError(403, 'errors.spectator_forbidden');
  if (voter.status !== 'active') throw new AppError(403, 'errors.player_not_active');

  const target = ctx.player(targetId);
  if (!target || ctx.isGameHost(target)) throw new AppError(404, 'errors.target_not_found');
  if (!ctx.isAlive(target)) throw new AppError(409, 'errors.target_not_active');
  if (target.id === voter.id && !ctx.settings.allow_self_vote) throw new AppError(409, 'errors.self_vote_forbidden');
  const allowed = candidatesAllowed(ctx);
  if (allowed && !allowed.includes(target.id)) throw new AppError(409, 'errors.vote_not_allowed');
  if (mods.hasFullImmunity(ctx, target.id)) throw new AppError(409, 'errors.target_immune');

  ctx.gs.vote_changes = ctx.gs.vote_changes || {};
  const existing = await Vote.findOne({
    where: { lobby_id: ctx.lobbyId, round_number: ctx.round, voter_id: voter.id },
    transaction: ctx.transaction,
  });

  let changed = false;
  if (existing) {
    if (existing.target_id === target.id) return { changed: false, target_id: target.id };
    const changes = (ctx.gs.vote_changes[voter.id] || 0) + 1;
    if (changes > MAX_VOTE_CHANGES) throw new AppError(429, 'errors.vote_spam');
    ctx.gs.vote_changes[voter.id] = changes;
    existing.target_id = target.id;
    await existing.save({ transaction: ctx.transaction });
    changed = true;
  } else {
    await Vote.create(
      { lobby_id: ctx.lobbyId, round_number: ctx.round, voter_id: voter.id, target_id: target.id, vote_weight: 1 },
      { transaction: ctx.transaction }
    );
  }

  const votes = await roundVotes(ctx);
  const anonymous = Boolean(ctx.settings.anonymous_voting);
  ctx.emit('game:vote-cast', {
    voter_id: voter.id,
    target_id: anonymous ? null : target.id,
    changed,
    voted: votes.length,
    total: eligibleVoters(ctx).length,
  });
  if (changed) await ctx.message('chat.system.vote_changed', { nickname: voter.nickname }, { type: 'vote' });
  else if (anonymous) await ctx.message('chat.system.vote_cast', { nickname: voter.nickname }, { type: 'vote' });
  else await ctx.message('chat.system.vote_cast_target', { nickname: voter.nickname, target: target.nickname }, { type: 'vote' });

  return { changed, target_id: target.id };
}

/**
 * Ефективні голоси з урахуванням карток: скасування, множник, додаткова вага,
 * перенаправлення та «дзеркало» (перші голоси проти власника повертаються до голосуючих).
 */
async function effectiveVotes(ctx) {
  const votes = await roundVotes(ctx);
  const result = [];
  for (const vote of votes) {
    const voter = ctx.player(vote.voter_id);
    if (!voter || !ctx.isAlive(voter)) continue;
    if (mods.voteMod(ctx, 'cancelled', voter.id)) {
      result.push({ voter_id: voter.id, target_id: vote.target_id, weight: 0, cancelled: true });
      continue;
    }
    const multiplier = Number(mods.voteMod(ctx, 'multiplier', voter.id)) || 1;
    const extra = Number(mods.voteMod(ctx, 'extra', voter.id)) || 0;
    const redirect = mods.voteMod(ctx, 'redirect', voter.id);
    result.push({
      voter_id: voter.id,
      target_id: redirect && ctx.isAlive(ctx.player(redirect)) ? Number(redirect) : vote.target_id,
      original_target_id: vote.target_id,
      weight: multiplier + extra,
    });
  }

  const reflect = ctx.gs.vote_mods && ctx.gs.vote_mods.reflect ? ctx.gs.vote_mods.reflect : {};
  for (const ownerId of Object.keys(reflect)) {
    let remaining = Number(mods.voteMod(ctx, 'reflect', Number(ownerId))) || 0;
    for (const vote of result) {
      if (remaining <= 0) break;
      if (vote.target_id === Number(ownerId) && vote.voter_id !== Number(ownerId) && !vote.cancelled) {
        vote.target_id = vote.voter_id;
        vote.reflected = true;
        remaining -= 1;
      }
    }
  }
  return result;
}

/**
 * Підрахунок голосування (розділ 5.2).
 * @returns {{ revote?: { candidates: number[], slots: number, certain: number[] }, verdict?: object }}
 */
async function tally(ctx) {
  const gs = ctx.gs;
  const alive = ctx.alive();
  const capacity = Number(gs.bunker_capacity) || MIN_BUNKER_CAPACITY;
  const revote = gs.revote;

  const votes = await effectiveVotes(ctx);
  const totals = {};
  for (const player of alive) totals[player.id] = 0;
  for (const vote of votes) {
    if (totals[vote.target_id] !== undefined) totals[vote.target_id] += vote.weight;
  }

  let slots = revote ? revote.slots : Number(gs.pending_eliminations) || 1;
  const certain = revote ? [...(revote.certain || [])].filter((id) => ctx.isAlive(ctx.player(id))) : [];
  slots = Math.min(slots, Math.max(0, alive.length - capacity - certain.length));
  let cancelled = false;
  if (gs.cancel_elimination) {
    cancelled = true;
    slots = 0;
  }

  let pool = alive.filter((player) => !certain.includes(player.id));
  if (revote && Array.isArray(revote.candidates)) pool = pool.filter((player) => revote.candidates.includes(player.id));

  // Нічия на вершині — для умовного імунітету «при нічиїй»
  const topScore = Math.max(0, ...pool.map((player) => totals[player.id]));
  const topGroup = pool.filter((player) => totals[player.id] === topScore && topScore > 0).map((player) => player.id);

  const immune = new Set();
  for (const player of pool) {
    for (const item of mods.immunitiesOf(ctx, player.id)) {
      if (mods.FULL_IMMUNITY_TYPES.includes(item.type)) immune.add(player.id);
      else if (item.type === 'immunity_conditional') {
        if (item.condition === 'tie') {
          if (topGroup.length > 1 && topGroup.includes(player.id)) immune.add(player.id);
        } else if (totals[player.id] <= (Number(item.max_votes) || 0)) {
          immune.add(player.id);
        }
      }
    }
  }

  const base = {
    totals,
    votes: votes.map(({ voter_id: voterId, target_id: targetId, weight }) => ({ voter_id: voterId, target_id: targetId, weight })),
    immune: [...immune],
    saved_by_immunity: pool.filter((player) => immune.has(player.id) && totals[player.id] >= topScore && topScore > 0).map((p) => p.id),
    cancelled,
    tie: false,
  };

  // Примусове переголосування (подія) — один раз серед тих, хто отримав голоси
  if (gs.force_revote && !revote && slots > 0) {
    gs.force_revote = false;
    const voted = pool.filter((player) => totals[player.id] > 0 && !immune.has(player.id)).map((p) => p.id);
    return { revote: { candidates: voted.length > 1 ? voted : null, slots, certain }, result: base };
  }

  if (slots <= 0) return { verdict: { ...base, eliminate: [...certain] } };

  const ranking = pool
    .filter((player) => !immune.has(player.id))
    .sort((a, b) => totals[b.id] - totals[a.id]);
  if (!ranking.length) return { verdict: { ...base, eliminate: [...certain] } };

  const take = Math.min(slots, ranking.length);
  const cutoff = totals[ranking[take - 1].id];
  const above = ranking.filter((player) => totals[player.id] > cutoff).map((p) => p.id);
  const tied = ranking.filter((player) => totals[player.id] === cutoff).map((p) => p.id);
  const needed = take - above.length;

  if (tied.length > needed) {
    const maxRevotes = Number(ctx.settings.max_revotes) || 0;
    if (ctx.settings.tie_rule === 'revote' && (gs.revote_count || 0) < maxRevotes) {
      return { revote: { candidates: tied, slots: needed, certain: [...certain, ...above] }, result: { ...base, tie: true } };
    }
    const chosen = shuffle(tied).slice(0, needed);
    return { verdict: { ...base, tie: true, tie_group: tied, random_pick: chosen, eliminate: [...certain, ...above, ...chosen] } };
  }
  return { verdict: { ...base, eliminate: [...certain, ...above, ...tied.slice(0, needed)] } };
}

module.exports = {
  eligibleVoters,
  roundVotes,
  clearRoundVotes,
  allVoted,
  castVote,
  effectiveVotes,
  tally,
  candidatesAllowed,
};

'use strict';

const AppError = require('../../utils/AppError');
const reveal = require('./reveal');

/**
 * Голосування живих гравців у фазі обговорення:
 *  - skip — достроково завершити обговорення й перейти до голосування;
 *  - extra — додаткове (друге) добровільне розкриття характеристики в цьому раунді (не більше 1 разу за раунд).
 *
 * Голосують лише живі підключені гравці (status = active, без ведучого); спостерігачі, ведучий
 * і відключені не враховуються ні в голосах, ні в порозі. Поріг — більшість: floor(N / 2) + 1.
 * Голоси зберігаються в game_state.discussion_votes = { round, skip: [playerId], extra: [playerId] }
 * і скидаються при будь-якій зміні фази; голоси вибулих чи відключених відкидаються під час підрахунку,
 * а поріг перевіряється повторно (checkThresholds) після зміни складу.
 */

const KINDS = Object.freeze({ skip: 'skip', extra: 'extra' });

/** На скільки секунд подовжується обговорення після активації додаткового розкриття. */
const EXTRA_REVEAL_BONUS_SECONDS = 60;

function majority(count) {
  return Math.floor(count / 2) + 1;
}

/** Хто може голосувати: живі підключені учасники (без ведучого). */
function eligibleIds(ctx) {
  return ctx.active().map((player) => player.id);
}

function state(gs, round) {
  const current = gs.discussion_votes;
  if (!current || Number(current.round) !== Number(round)) return { round, skip: [], extra: [] };
  return { round, skip: Array.isArray(current.skip) ? current.skip : [], extra: Array.isArray(current.extra) ? current.extra : [] };
}

function reset(ctx) {
  ctx.gs.discussion_votes = { round: ctx.round, skip: [], extra: [] };
}

/** Прибирає голоси гравця (вибув, вийшов або відключився). */
function removePlayer(ctx, playerId) {
  const current = state(ctx.gs, ctx.round);
  ctx.gs.discussion_votes = {
    round: ctx.round,
    skip: current.skip.filter((id) => id !== playerId),
    extra: current.extra.filter((id) => id !== playerId),
  };
}

function extraRevealUsed(gs, round) {
  return Number(gs.extra_reveal_round) === Number(round);
}

/**
 * Підсумок для клієнтів (lobby:state і game:discussion-votes).
 * @param {object} gs game_state
 * @param {number} round поточний раунд
 * @param {number[]} eligible id гравців, що можуть голосувати
 * @param {string} phase поточна фаза
 * @param {number|null} viewerId гравець-глядач (для voted)
 */
function summary(gs, round, eligible, phase, viewerId = null) {
  const votes = state(gs, round);
  const allowed = new Set(eligible);
  const skip = votes.skip.filter((id) => allowed.has(id));
  const extra = votes.extra.filter((id) => allowed.has(id));
  const needed = majority(allowed.size);
  const open = phase === 'discussion';
  return {
    open,
    eligible: allowed.size,
    needed,
    skip: { votes: skip.length, needed, voted: viewerId !== null && skip.includes(viewerId) },
    extra_reveal: {
      votes: extra.length,
      needed,
      voted: viewerId !== null && extra.includes(viewerId),
      used: extraRevealUsed(gs, round),
    },
  };
}

function ctxSummary(ctx, viewerId = null) {
  return summary(ctx.gs, ctx.round, eligibleIds(ctx), ctx.lobby.phase, viewerId);
}

/**
 * Ставить / знімає голос гравця.
 * @param {'skip'|'extra'} kind
 * @param {boolean|undefined} value true — проголосувати, false — зняти, undefined — перемкнути
 * @returns {{ voted: boolean }}
 */
function cast(ctx, player, kind, value) {
  if (!KINDS[kind]) throw new AppError(422, 'errors.validation', [{ field: 'kind', code: 'validation.vote_kind' }]);
  if (ctx.lobby.phase !== 'discussion') throw new AppError(409, 'errors.wrong_phase');
  if (!player || ctx.isGameHost(player)) throw new AppError(403, 'errors.spectator_forbidden');
  if (player.status !== 'active') throw new AppError(403, 'errors.player_not_active');
  if (kind === KINDS.extra && extraRevealUsed(ctx.gs, ctx.round)) throw new AppError(409, 'errors.extra_reveal_used');

  const current = state(ctx.gs, ctx.round);
  const list = new Set(current[kind]);
  const next = value === undefined || value === null ? !list.has(player.id) : Boolean(value);
  // За дострокове голосування можна голосувати лише тоді, коли всі живі виконали норму розкриттів раунду
  if (kind === KINDS.skip && next) {
    const pending = reveal.pendingRevealers(ctx);
    if (pending.length) {
      throw new AppError(409, 'errors.reveals_pending', { count: pending.length, players: pending.map((p) => p.nickname).join(', ') });
    }
  }
  if (next) list.add(player.id);
  else list.delete(player.id);
  ctx.gs.discussion_votes = { ...current, [kind]: [...list] };
  return { voted: next };
}

/**
 * Перевіряє пороги більшості. Повертає { extraActivated, skip }:
 * extraActivated — щойно ввімкнено додаткове розкриття; skip — набрано більшість за пропуск обговорення.
 */
async function checkThresholds(ctx) {
  const result = { extraActivated: false, skip: false };
  if (ctx.lobby.phase !== 'discussion') return result;
  const eligible = eligibleIds(ctx);
  if (!eligible.length) return result;
  const allowed = new Set(eligible);
  const current = state(ctx.gs, ctx.round);
  const needed = majority(eligible.length);

  const extraVotes = current.extra.filter((id) => allowed.has(id));
  if (!extraRevealUsed(ctx.gs, ctx.round) && extraVotes.length >= needed) {
    ctx.gs.extra_reveal_round = ctx.round;
    ctx.gs.discussion_votes = { ...state(ctx.gs, ctx.round), extra: [] };
    await ctx.message('chat.system.extra_reveal_activated', {
      votes: extraVotes.length,
      total: eligible.length,
      limit: 2,
      seconds: EXTRA_REVEAL_BONUS_SECONDS,
    });
    result.extraActivated = true;
  }

  const skipVotes = state(ctx.gs, ctx.round).skip.filter((id) => allowed.has(id));
  // Більшість «за», але хтось ще не відкрив обов'язкові характеристики — переходу немає
  if (skipVotes.length >= needed && !reveal.pendingRevealers(ctx).length) {
    await ctx.message('chat.system.discussion_skipped', { votes: skipVotes.length, total: eligible.length });
    result.skip = true;
  }
  return result;
}

module.exports = {
  KINDS,
  EXTRA_REVEAL_BONUS_SECONDS,
  majority,
  eligibleIds,
  reset,
  removePlayer,
  extraRevealUsed,
  summary,
  ctxSummary,
  cast,
  checkThresholds,
};

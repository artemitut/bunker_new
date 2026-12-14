'use strict';

const AppError = require('../../utils/AppError');
const timerService = require('./timerService');

/**
 * Пауза таймера фази (discussion / voting).
 *
 * Стан у game_state.pause = { paused, remaining_ms, paused_at, auto_resume_at, phase, round, by }.
 * Поки гра на паузі, lobbies.timer_ends_at зберігає момент автоматичного зняття з паузи (запобіжник 10 хв):
 * так серверний таймер і його відновлення після рестарту працюють без змін, а onTimer для фази на паузі
 * не завершує її, а знімає паузу. Під час зняття з паузи timer_ends_at = now + remaining_ms.
 *
 * Голоси за паузу / продовження (режим без ведучого): game_state.pause_votes = { key, ids }, де key описує
 * стан, до якого голосують (round:phase:pause|resume). Голоси скидаються при зміні стану паузи, фази та
 * при вибуванні гравця. Поріг — більшість живих підключених гравців: floor(N / 2) + 1.
 */

const PAUSABLE_PHASES = Object.freeze(['discussion', 'voting']);
const MIN_REMAINING_MS = 1000;
const AUTO_RESUME_MS = 10 * 60 * 1000;

function majority(count) {
  return Math.floor(count / 2) + 1;
}

function isPaused(gs) {
  return Boolean(gs.pause && gs.pause.paused);
}

/** Залишок часу фази в мс (на паузі — збережений, інакше — до timer_ends_at). */
function remainingMs(ctx) {
  if (isPaused(ctx.gs)) return Math.max(MIN_REMAINING_MS, Number(ctx.gs.pause.remaining_ms) || MIN_REMAINING_MS);
  if (!ctx.lobby.timer_ends_at) return null;
  return Math.max(0, new Date(ctx.lobby.timer_ends_at).getTime() - Date.now());
}

function voteKey(ctx) {
  return `${ctx.round}:${ctx.lobby.phase}:${isPaused(ctx.gs) ? 'resume' : 'pause'}`;
}

function eligibleIds(ctx) {
  return ctx.active().map((player) => player.id);
}

function votes(ctx) {
  const current = ctx.gs.pause_votes;
  if (!current || current.key !== voteKey(ctx)) return [];
  return Array.isArray(current.ids) ? current.ids : [];
}

function resetVotes(ctx) {
  ctx.gs.pause_votes = null;
}

function removePlayer(ctx, playerId) {
  const current = ctx.gs.pause_votes;
  if (current && Array.isArray(current.ids)) ctx.gs.pause_votes = { ...current, ids: current.ids.filter((id) => id !== playerId) };
}

/** Для lobby:state: { open, action: pause|resume, votes, needed, voted }. */
function summary(ctx, viewerId = null) {
  const eligible = new Set(eligibleIds(ctx));
  const list = votes(ctx).filter((id) => eligible.has(id));
  return {
    open: PAUSABLE_PHASES.includes(ctx.lobby.phase) && ctx.lobby.status !== 'finished',
    action: isPaused(ctx.gs) ? 'resume' : 'pause',
    votes: list.length,
    needed: majority(eligible.size),
    voted: viewerId !== null && list.includes(viewerId),
  };
}

/** Публічний стан паузи для клієнтів. */
function publicState(gs, lobby) {
  const paused = Boolean(gs.pause && gs.pause.paused && gs.pause.phase === lobby.phase);
  return {
    is_paused: paused,
    paused_remaining_ms: paused ? Math.max(MIN_REMAINING_MS, Number(gs.pause.remaining_ms) || MIN_REMAINING_MS) : null,
    pause_auto_resume_at: paused ? gs.pause.auto_resume_at || null : null,
  };
}

/** Ставить таймер на паузу. Повертає false, якщо пауза вже стоїть. */
async function pause(ctx, { by = null, messageKey = 'chat.system.timer_paused', params = {} } = {}) {
  if (!PAUSABLE_PHASES.includes(ctx.lobby.phase)) throw new AppError(409, 'errors.wrong_phase');
  if (isPaused(ctx.gs)) return false;
  const endsAt = ctx.lobby.timer_ends_at ? new Date(ctx.lobby.timer_ends_at).getTime() : Date.now();
  const remaining = Math.max(MIN_REMAINING_MS, endsAt - Date.now());
  const now = Date.now();
  const autoResumeAt = new Date(now + AUTO_RESUME_MS);
  ctx.gs.pause = {
    paused: true,
    remaining_ms: remaining,
    paused_at: new Date(now).toISOString(),
    auto_resume_at: autoResumeAt.toISOString(),
    phase: ctx.lobby.phase,
    round: ctx.round,
    by,
  };
  ctx.gs.timer_expired = false;
  // timer_ends_at тепер — дедлайн запобіжника; onTimer зніме паузу, якщо її ніхто не зняв за 10 хв
  ctx.lobby.timer_ends_at = autoResumeAt;
  resetVotes(ctx);
  const lobbyId = ctx.lobbyId;
  const phase = ctx.lobby.phase;
  ctx.emit('game:timer-paused', { phase, round: ctx.round, remaining_ms: remaining, auto_resume_at: autoResumeAt.toISOString() });
  ctx.after(() => timerService.schedule(lobbyId, phase, autoResumeAt));
  await ctx.message(messageKey, { seconds: Math.ceil(remaining / 1000), ...params });
  return true;
}

/** Знімає паузу: новий кінець фази = зараз + збережений залишок. */
async function resume(ctx, { messageKey = 'chat.system.timer_resumed', params = {} } = {}) {
  if (!isPaused(ctx.gs)) return false;
  const remaining = remainingMs(ctx);
  const endsAt = new Date(Date.now() + remaining);
  ctx.gs.pause = null;
  ctx.lobby.timer_ends_at = endsAt;
  resetVotes(ctx);
  const lobbyId = ctx.lobbyId;
  const phase = ctx.lobby.phase;
  ctx.emit('game:timer-resumed', { phase, round: ctx.round, ends_at: endsAt.toISOString(), remaining_ms: remaining });
  ctx.emit('game:timer-start', { phase, ends_at: endsAt.toISOString(), seconds: Math.ceil(remaining / 1000) });
  ctx.after(() => timerService.schedule(lobbyId, phase, endsAt));
  await ctx.message(messageKey, { seconds: Math.ceil(remaining / 1000), ...params });
  return true;
}

/**
 * Змінює залишок часу фази на deltaMs (на паузі — збережений залишок, інакше — timer_ends_at).
 * minRemainingMs — нижня межа залишку. Повертає новий залишок у мс.
 */
function shiftTimer(ctx, deltaMs, { minRemainingMs = MIN_REMAINING_MS } = {}) {
  if (isPaused(ctx.gs)) {
    const remaining = Math.max(minRemainingMs, remainingMs(ctx) + deltaMs);
    ctx.gs.pause = { ...ctx.gs.pause, remaining_ms: remaining };
    ctx.emit('game:timer-paused', {
      phase: ctx.lobby.phase,
      round: ctx.round,
      remaining_ms: remaining,
      auto_resume_at: ctx.gs.pause.auto_resume_at,
    });
    return remaining;
  }
  const base = ctx.lobby.timer_ends_at ? Math.max(new Date(ctx.lobby.timer_ends_at).getTime(), Date.now()) : Date.now();
  const endsAt = new Date(Math.max(Date.now() + minRemainingMs, base + deltaMs));
  ctx.lobby.timer_ends_at = endsAt;
  ctx.gs.timer_expired = false;
  const lobbyId = ctx.lobbyId;
  const phase = ctx.lobby.phase;
  ctx.emit('game:timer-start', { phase, ends_at: endsAt.toISOString(), adjusted_by: Math.round(deltaMs / 1000) });
  ctx.after(() => timerService.schedule(lobbyId, phase, endsAt));
  return endsAt.getTime() - Date.now();
}

/** Скидання паузи при зміні фази (новий таймер фази ставить enterPhase). */
function clearOnPhaseChange(ctx) {
  ctx.gs.pause = null;
  resetVotes(ctx);
}

/**
 * Голос живого гравця за паузу / продовження (режим без ведучого).
 * value: true — голосувати, false — зняти голос, undefined — перемкнути.
 */
function castVote(ctx, player, value) {
  if (!PAUSABLE_PHASES.includes(ctx.lobby.phase)) throw new AppError(409, 'errors.wrong_phase');
  if (!player || ctx.isGameHost(player)) throw new AppError(403, 'errors.spectator_forbidden');
  if (player.status !== 'active') throw new AppError(403, 'errors.player_not_active');
  const ids = new Set(votes(ctx));
  const next = value === undefined || value === null ? !ids.has(player.id) : Boolean(value);
  if (next) ids.add(player.id);
  else ids.delete(player.id);
  ctx.gs.pause_votes = { key: voteKey(ctx), ids: [...ids] };
  return { voted: next };
}

/** Перевіряє поріг більшості; якщо досягнуто — ставить на паузу або знімає її. */
async function applyVotes(ctx) {
  if (!PAUSABLE_PHASES.includes(ctx.lobby.phase) || ctx.lobby.status === 'finished') return null;
  const eligible = eligibleIds(ctx);
  if (!eligible.length) return null;
  const allowed = new Set(eligible);
  const list = votes(ctx).filter((id) => allowed.has(id));
  if (list.length < majority(eligible.length)) return null;
  const params = { votes: list.length, total: eligible.length };
  if (isPaused(ctx.gs)) {
    await resume(ctx, { messageKey: 'chat.system.timer_resumed_by_vote', params });
    return 'resumed';
  }
  await pause(ctx, { messageKey: 'chat.system.timer_paused_by_vote', params });
  return 'paused';
}

module.exports = {
  PAUSABLE_PHASES,
  AUTO_RESUME_MS,
  MIN_REMAINING_MS,
  isPaused,
  remainingMs,
  summary,
  publicState,
  pause,
  resume,
  shiftTimer,
  clearOnPhaseChange,
  resetVotes,
  removePlayer,
  castVote,
  applyVotes,
};

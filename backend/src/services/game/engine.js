'use strict';

const { MIN_BUNKER_CAPACITY } = require('../../utils/capacity');
const { GameRound } = require('../../models');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const { CHARACTER_ATTRIBUTES } = require('../../utils/constants');
const { random } = require('../../utils/random');
const realtime = require('../../socket/realtime');
const { runGame, freshRoundState } = require('./context');
const timerService = require('./timerService');
const mods = require('./modifiers');
const reveal = require('./reveal');
const voting = require('./voting');
const events = require('./events');
const actionCards = require('./actionCards');
const discussionVotes = require('./discussionVotes');
const pause = require('./pause');

/**
 * Автомат станів раунду (розділ 5.2):
 *   discussion → voting → result → [event] → наступний раунд / finished
 * Перед голосуванням сервер автоматично відкриває випадкові характеристики тим, хто не виконав норму раунду.
 * Фаза reveal лишається лише для сумісності зі станами, збереженими старішими версіями.
 * Без ведучого переходи робить сервер за таймерами й умовами; з ведучим таймер лише сигналізує
 * (game:timer-end), а фази перемикає ведучий.
 */

const PHASE_TIMER_KEYS = Object.freeze({
  discussion: 'discussion_timer_seconds',
  reveal: 'reveal_timer_seconds',
  voting: 'vote_timer_seconds',
  result: 'result_timer_seconds',
  event: 'event_timer_seconds',
});

const DEFAULT_SECONDS = Object.freeze({ discussion: 180, reveal: 30, voting: 60, result: 10, event: 15 });

function isAuto(ctx) {
  return !ctx.lobby.has_host;
}

async function currentRoundRow(ctx) {
  return GameRound.findOne({
    where: { lobby_id: ctx.lobbyId, round_number: ctx.round },
    transaction: ctx.transaction,
  });
}

/** Переводить лобі у фазу з таймером; таймер плануємо лише після коміту. */
async function enterPhase(ctx, phase, { seconds } = {}) {
  const base = ctx.settings[PHASE_TIMER_KEYS[phase]] ?? DEFAULT_SECONDS[phase];
  const duration = seconds ?? mods.phaseSeconds(ctx, phase, base);
  const endsAt = new Date(Date.now() + duration * 1000);

  ctx.lobby.phase = phase;
  ctx.lobby.status = phase === 'voting' ? 'voting' : 'playing';
  ctx.lobby.timer_ends_at = endsAt;
  ctx.gs.timer_expired = false;
  // Голоси «пропустити обговорення» / «додаткове розкриття» і пауза діють лише в межах однієї фази
  discussionVotes.reset(ctx);
  pause.clearOnPhaseChange(ctx);

  const round = await currentRoundRow(ctx);
  if (round) {
    round.phase = phase;
    await round.save({ transaction: ctx.transaction, fields: ['phase'] });
  }

  const lobbyId = ctx.lobbyId;
  ctx.emit('game:phase-changed', { phase, round: ctx.round, timer_ends_at: endsAt.toISOString() });
  ctx.emit('game:timer-start', { phase, ends_at: endsAt.toISOString(), seconds: duration });
  ctx.after(() => timerService.schedule(lobbyId, phase, endsAt));
  return duration;
}

/** Початок раунду: скидання разових станів, запис game_rounds, події бункера, обговорення. */
async function startRound(ctx, roundNumber) {
  ctx.betweenRounds = false;
  ctx.lobby.current_round = roundNumber;
  const pending = ctx.gs.pending_eliminations;
  Object.assign(ctx.gs, freshRoundState());
  if (pending) ctx.gs.pending_eliminations = pending;
  ctx.gs.round_reveals = { ...(ctx.gs.round_reveals || {}), [roundNumber]: {} };
  if (ctx.gs.voluntary_exit && ctx.gs.voluntary_exit.round < roundNumber - 1) ctx.gs.voluntary_exit = null;
  mods.prune(ctx);

  const [row] = await GameRound.findOrCreate({
    where: { lobby_id: ctx.lobbyId, round_number: roundNumber },
    defaults: { phase: 'discussion', started_at: new Date() },
    transaction: ctx.transaction,
  });
  if (row.ended_at) {
    row.ended_at = null;
    await row.save({ transaction: ctx.transaction, fields: ['ended_at'] });
  }

  await ctx.message('chat.system.round_started', { round: roundNumber, total: ctx.lobby.total_rounds });
  await events.triggerBunkerEvent(ctx, 'round_start');
  await events.triggerBunkerEvent(ctx, 'random');
  if (await checkFinished(ctx)) return;

  const seconds = await enterPhase(ctx, 'discussion');
  ctx.emit('game:new-round', {
    round: roundNumber,
    total_rounds: ctx.lobby.total_rounds,
    timer_ends_at: ctx.lobby.timer_ends_at.toISOString(),
  });
  await ctx.message('chat.system.discussion_started', { seconds });
}

async function toVoting(ctx) {
  await reveal.autoReveal(ctx);
  // Вікно «Доброволець», відкрите посеред раунду (картка), закривається з початком голосування
  if (ctx.gs.voluntary_exit && ctx.gs.voluntary_exit.open && ctx.gs.voluntary_exit.round === ctx.round) {
    ctx.gs.voluntary_exit.open = false;
  }
  if (ctx.gs.skip_vote_round === ctx.round) {
    ctx.gs.skip_vote_round = null;
    await ctx.message('chat.system.no_elimination');
    await endRound(ctx);
    return;
  }
  await voting.clearRoundVotes(ctx);
  await events.triggerBunkerEvent(ctx, 'vote_start');
  if (await checkFinished(ctx)) return;
  const seconds = await enterPhase(ctx, 'voting');
  await ctx.message('chat.system.voting_started', { seconds });
}

/** Переголосування в тому ж раунді (нічия, картка або подія). */
async function startRevote(ctx, { candidates, slots, certain = [] }, { keepActionEffects = true, countTowardsLimit = true } = {}) {
  await voting.clearRoundVotes(ctx);
  if (countTowardsLimit) ctx.gs.revote_count = (ctx.gs.revote_count || 0) + 1;
  if (!keepActionEffects) mods.resetVoteActionEffects(ctx);
  ctx.gs.revote = { candidates: candidates && candidates.length ? candidates : null, slots, certain };
  ctx.gs.verdict = null;
  ctx.gs.vote_changes = {};
  const nicknames = (candidates && candidates.length ? candidates : ctx.alive().map((p) => p.id))
    .map((id) => (ctx.player(id) || {}).nickname)
    .filter(Boolean)
    .join(', ');
  await ctx.message('chat.system.revote_started', { nicknames });
  await enterPhase(ctx, 'voting');
}

function resultsText(ctx, totals) {
  return Object.entries(totals)
    .filter(([, votes]) => votes > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([id, votes]) => `${(ctx.player(id) || {}).nickname || id}: ${votes}`)
    .join(', ');
}

async function storeVoteResults(ctx, payload) {
  const round = await currentRoundRow(ctx);
  if (!round) return;
  const previous = round.vote_results || {};
  const attempts = Array.isArray(previous.attempts) ? previous.attempts : [];
  round.vote_results = { ...previous, ...payload, attempts: [...attempts, payload] };
  round.changed('vote_results', true);
  await round.save({ transaction: ctx.transaction });
}

/** Закриття голосування: підрахунок, подія vote_end, нічия → переголосування, інакше — результат. */
async function closeVoting(ctx) {
  await ctx.message('chat.system.voting_closed');
  const outcome = await voting.tally(ctx);
  const anonymous = Boolean(ctx.settings.anonymous_voting);

  if (outcome.revote) {
    await storeVoteResults(ctx, { ...outcome.result, outcome: 'revote', anonymous });
    if (outcome.result && outcome.result.tie) {
      const tied = outcome.revote.candidates.map((id) => ctx.player(id).nickname).join(', ');
      await ctx.message('chat.system.tie', { nicknames: tied });
    }
    await startRevote(ctx, outcome.revote, { keepActionEffects: ctx.gs.force_revote_keep_effects !== false });
    return;
  }

  ctx.gs.verdict = outcome.verdict;
  ctx.gs.cancel_elimination = false;
  await events.triggerBunkerEvent(ctx, 'vote_end');

  // Подія vote_end могла вимагати негайного переголосування
  if (ctx.gs.force_revote && (ctx.gs.revote_count || 0) === 0) {
    ctx.gs.force_revote = false;
    const totals = ctx.gs.verdict.totals || {};
    const voted = Object.keys(totals).map(Number).filter((id) => totals[id] > 0);
    await startRevote(ctx, {
      candidates: voted.length > 1 ? voted : null,
      slots: Math.max(1, ctx.gs.verdict.eliminate.length),
      certain: [],
    }, { keepActionEffects: Boolean(ctx.gs.force_revote_keep_effects) });
    return;
  }

  const verdict = ctx.gs.verdict;
  await storeVoteResults(ctx, { ...verdict, outcome: 'verdict', anonymous });
  const text = resultsText(ctx, verdict.totals);
  if (text) await ctx.message('chat.system.vote_results', { results: text }, { type: 'vote' });
  if (verdict.tie && verdict.random_pick && verdict.random_pick.length) {
    await ctx.message('chat.system.tie', { nicknames: verdict.tie_group.map((id) => ctx.player(id).nickname).join(', ') });
    for (const id of verdict.random_pick) await ctx.message('chat.system.tie_random', { nickname: ctx.player(id).nickname });
  }
  for (const id of verdict.saved_by_immunity || []) {
    await ctx.message('chat.system.immunity_saved', { nickname: ctx.player(id).nickname });
  }
  await enterPhase(ctx, 'result');
}

/** Виключення гравця: статус eliminated, усі характеристики відкриті, канал спостерігачів. */
async function eliminatePlayer(ctx, player, { reason = 'vote', votes = 0 } = {}) {
  if (!ctx.isAlive(player)) return false;
  player.status = 'eliminated';
  player.eliminated_in_round = ctx.round;
  player.revealed_attributes = [...CHARACTER_ATTRIBUTES];
  await player.save({ transaction: ctx.transaction, fields: ['status', 'eliminated_in_round', 'revealed_attributes'] });
  discussionVotes.removePlayer(ctx, player.id);
  pause.removePlayer(ctx, player.id);

  const { characterSnapshot } = require('../characterService');
  ctx.emit('game:player-eliminated', {
    player_id: player.id,
    round: ctx.round,
    votes,
    reason,
    character: characterSnapshot(ctx.character(player.id)),
  });
  if (reason === 'voluntary_exit') await ctx.message('chat.system.voluntary_exit', { nickname: player.nickname });
  else await ctx.message('chat.system.player_eliminated', { nickname: player.nickname, votes });
  await ctx.message('chat.system.player_became_spectator', { nickname: player.nickname });
  const { user_id: userId } = player;
  const lobbyId = ctx.lobbyId;
  ctx.after(() => realtime.joinUserToSpectators(userId, lobbyId));
  return true;
}

/** Кінець фази результату: застосування вердикту. */
async function applyVerdict(ctx) {
  const verdict = ctx.gs.verdict || { eliminate: [], totals: {} };
  const eliminated = [];
  for (const id of verdict.eliminate || []) {
    const player = ctx.player(id);
    if (player && (await eliminatePlayer(ctx, player, { reason: 'vote', votes: (verdict.totals || {})[id] || 0 }))) {
      eliminated.push(id);
    }
  }
  if (!eliminated.length) await ctx.message('chat.system.no_elimination');
  ctx.gs.pending_eliminations = 1;
  ctx.gs.verdict = { ...verdict, applied: true };
  // Голосування раунду завершено: бонусні голоси від подій, видані на нього, більше не діють
  mods.clearSpentVoteBonuses(ctx);

  const round = await currentRoundRow(ctx);
  if (round) {
    round.eliminated_player_id = eliminated[0] || null;
    round.vote_results = { ...(round.vote_results || {}), eliminated };
    round.changed('vote_results', true);
    await round.save({ transaction: ctx.transaction });
  }
}

/** Кінець раунду: подія round_end, перевірка фіналу, випадкова подія між раундами. */
async function endRound(ctx) {
  // Усе, що стається далі (round_end, подія між раундами), діє вже на наступний раунд
  ctx.betweenRounds = true;
  await events.triggerBunkerEvent(ctx, 'round_end');
  const round = await currentRoundRow(ctx);
  if (round) {
    round.ended_at = new Date();
    await round.save({ transaction: ctx.transaction, fields: ['ended_at'] });
  }
  if (await checkFinished(ctx)) return;

  const chance = Number(ctx.settings.event_chance_percent ?? 50);
  if (ctx.settings.events_enabled && random() * 100 < chance) {
    const entry = await events.triggerGameEvent(ctx, { source: 'auto' });
    if (entry) {
      if (await checkFinished(ctx)) return;
      await enterPhase(ctx, 'event');
      return;
    }
  }
  await startRound(ctx, ctx.round + 1);
}

/** Гра закінчується, коли живих гравців не більше, ніж місць у бункері. */
async function checkFinished(ctx) {
  const alive = ctx.alive();
  const capacity = Number(ctx.gs.bunker_capacity) || MIN_BUNKER_CAPACITY;
  if (alive.length > capacity && alive.length > 1) return false;
  await finishGame(ctx, 'completed');
  return true;
}

async function finishGame(ctx, reason = 'completed', { messageKey } = {}) {
  if (ctx.lobby.status === 'finished') return;
  const winners = ctx.alive();
  ctx.lobby.status = 'finished';
  ctx.lobby.phase = 'finished';
  ctx.lobby.finished_at = new Date();
  ctx.lobby.timer_ends_at = null;
  ctx.gs.pause = null;
  ctx.gs.pause_votes = null;
  ctx.gs.winners = winners.map((p) => p.id);
  ctx.gs.finish_reason = reason;
  ctx.gs.voluntary_exit = null;

  const round = await currentRoundRow(ctx);
  if (round && !round.ended_at) {
    round.ended_at = new Date();
    round.phase = 'finished';
    await round.save({ transaction: ctx.transaction, fields: ['ended_at', 'phase'] });
  }

  const names = winners.map((p) => p.nickname).join(', ');
  await ctx.message(messageKey || 'chat.system.game_finished', { winners: names }, { type: 'event' });
  ctx.emit('game:finished', { winners: ctx.gs.winners, reason, round: ctx.round });
  const lobbyId = ctx.lobbyId;
  ctx.after(() => timerService.clear(lobbyId));
}

/** Перехід до наступної фази (таймер без ведучого або дія ведучого). */
async function advance(ctx) {
  switch (ctx.lobby.phase) {
    case 'discussion':
      // toVoting спершу відкриває випадкові характеристики тим, хто не виконав норму раунду
      await toVoting(ctx);
      return;
    case 'reveal':
      await toVoting(ctx);
      return;
    case 'voting':
      await closeVoting(ctx);
      return;
    case 'result':
      await applyVerdict(ctx);
      if (await checkFinished(ctx)) return;
      await endRound(ctx);
      return;
    case 'event':
      if (ctx.gs.voluntary_exit) ctx.gs.voluntary_exit.open = false;
      if (await checkFinished(ctx)) return;
      await startRound(ctx, ctx.round + 1);
      return;
    default:
      throw new AppError(409, 'errors.wrong_phase');
  }
}

/** Підсумок голосів обговорення для всіх (лічильники також є в lobby:state). */
function emitDiscussionVotes(ctx) {
  const { open, eligible, needed, skip, extra_reveal: extra } = discussionVotes.ctxSummary(ctx);
  ctx.emit('game:discussion-votes', {
    round: ctx.round,
    open,
    eligible,
    needed,
    skip: { votes: skip.votes, needed },
    extra_reveal: { votes: extra.votes, needed, used: extra.used },
  });
}

/**
 * Пороги голосувань обговорення (в обох режимах): додаткове розкриття й достроковий перехід до голосування.
 * Викликається після кожного голосу та після зміни складу (вибуття, вихід, відключення).
 * @returns {Promise<boolean>} true, якщо фазу обговорення завершено достроково
 */
async function applyDiscussionVotes(ctx) {
  if (ctx.lobby.status === 'finished' || ctx.lobby.phase !== 'discussion') return false;
  const { extraActivated, skip } = await discussionVotes.checkThresholds(ctx);
  if (extraActivated) {
    // Норма розкриттів зросла до 2 — додаємо час на обговорення (на паузі — до збереженого залишку)
    pause.shiftTimer(ctx, discussionVotes.EXTRA_REVEAL_BONUS_SECONDS * 1000);
    ctx.emit('game:extra-reveal-activated', {
      round: ctx.round,
      limit: reveal.revealLimit(ctx),
      added_seconds: discussionVotes.EXTRA_REVEAL_BONUS_SECONDS,
      timer_ends_at: ctx.lobby.timer_ends_at ? new Date(ctx.lobby.timer_ends_at).toISOString() : null,
    });
  }
  if (!skip) return false;
  // Новий таймер голосування замінює таймер обговорення (timerService.schedule очищає попередній),
  // а застаріле спрацювання таймера обговорення onTimer ігнорує за фазою й часом
  await toVoting(ctx);
  return true;
}

/** Ранні переходи без ведучого: усі розкрили характеристики / усі проголосували. */
async function autoProgress(ctx) {
  if (ctx.lobby.status === 'finished') return;
  if (ctx.lobby.phase === 'discussion' && (await applyDiscussionVotes(ctx))) return;
  if (!isAuto(ctx)) return;
  // Склад змінився (вибув / відключився гравець) — поріг голосів за паузу перевіряємо повторно
  if (pause.PAUSABLE_PHASES.includes(ctx.lobby.phase)) await pause.applyVotes(ctx);
  if (ctx.lobby.phase === 'reveal' && !reveal.pendingRevealers(ctx).length) {
    await toVoting(ctx);
  } else if (ctx.lobby.phase === 'voting' && (await voting.allVoted(ctx))) {
    await ctx.message('chat.system.all_voted');
    await closeVoting(ctx);
  }
}

// ───────────────────────── точки входу ─────────────────────────

function actorOf(ctx, user) {
  const player = ctx.byUser(user.id);
  if (!player) throw new AppError(403, 'errors.not_in_lobby');
  return player;
}

function requireGameHost(ctx, user) {
  const player = actorOf(ctx, user);
  if (!ctx.isGameHost(player)) throw new AppError(403, 'errors.not_host');
  return player;
}

/** Спрацювання серверного таймера. Застарілі таймери (інша фаза/час) ігноруються. */
async function onTimer(lobbyId, phase, endsAtIso) {
  await runGame(lobbyId, async (ctx) => {
    if (ctx.lobby.phase !== phase) return;
    if (!ctx.lobby.timer_ends_at || new Date(ctx.lobby.timer_ends_at).toISOString() !== endsAtIso) return;
    // На паузі timer_ends_at — дедлайн запобіжника: знімаємо паузу, фазу не завершуємо
    if (pause.isPaused(ctx.gs)) {
      await pause.resume(ctx, { messageKey: 'chat.system.timer_auto_resumed', params: { minutes: Math.round(pause.AUTO_RESUME_MS / 60000) } });
      return;
    }
    ctx.emit('game:timer-end', { phase, round: ctx.round });
    if (!isAuto(ctx)) {
      ctx.gs.timer_expired = true;
      return;
    }
    await advance(ctx);
  }).catch((err) => {
    if (err instanceof AppError && ['errors.game_not_started', 'errors.lobby_finished', 'errors.lobby_not_found'].includes(err.code)) return;
    throw err;
  });
}

async function reveal_(user, lobbyId, attribute) {
  return runGame(lobbyId, async (ctx) => {
    const result = await reveal.playerReveal(ctx, actorOf(ctx, user), attribute);
    await autoProgress(ctx);
    return result;
  });
}

async function vote(user, lobbyId, targetId) {
  return runGame(lobbyId, async (ctx) => {
    const result = await voting.castVote(ctx, actorOf(ctx, user), targetId);
    await autoProgress(ctx);
    return result;
  });
}

async function useActionCard(user, lobbyId, playerCardId, params) {
  return runGame(lobbyId, async (ctx) => {
    const result = await actionCards.useActionCard(ctx, actorOf(ctx, user), playerCardId, params);
    if (ctx.gs.pending_card_revote) {
      const { keep_action_effects: keep, slots } = ctx.gs.pending_card_revote;
      ctx.gs.pending_card_revote = null;
      await startRevote(ctx, { candidates: null, slots: Math.max(1, slots), certain: [] }, {
        keepActionEffects: keep,
        countTowardsLimit: false,
      });
    } else if (ctx.lobby.status !== 'finished') {
      if (await checkFinished(ctx)) return result;
      await autoProgress(ctx);
    }
    return result;
  });
}

/** Добровільний вихід під час події «Доброволець» (voluntary_exit). */
async function volunteer(user, lobbyId, { chosenPlayerId } = {}) {
  return runGame(lobbyId, async (ctx) => {
    const player = actorOf(ctx, user);
    const window = ctx.gs.voluntary_exit;
    if (!window || !window.open) throw new AppError(409, 'errors.wrong_phase');
    if (!ctx.isAlive(player) || player.status !== 'active') throw new AppError(403, 'errors.player_not_active');

    if (window.reward === 'grant_immunity_to_chosen' && chosenPlayerId) {
      const chosen = ctx.player(chosenPlayerId);
      if (chosen && ctx.isAlive(chosen) && chosen.id !== player.id) {
        mods.addImmunity(ctx, chosen.id, {
          type: 'event_immunity',
          until_round: ctx.round + (ctx.lobby.phase === 'event' ? 1 : 0) + window.reward_duration_votes - 1,
          source: 'volunteer',
        });
        await ctx.message('chat.system.card_protect_ally', { nickname: player.nickname, target: chosen.nickname });
      }
    }
    window.open = false;
    await eliminatePlayer(ctx, player, { reason: 'voluntary_exit' });
    // Голосування раунду, до якого відноситься подія, не проводиться
    const votedAlready = ['voting', 'result'].includes(ctx.lobby.phase);
    ctx.gs.skip_vote_round = ctx.lobby.phase === 'event' || votedAlready ? ctx.round + 1 : ctx.round;
    await checkFinished(ctx);
    return { volunteered: true };
  });
}

/** Достроковий перехід до голосування заборонено, доки хтось із живих не виконав норму розкриттів. */
function assertRevealsDone(ctx) {
  const pending = reveal.pendingRevealers(ctx);
  if (pending.length) {
    throw new AppError(409, 'errors.reveals_pending', { count: pending.length, players: pending.map((p) => p.nickname).join(', ') });
  }
}

/**
 * Пауза таймера ведучим (game:pause-timer { paused? }): discussion / voting.
 * paused: true — поставити, false — зняти, без значення — перемкнути.
 */
async function hostPause(user, lobbyId, paused) {
  return runGame(lobbyId, async (ctx) => {
    const host = requireGameHost(ctx, user);
    if (!pause.PAUSABLE_PHASES.includes(ctx.lobby.phase)) throw new AppError(409, 'errors.wrong_phase');
    const target = typeof paused === 'boolean' ? paused : !pause.isPaused(ctx.gs);
    if (target) await pause.pause(ctx, { by: host.id, messageKey: 'chat.system.host_paused' });
    else await pause.resume(ctx, { messageKey: 'chat.system.host_resumed' });
    return { phase: ctx.lobby.phase, ...pause.publicState(ctx.gs, ctx.lobby), timer_ends_at: ctx.lobby.timer_ends_at };
  });
}

/**
 * Голос живого гравця за паузу / продовження (game:pause-vote { vote? }); лише без ведучого.
 * Щойно набрано більшість — пауза ставиться або знімається, голоси скидаються.
 */
async function votePause(user, lobbyId, value, action) {
  return runGame(lobbyId, async (ctx) => {
    const player = actorOf(ctx, user);
    if (!isAuto(ctx)) throw new AppError(403, ctx.isGameHost(player) ? 'errors.use_host_pause' : 'errors.host_controls_pause');
    // Клієнт голосував за «паузу», а гру тим часом уже поставили на паузу (чи навпаки) — голос не переносимо
    const current = pause.isPaused(ctx.gs) ? 'resume' : 'pause';
    if (action && action !== current) {
      return { voted: false, changed: null, stale: true, phase: ctx.lobby.phase, ...pause.publicState(ctx.gs, ctx.lobby), votes: pause.summary(ctx, player.id) };
    }
    const { voted } = pause.castVote(ctx, player, value);
    const changed = await pause.applyVotes(ctx);
    const summary = pause.summary(ctx, player.id);
    ctx.emit('game:pause-votes', { round: ctx.round, phase: ctx.lobby.phase, action: summary.action, votes: summary.votes, needed: summary.needed });
    return { voted: changed ? false : voted, changed, phase: ctx.lobby.phase, ...pause.publicState(ctx.gs, ctx.lobby), votes: summary };
  });
}

async function hostStartVoting(user, lobbyId) {
  return runGame(lobbyId, async (ctx) => {
    requireGameHost(ctx, user);
    if (!['discussion', 'reveal'].includes(ctx.lobby.phase)) throw new AppError(409, 'errors.wrong_phase');
    if (ctx.lobby.phase === 'discussion') assertRevealsDone(ctx);
    await ctx.message('chat.system.host_started_voting');
    await toVoting(ctx);
    return { phase: ctx.lobby.phase };
  });
}

/**
 * Голосування в обговоренні (game:skip-discussion, game:extra-reveal-vote).
 * Ведучий не голосує: його game:skip-discussion одразу переводить гру до голосування.
 * @param {'skip'|'extra'} kind
 * @param {boolean} [value] true — голос «за», false — зняти голос, без значення — перемкнути
 */
async function voteDiscussion(user, lobbyId, kind, value) {
  return runGame(lobbyId, async (ctx) => {
    const player = actorOf(ctx, user);
    if (kind === discussionVotes.KINDS.skip && ctx.isGameHost(player)) {
      if (ctx.lobby.phase !== 'discussion') throw new AppError(409, 'errors.wrong_phase');
      assertRevealsDone(ctx);
      await ctx.message('chat.system.host_skipped_discussion');
      await toVoting(ctx);
      return { skipped: true, phase: ctx.lobby.phase };
    }
    const { voted } = discussionVotes.cast(ctx, player, kind, value);
    const skipped = await applyDiscussionVotes(ctx);
    // Лічильники після перевірки порогів (після активації додаткового розкриття голоси «за» обнулено, used = true)
    if (!skipped) emitDiscussionVotes(ctx);
    const summary = discussionVotes.ctxSummary(ctx, player.id);
    return {
      voted,
      skipped,
      phase: ctx.lobby.phase,
      extra_reveal_used: discussionVotes.extraRevealUsed(ctx.gs, ctx.round),
      reveal_limit: reveal.revealLimit(ctx),
      votes: summary,
    };
  });
}

async function hostNextPhase(user, lobbyId) {
  return runGame(lobbyId, async (ctx) => {
    requireGameHost(ctx, user);
    await ctx.message('chat.system.host_next_phase');
    await advance(ctx);
    return { phase: ctx.lobby.phase };
  });
}

/** Ведучий подовжує (+N) або скорочує (−N) таймер поточної фази. */
async function hostAdjustTimer(user, lobbyId, seconds) {
  return runGame(lobbyId, async (ctx) => {
    requireGameHost(ctx, user);
    const delta = Number(seconds);
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 3600) {
      throw new AppError(422, 'errors.validation', [{ field: 'seconds', code: 'validation.seconds' }]);
    }
    // На паузі змінюється збережений залишок, інакше — timer_ends_at (не менше 5 с до кінця фази)
    pause.shiftTimer(ctx, delta * 1000, { minRemainingMs: 5000 });
    await ctx.message(delta > 0 ? 'chat.system.timer_extended' : 'chat.system.timer_shortened', { seconds: Math.abs(delta) });
    return {
      timer_ends_at: ctx.lobby.timer_ends_at ? new Date(ctx.lobby.timer_ends_at).toISOString() : null,
      ...pause.publicState(ctx.gs, ctx.lobby),
    };
  });
}

async function hostTriggerEvent(user, lobbyId, eventId) {
  return runGame(lobbyId, async (ctx) => {
    requireGameHost(ctx, user);
    if (!['discussion', 'reveal', 'event'].includes(ctx.lobby.phase)) throw new AppError(409, 'errors.wrong_phase');
    const entry = await events.triggerGameEvent(ctx, { eventId: eventId || null, source: 'host' });
    if (!entry) throw new AppError(404, 'errors.not_found');
    await checkFinished(ctx);
    return { event: entry.event.code };
  });
}

async function hostFinish(user, lobbyId) {
  return runGame(lobbyId, async (ctx) => {
    requireGameHost(ctx, user);
    await finishGame(ctx, 'host', { messageKey: 'chat.system.game_finished_by_host' });
    return { finished: true };
  });
}

/** Примусове завершення адміністратором (використовується адмін-API). */
async function adminFinish(lobbyId) {
  return runGame(lobbyId, async (ctx) => {
    await finishGame(ctx, 'admin', { messageKey: 'chat.system.game_finished_by_admin' });
    return { finished: true };
  });
}

/**
 * Після змін складу (відключення, тайм-аут, вихід, ведучий пішов): перевірка фіналу,
 * завершення голосування без відключених і відновлення таймера в автоматичному режимі.
 */
async function checkProgress(lobbyId) {
  try {
    await runGame(lobbyId, async (ctx) => {
      if (await checkFinished(ctx)) return;
      await autoProgress(ctx);
      if (isAuto(ctx) && ctx.gs.timer_expired && ctx.lobby.status !== 'finished') {
        await advance(ctx);
      } else if (ctx.lobby.timer_ends_at && !timerService.has(lobbyId)) {
        const { phase, timer_ends_at: endsAt } = ctx.lobby;
        ctx.after(() => timerService.schedule(lobbyId, phase, endsAt));
      }
    });
  } catch (err) {
    if (err instanceof AppError) return;
    logger.error(`Lobby ${lobbyId}: progress check failed: ${err.stack || err.message}`);
  }
}

module.exports = {
  enterPhase,
  startRound,
  advance,
  finishGame,
  checkFinished,
  eliminatePlayer,
  onTimer,
  reveal: reveal_,
  vote,
  useActionCard,
  volunteer,
  voteDiscussion,
  hostPause,
  votePause,
  hostStartVoting,
  hostNextPhase,
  hostAdjustTimer,
  hostTriggerEvent,
  hostFinish,
  adminFinish,
  checkProgress,
  PHASE_TIMER_KEYS,
};

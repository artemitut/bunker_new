'use strict';

const { GameEvent, BunkerEvent, GameRound } = require('../../../models');
const { weightedPick } = require('../../../utils/random');
const { localizeJson } = require('../../../models/helpers');
const AppError = require('../../../utils/AppError');
const { handlers, passesChance, SUPPORTED_EFFECT_TYPES } = require('./handlers');

/** Публічна частина знімка події (без технічних параметрів імовірності). */
function publicSnapshot(snapshot) {
  const { extra_data: extra, ...rest } = snapshot;
  return { ...rest, extra_data: extra || {} };
}

/** Додаткові тексти з effect_data (*_uk/_en/_de), напр. announcement_*, message_*. */
function extraTexts(effectData) {
  const texts = {};
  for (const key of Object.keys(effectData || {})) {
    const match = /^(.+)_uk$/.exec(key);
    if (match && typeof effectData[key] === 'string') {
      texts[match[1]] = { uk: effectData[key], en: effectData[`${match[1]}_en`], de: effectData[`${match[1]}_de`] };
    }
  }
  return texts;
}

function timesUsed(ctx, kind, code) {
  const counts = (ctx.gs.event_counts || {})[kind] || {};
  return counts[code] || 0;
}

function markUsed(ctx, kind, code) {
  ctx.gs.event_counts = ctx.gs.event_counts || {};
  ctx.gs.event_counts[kind] = ctx.gs.event_counts[kind] || {};
  ctx.gs.event_counts[kind][code] = timesUsed(ctx, kind, code) + 1;
}

/**
 * Виконує обробник, затримуючи його повідомлення чату: спершу йде оголошення події, потім — деталі ефекту.
 * Повертає { outcome, flush }.
 */
async function runHandler(ctx, kind, snapshot, source) {
  const handler = handlers[snapshot.effect_type];
  if (!handler) {
    // Невідомий тип ефекту — подія не застосовується (і не оголошується), щоб не працювати «вхолосту»
    return { outcome: { skipped: true, unsupported: true }, flush: async () => {} };
  }
  const buffered = [];
  const original = ctx.message;
  ctx.message = async (key, params = {}, options = {}) => {
    buffered.push([key, params, options]);
    return null;
  };
  let outcome;
  try {
    outcome = (await handler(ctx, snapshot.effect_data || {}, { kind, source, code: snapshot.code })) || {};
  } finally {
    ctx.message = original;
  }
  return {
    outcome,
    flush: async () => {
      for (const [key, params, options] of buffered) await ctx.message(key, params, options);
    },
  };
}

/**
 * Застосовує подію: обробник за effect_type, журнал у game_state, game_rounds, чат і game:event.
 * Якщо обробник нічого не змінив ({ skipped: true }: немає відповідних гравців, місткість уже на межі тощо),
 * подія не оголошується, не зараховується в max_times_per_game і функція повертає null.
 * @param {'bunker'|'game'} kind
 */
async function applyEvent(ctx, kind, snapshot, { source = 'auto', trigger = null } = {}) {
  const { outcome, flush } = await runHandler(ctx, kind, snapshot, source);
  if (outcome.skipped) return null;
  const effectData = snapshot.effect_data || {};
  markUsed(ctx, kind, snapshot.code);

  const entry = {
    kind,
    trigger,
    source,
    round: ctx.round,
    phase: ctx.lobby.phase,
    event: publicSnapshot(snapshot),
    outcome,
    at: new Date().toISOString(),
  };
  ctx.gs.event_log = [...(ctx.gs.event_log || []), entry];

  const round = await GameRound.findOne({
    where: { lobby_id: ctx.lobbyId, round_number: ctx.round },
    transaction: ctx.transaction,
  });
  if (round) {
    const history = Array.isArray(round.vote_results.events) ? round.vote_results.events : [];
    if (kind === 'game' && snapshot.id && !round.event_id) {
      round.event_id = snapshot.id;
      round.event_snapshot = snapshot;
    }
    round.vote_results = { ...round.vote_results, events: [...history, { kind, code: snapshot.code, trigger, outcome }] };
    round.changed('vote_results', true);
    await round.save({ transaction: ctx.transaction });
  }

  const name = { uk: snapshot.name_uk, en: snapshot.name_en, de: snapshot.name_de };
  await ctx.message(kind === 'bunker' ? 'chat.system.bunker_event_triggered' : 'chat.system.event_triggered', {
    event: name,
    description: { uk: snapshot.description_uk, en: snapshot.description_en, de: snapshot.description_de },
    ...extraTexts(effectData),
  }, { type: 'event' });
  await flush();
  ctx.emit('game:event', { kind, trigger, source, round: ctx.round, event: entry.event, outcome });
  return entry;
}

/**
 * Перевіряє подію бункера цього лобі на тригері (round_start, round_end, vote_start, vote_end, random).
 */
async function triggerBunkerEvent(ctx, trigger) {
  if (!ctx.settings.events_enabled) return null;
  const event = ctx.gs.bunker_event;
  if (!event || event.trigger !== trigger) return null;
  const data = event.effect_data || {};
  if (data.max_times_per_game !== undefined && timesUsed(ctx, 'bunker', event.code) >= Number(data.max_times_per_game)) {
    return null;
  }
  if (!passesChance(data)) return null;
  return applyEvent(ctx, 'bunker', event, { trigger });
}

function withinLimit(ctx, kind, event) {
  const max = (event.effect_data || {}).max_times_per_game;
  return max === undefined || timesUsed(ctx, kind, event.code) < Number(max);
}

/** Активні ігрові події (зважений пул) з урахуванням виключених типів і ліміту повторів. */
async function gameEventPool(ctx, { excludeTypes = [] } = {}) {
  const events = await GameEvent.findAll({ where: { is_active: true }, transaction: ctx.transaction });
  return events.filter((event) => !excludeTypes.includes(event.event_type) && withinLimit(ctx, 'game', event));
}

async function pickGameEvent(ctx, options = {}) {
  return weightedPick(await gameEventPool(ctx, options));
}

/**
 * Пробує події зі зваженого пулу, доки одна не застосується: подія, яка зараз нічого не змінила б
 * (наприклад, «Ресурсна криза» на останньому раунді), замінюється іншою.
 */
async function applyFirstApplicable(ctx, kind, pool, options) {
  const candidates = [...pool];
  while (candidates.length) {
    const event = weightedPick(candidates);
    candidates.splice(candidates.indexOf(event), 1);
    const entry = await applyEvent(ctx, kind, event.toSnapshot(), options);
    if (entry) return entry;
  }
  return null;
}

/** Випадкова (або обрана ведучим) ігрова подія. */
async function triggerGameEvent(ctx, { eventId = null, source = 'auto', excludeTypes = [] } = {}) {
  if (eventId) {
    const event = await GameEvent.findOne({ where: { id: eventId, is_active: true }, transaction: ctx.transaction });
    if (!event) return null;
    const entry = await applyEvent(ctx, 'game', event.toSnapshot(), { source });
    if (!entry) throw new AppError(409, 'errors.event_not_applicable', { event: { uk: event.name_uk, en: event.name_en, de: event.name_de } });
    return entry;
  }
  return applyFirstApplicable(ctx, 'game', await gameEventPool(ctx, { excludeTypes }), { source });
}

/** Випадкова подія бункера з довідника (картка random_event із source=bunker_events). */
async function triggerRandomBunkerEvent(ctx, { ignoreChance = false, source = 'card' } = {}) {
  const events = await BunkerEvent.findAll({ where: { is_active: true }, transaction: ctx.transaction });
  const pool = events.filter((event) => withinLimit(ctx, 'bunker', event));
  if (!pool.length) return null;
  if (!ignoreChance) {
    const probe = weightedPick(pool);
    if (!passesChance(probe.effect_data || {})) return null;
    const entry = await applyEvent(ctx, 'bunker', probe.toSnapshot(), { source });
    if (entry) return entry;
    return applyFirstApplicable(ctx, 'bunker', pool.filter((event) => event !== probe), { source });
  }
  return applyFirstApplicable(ctx, 'bunker', pool, { source });
}

/** Подія для клієнта однією мовою (для журналу без перекладу на клієнті). */
function localizedEvent(entry, locale) {
  return localizeJson(entry.event, locale);
}

module.exports = {
  applyEvent,
  triggerBunkerEvent,
  triggerGameEvent,
  triggerRandomBunkerEvent,
  pickGameEvent,
  localizedEvent,
  SUPPORTED_EFFECT_TYPES,
};

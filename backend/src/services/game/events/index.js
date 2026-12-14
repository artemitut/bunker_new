'use strict';

const { GameEvent, BunkerEvent, GameRound } = require('../../../models');
const { weightedPick } = require('../../../utils/random');
const { localizeJson } = require('../../../models/helpers');
const { handlers, passesChance } = require('./handlers');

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
 * Застосовує подію: обробник за effect_type, журнал у game_state, game_rounds, чат і game:event.
 * @param {'bunker'|'game'} kind
 */
async function applyEvent(ctx, kind, snapshot, { source = 'auto', trigger = null } = {}) {
  const handler = handlers[snapshot.effect_type];
  const effectData = snapshot.effect_data || {};
  const outcome = handler ? await handler(ctx, effectData, { kind, source }) : { unsupported: true };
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

/** Обирає активну ігрову подію (зважено) з урахуванням виключених типів і ліміту повторів. */
async function pickGameEvent(ctx, { excludeTypes = [] } = {}) {
  const events = await GameEvent.findAll({ where: { is_active: true }, transaction: ctx.transaction });
  const pool = events.filter((event) => {
    if (excludeTypes.includes(event.event_type)) return false;
    const max = (event.effect_data || {}).max_times_per_game;
    return max === undefined || timesUsed(ctx, 'game', event.code) < Number(max);
  });
  return weightedPick(pool);
}

/** Випадкова (або обрана ведучим) ігрова подія. */
async function triggerGameEvent(ctx, { eventId = null, source = 'auto', excludeTypes = [] } = {}) {
  let event;
  if (eventId) {
    event = await GameEvent.findOne({ where: { id: eventId, is_active: true }, transaction: ctx.transaction });
  } else {
    event = await pickGameEvent(ctx, { excludeTypes });
  }
  if (!event) return null;
  return applyEvent(ctx, 'game', event.toSnapshot(), { source });
}

/** Випадкова подія бункера з довідника (картка random_event із source=bunker_events). */
async function triggerRandomBunkerEvent(ctx, { ignoreChance = false, source = 'card' } = {}) {
  const events = await BunkerEvent.findAll({ where: { is_active: true }, transaction: ctx.transaction });
  const event = weightedPick(events);
  if (!event) return null;
  const snapshot = event.toSnapshot();
  if (!passesChance(snapshot.effect_data || {}, ignoreChance)) return null;
  return applyEvent(ctx, 'bunker', snapshot, { source });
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
};

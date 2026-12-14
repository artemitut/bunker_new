'use strict';

const models = require('../models');
const AppError = require('../utils/AppError');
const { weightedPick } = require('../utils/random');
const { bunkerCapacity } = require('../utils/capacity');
const { CHARACTER_ATTRIBUTES } = require('../utils/constants');
const characterService = require('./characterService');
const chatService = require('./chatService');
const realtime = require('../socket/realtime');

const { Disaster, BunkerEvent, PlayerCharacter, PlayerActionCard, Skill } = models;

/**
 * Знімок катастрофи для клієнтів: required_skills (коди) доповнюються тримовними назвами
 * навичок у required_skills_info [{ code, name_uk, name_en, name_de }].
 */
async function disasterSnapshot(disaster, transaction) {
  const snapshot = disaster.toSnapshot();
  const codes = Array.isArray(snapshot.required_skills) ? snapshot.required_skills : [];
  if (!codes.length) return { ...snapshot, required_skills_info: [] };
  const skills = await Skill.findAll({ where: { code: codes }, transaction });
  const byCode = new Map(skills.map((skill) => [skill.code, skill]));
  return {
    ...snapshot,
    required_skills_info: codes.map((code) => {
      const skill = byCode.get(code);
      return skill
        ? { code, name_uk: skill.name_uk, name_en: skill.name_en, name_de: skill.name_de }
        : { code, name_uk: code, name_en: code, name_de: code };
    }),
  };
}

/** Учасники гри: усі гравці лобі, крім ведучого в режимі «з ведучим». */
function participantsOf(lobby, players) {
  return players.filter((player) => !(lobby.has_host && player.is_host));
}

/**
 * Старт гри (розділ 5.1, крок 4): вибір катастрофи (зважено), ємність бункера,
 * кількість раундів = гравці − ємність, генерація персонажів і роздача карток дій.
 * Викликається всередині транзакції з заблокованим рядком лобі.
 * Події (game:started, чат, перший раунд) додаються в effects і розсилаються після коміту.
 * @returns {{ startedPayload: object, systemMessages: object[] }}
 */
async function startGame(lobby, players, settings, transaction, effects = []) {
  const participants = participantsOf(lobby, players).sort((a, b) => (a.seat_number || 0) - (b.seat_number || 0));

  const disasters = await Disaster.findAll({ where: { is_active: true }, transaction });
  const disaster = weightedPick(disasters);
  if (!disaster) throw new AppError(409, 'errors.game_content_missing');
  const disasterInfo = await disasterSnapshot(disaster, transaction);

  // Лише реальні учасники (без ведучого): max(2, floor(гравці / 2)), див. utils/capacity.js
  const capacity = bunkerCapacity(participants.length);
  const totalRounds = participants.length - capacity;

  let bunkerEvent = null;
  if (settings.events_enabled) {
    const events = await BunkerEvent.findAll({ where: { is_active: true }, transaction });
    bunkerEvent = weightedPick(events);
  }

  const characters = await characterService.generateCharacters(participants.length, { transaction });
  const hands = await characterService.dealActionCards(participants.length, Number(settings.action_cards_per_player) || 0, {
    transaction,
  });

  for (let i = 0; i < participants.length; i += 1) {
    const player = participants[i];
    await PlayerCharacter.destroy({ where: { player_id: player.id }, transaction });
    await PlayerActionCard.destroy({ where: { player_id: player.id }, transaction });
    await PlayerCharacter.create({ player_id: player.id, ...characters[i] }, { transaction });
    if (hands[i].length) {
      await PlayerActionCard.bulkCreate(
        hands[i].map((card) => ({ player_id: player.id, action_card_id: card.id, card_snapshot: card.toSnapshot() })),
        { transaction }
      );
    }
    player.status = player.disconnected_at ? 'disconnected' : 'active';
    player.revealed_attributes = [];
    player.eliminated_in_round = null;
    await player.save({ transaction });
  }

  const now = new Date();
  lobby.status = 'playing';
  lobby.phase = 'discussion';
  lobby.current_round = 0;
  lobby.total_rounds = totalRounds;
  lobby.disaster_id = disaster.id;
  lobby.bunker_event_id = bunkerEvent ? bunkerEvent.id : null;
  lobby.started_at = now;
  lobby.finished_at = null;
  lobby.game_state = {
    bunker_capacity: capacity,
    initial_player_count: participants.length,
    disaster: disasterInfo,
    bunker_event: bunkerEvent ? bunkerEvent.toSnapshot() : null,
    settings: { ...settings },
    reveal_order: Array.isArray(settings.attribute_reveal_order) ? settings.attribute_reveal_order : [...CHARACTER_ATTRIBUTES],
    round_reveals: {},
    pending_eliminations: 1,
    event_log: [],
  };
  await lobby.save({ transaction });

  // Параметри-об'єкти { uk, en, de } клієнт перекладає мовою користувача
  const systemMessages = [
    await chatService.addSystemMessage(
      lobby.id,
      'chat.system.game_started',
      { disaster: { uk: disaster.name_uk, en: disaster.name_en, de: disaster.name_de } },
      { transaction, type: 'event' }
    ),
    await chatService.addSystemMessage(
      lobby.id,
      'chat.system.bunker_info',
      { capacity, rounds: totalRounds, players: participants.length },
      { transaction }
    ),
    await chatService.addSystemMessage(
      lobby.id,
      'chat.system.cards_dealt',
      { count: Number(settings.action_cards_per_player) || 0 },
      { transaction }
    ),
  ];

  // Перший раунд запускає рушій (фаза обговорення, таймер, події бункера round_start)
  const { GameContext } = require('./game/context');
  const engine = require('./game/engine');
  const characterRows = await PlayerCharacter.findAll({
    where: { player_id: players.map((player) => player.id) },
    transaction,
  });
  const startIndex = effects.length;
  const ctx = new GameContext({
    lobby,
    players,
    characters: new Map(characterRows.map((row) => [row.player_id, row])),
    transaction,
    effects,
  });
  await engine.startRound(ctx, 1);
  await ctx.save();

  const startedPayload = {
    lobby_id: lobby.id,
    disaster: { ...disasterInfo, required_skills: disasterInfo.required_skills_info },
    bunker_capacity: capacity,
    total_rounds: totalRounds,
    current_round: lobby.current_round,
    phase: lobby.phase,
    timer_ends_at: lobby.timer_ends_at ? new Date(lobby.timer_ends_at).toISOString() : null,
  };
  // game:started і стартові повідомлення мають піти клієнтам раніше за події першого раунду
  effects.splice(
    startIndex,
    0,
    () => realtime.toLobby(lobby.id, 'game:started', startedPayload),
    ...systemMessages.map((message) => () => chatService.emitMessage(message))
  );
  return { startedPayload, systemMessages };
}

module.exports = { startGame, participantsOf };

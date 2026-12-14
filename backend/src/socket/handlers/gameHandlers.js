'use strict';

const engine = require('../../services/game/engine');
const chatService = require('../../services/chatService');
const AppError = require('../../utils/AppError');
const { CHARACTER_ATTRIBUTES } = require('../../utils/constants');
const { withAck } = require('../ack');
const { resolveLobbyId } = require('./lobbyHandlers');

function invalid(field, code) {
  return new AppError(422, 'errors.validation', [{ field, code }]);
}

function optionalId(payload, field, aliases = []) {
  const raw = [field, ...aliases].map((key) => payload[key]).find((value) => value !== undefined && value !== null);
  if (raw === undefined) return undefined;
  const id = Number.parseInt(raw, 10);
  if (!Number.isInteger(id) || id <= 0) throw invalid(field, 'validation.player_id');
  return id;
}

function requiredId(payload, field, aliases = [], code = 'validation.player_id') {
  const id = optionalId(payload, field, aliases);
  if (id === undefined) throw invalid(field, code);
  return id;
}

function optionalAttribute(value) {
  if (value === undefined || value === null) return undefined;
  if (!CHARACTER_ATTRIBUTES.includes(value)) throw invalid('attribute', 'validation.attribute');
  return value;
}

function optionalFlag(value) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') throw invalid('vote', 'validation.vote_flag');
  return value;
}

function optionalAttributes(value) {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length > CHARACTER_ATTRIBUTES.length || value.some((a) => !CHARACTER_ATTRIBUTES.includes(a))) {
    throw invalid('attributes', 'validation.attribute');
  }
  return value;
}

/**
 * Ігрові події клієнта (розділ 9) + керування ведучого і чат.
 * Кожна подія повертає ack { success, data | error }.
 */
function registerGameHandlers(socket, limiter) {
  const { user } = socket.data;
  const on = (event, handler) => socket.on(event, withAck(socket, limiter, handler));

  on('game:reveal', async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    return engine.reveal(user, lobbyId, optionalAttribute(payload.attribute));
  });

  on('game:vote', async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    return engine.vote(user, lobbyId, requiredId(payload, 'targetId', ['target_id']));
  });

  on('game:use-action-card', async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    const cardId = requiredId(payload, 'cardId', ['card_id'], 'validation.card_id');
    return engine.useActionCard(user, lobbyId, cardId, {
      targetId: optionalId(payload, 'targetId', ['target_id']),
      secondTargetId: optionalId(payload, 'secondTargetId', ['second_target_id']),
      attribute: optionalAttribute(payload.attribute),
      attributes: optionalAttributes(payload.attributes),
    });
  });

  // Голос за достроковий перехід до голосування (ведучий — миттєвий перехід); { vote?: boolean }
  on('game:skip-discussion', async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    return engine.voteDiscussion(user, lobbyId, 'skip', optionalFlag(payload.vote));
  });

  // Голос за додаткове відкриття характеристики в цьому раунді; { vote?: boolean }
  on('game:extra-reveal-vote', async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    return engine.voteDiscussion(user, lobbyId, 'extra', optionalFlag(payload.vote));
  });

  // Пауза ведучим: { paused?: boolean }
  on('game:pause-timer', async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    if (payload.paused !== undefined && payload.paused !== null && typeof payload.paused !== 'boolean') {
      throw invalid('paused', 'validation.pause_flag');
    }
    return engine.hostPause(user, lobbyId, payload.paused === null ? undefined : payload.paused);
  });

  // Голос за паузу / продовження (без ведучого): { vote?: boolean }
  on('game:pause-vote', async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    if (payload.action !== undefined && payload.action !== null && !['pause', 'resume'].includes(payload.action)) {
      throw invalid('action', 'validation.pause_action');
    }
    return engine.votePause(user, lobbyId, optionalFlag(payload.vote), payload.action || undefined);
  });

  on('game:volunteer', async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    return engine.volunteer(user, lobbyId, { chosenPlayerId: optionalId(payload, 'chosenPlayerId', ['chosen_player_id']) });
  });

  on('game:start-voting', async (payload) => engine.hostStartVoting(user, await resolveLobbyId(socket, payload)));

  on('game:next-phase', async (payload) => engine.hostNextPhase(user, await resolveLobbyId(socket, payload)));

  on('game:adjust-timer', async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    const seconds = Number(payload.seconds);
    if (!Number.isInteger(seconds) || seconds === 0) throw invalid('seconds', 'validation.seconds');
    return engine.hostAdjustTimer(user, lobbyId, seconds);
  });

  on('game:trigger-event', async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    return engine.hostTriggerEvent(user, lobbyId, optionalId(payload, 'eventId', ['event_id']));
  });

  on('game:finish', async (payload) => engine.hostFinish(user, await resolveLobbyId(socket, payload)));

  on('chat:send', async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    const channel = payload.channel === undefined ? undefined : payload.channel;
    if (channel !== undefined && !['main', 'spectators'].includes(channel)) throw invalid('channel', 'validation.chat_channel');
    return chatService.sendPlayerMessage(user, lobbyId, { content: payload.content ?? payload.text, channel });
  });

  on('chat:history', async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    const channel = payload.channel;
    if (channel !== undefined && !['main', 'spectators'].includes(channel)) throw invalid('channel', 'validation.chat_channel');
    return chatService.getHistory(user, lobbyId, channel);
  });
}

module.exports = { registerGameHandlers };

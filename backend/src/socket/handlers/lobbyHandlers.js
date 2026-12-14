'use strict';

const lobbyService = require('../../services/lobbyService');
const AppError = require('../../utils/AppError');
const { Lobby } = require('../../models');
const { withAck } = require('../ack');
const { lobbyRoom, spectatorsRoom } = require('../realtime');

function parseLobbyId(value) {
  const id = Number.parseInt(value, 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Визначає лобі з payload (lobbyId або code) або з останнього лобі цього сокета. */
async function resolveLobbyId(socket, payload, { allowCode = false } = {}) {
  const fromPayload = parseLobbyId(payload.lobbyId ?? payload.lobby_id);
  if (fromPayload) return fromPayload;
  if (allowCode && typeof payload.code === 'string' && /^[A-Za-z0-9]{6}$/.test(payload.code.trim())) {
    const lobby = await Lobby.findOne({ where: { code: payload.code.trim().toUpperCase() }, attributes: ['id'] });
    if (!lobby) throw new AppError(404, 'errors.lobby_not_found');
    return lobby.id;
  }
  if (socket.data.lobbyId) return socket.data.lobbyId;
  throw new AppError(422, 'errors.validation', [{ field: 'lobbyId', code: 'validation.lobby_id' }]);
}

function parseNickname(value) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.trim().length < 1 || value.trim().length > 32) {
    throw new AppError(422, 'errors.validation', [{ field: 'nickname', code: 'validation.nickname' }]);
  }
  return value.trim();
}

/**
 * Обробники лобі (розділ 9):
 *  lobby:join  { lobbyId | code, nickname? } — вхід або перепідключення; повертає повний стан
 *  lobby:ready { lobbyId?, ready? }
 *  lobby:update-settings { lobbyId?, settings } — правила партії (організатор, до старту)
 *  lobby:leave { lobbyId? }
 *  game:start  { lobbyId? }
 */
function registerLobbyHandlers(socket, limiter) {
  const { user } = socket.data;

  socket.on('lobby:join', withAck(socket, limiter, async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload, { allowCode: true });
    const nickname = parseNickname(payload.nickname);

    // Учасник (зокрема після відключення) повертається у свою кімнату; новий гравець входить у лобі
    const membership = await lobbyService.getLobby(user, lobbyId);
    if (!membership.member) await lobbyService.joinLobby(user, lobbyId, { nickname });

    if (socket.data.lobbyId && socket.data.lobbyId !== lobbyId) {
      socket.leave(lobbyRoom(socket.data.lobbyId));
      socket.leave(spectatorsRoom(socket.data.lobbyId));
    }
    socket.join(lobbyRoom(lobbyId));
    socket.data.lobbyId = lobbyId;

    const state = await lobbyService.attachSocket(user, lobbyId, socket.id);
    // Ведучий (одразу, ще до старту) і вибулі гравці отримують канал спостерігачів
    const me = state.me || {};
    if (me.is_game_host
      || (['playing', 'voting', 'finished'].includes(state.lobby.status) && !['active', 'disconnected'].includes(me.status))) {
      socket.join(spectatorsRoom(lobbyId));
    }
    socket.emit('lobby:state', state);
    return state;
  }));

  socket.on('lobby:ready', withAck(socket, limiter, async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    if (payload.ready !== undefined && typeof payload.ready !== 'boolean') {
      throw new AppError(422, 'errors.validation', [{ field: 'ready', code: 'validation.ready' }]);
    }
    return lobbyService.setReady(user, lobbyId, payload.ready);
  }));

  // { lobbyId?, settings: { discussion_timer_seconds?, vote_timer_seconds?, … } } — лише організатор у waiting
  socket.on('lobby:update-settings', withAck(socket, limiter, async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    return lobbyService.updateSettings(user, lobbyId, payload.settings);
  }));

  socket.on('lobby:leave', withAck(socket, limiter, async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    const result = await lobbyService.leaveLobby(user, lobbyId);
    socket.leave(lobbyRoom(lobbyId));
    socket.leave(spectatorsRoom(lobbyId));
    if (socket.data.lobbyId === lobbyId) socket.data.lobbyId = null;
    return result;
  }));

  socket.on('game:start', withAck(socket, limiter, async (payload) => {
    const lobbyId = await resolveLobbyId(socket, payload);
    return lobbyService.startGame(user, lobbyId);
  }));
}

module.exports = { registerLobbyHandlers, resolveLobbyId };

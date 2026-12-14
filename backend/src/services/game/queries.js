'use strict';

const AppError = require('../../utils/AppError');
const stateService = require('../lobbyStateService');

async function loadForMember(user, lobbyId) {
  const bundle = await stateService.loadLobbyBundle(lobbyId);
  if (!bundle) throw new AppError(404, 'errors.lobby_not_found');
  const me = bundle.players.find((player) => player.user_id === user.id);
  if (!me) throw new AppError(403, 'errors.not_in_lobby');
  if (bundle.lobby.status === 'waiting') throw new AppError(409, 'errors.game_not_started');
  return { bundle, me };
}

/** GET /game/:id/my-character — власний персонаж і картки дій (лише власнику). */
async function myCharacter(user, lobbyId) {
  const { bundle } = await loadForMember(user, lobbyId);
  const state = await stateService.buildState(bundle, user.id);
  return {
    player_id: state.me.player_id,
    status: state.me.status,
    character: state.me.character,
    revealed_attributes: (state.players.find((p) => p.id === state.me.player_id) || {}).revealed_attributes || [],
    revealed_this_round: state.me.revealed_this_round,
    next_reveal: state.me.next_reveal,
    action_cards: state.me.action_cards,
  };
}

/** GET /game/:id/votes — голоси поточного раунду з урахуванням анонімності. */
async function votes(user, lobbyId) {
  const { bundle } = await loadForMember(user, lobbyId);
  const state = await stateService.buildState(bundle, user.id);
  return state.vote;
}

module.exports = { myCharacter, votes };

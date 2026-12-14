'use strict';

const { body, param, query } = require('express-validator');
const { CHARACTER_ATTRIBUTES } = require('../utils/constants');

const lobbyId = () => param('id').isInt({ min: 1 }).withMessage('validation.lobby_id').toInt();
const optionalId = (field) => body(field).optional({ values: 'null' }).isInt({ min: 1 }).withMessage('validation.player_id').toInt();

const byId = [lobbyId()];

const vote = [lobbyId(), body('targetId').isInt({ min: 1 }).withMessage('validation.player_id').toInt()];

const reveal = [
  lobbyId(),
  body('attribute').optional({ values: 'null' }).isIn(CHARACTER_ATTRIBUTES).withMessage('validation.attribute'),
];

const actionCard = [
  lobbyId(),
  param('cardId').isInt({ min: 1 }).withMessage('validation.card_id').toInt(),
  optionalId('targetId'),
  optionalId('secondTargetId'),
  body('attribute').optional({ values: 'null' }).isIn(CHARACTER_ATTRIBUTES).withMessage('validation.attribute'),
  body('attributes').optional({ values: 'null' }).isArray({ max: CHARACTER_ATTRIBUTES.length }).withMessage('validation.attribute'),
  body('attributes.*').optional().isIn(CHARACTER_ATTRIBUTES).withMessage('validation.attribute'),
];

const volunteer = [lobbyId(), optionalId('chosenPlayerId')];

const timer = [lobbyId(), body('seconds').isInt({ min: -3600, max: 3600 }).withMessage('validation.seconds').toInt()];

const triggerEvent = [lobbyId(), optionalId('eventId')];

const chatSend = [
  lobbyId(),
  body('content').isString().withMessage('validation.chat_content'),
  body('channel').optional().isIn(['main', 'spectators']).withMessage('validation.chat_channel'),
];

/** Голос у фазі обговорення: vote = true / false; без vote — перемкнути. */
const discussionVote = [
  lobbyId(),
  body('vote').optional({ values: 'null' }).isBoolean({ strict: true }).withMessage('validation.vote_flag'),
];

/** Пауза ведучим: paused = true / false; без значення — перемкнути. */
const pauseTimer = [
  lobbyId(),
  body('paused').optional({ values: 'null' }).isBoolean({ strict: true }).withMessage('validation.pause_flag'),
];

/** Голос за паузу / продовження: vote? — як у discussionVote; action? — за що саме голосує клієнт. */
const pauseVote = [
  lobbyId(),
  body('vote').optional({ values: 'null' }).isBoolean({ strict: true }).withMessage('validation.vote_flag'),
  body('action').optional({ values: 'null' }).isIn(['pause', 'resume']).withMessage('validation.pause_action'),
];

const chatHistory = [lobbyId(), query('channel').optional().isIn(['main', 'spectators']).withMessage('validation.chat_channel')];

module.exports = { byId, vote, reveal, actionCard, volunteer, timer, triggerEvent, discussionVote, pauseTimer, pauseVote, chatSend, chatHistory };

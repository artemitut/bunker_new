'use strict';

const express = require('express');
const lobbyService = require('../services/lobbyService');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { lobbyCreateLimiter } = require('../middleware/rateLimiters');
const rules = require('../validators/lobby');

const router = express.Router();

router.use(authenticate);

router.post('/', lobbyCreateLimiter, validate(rules.create), async (req, res) => {
  const state = await lobbyService.createLobby(req.user, req.validated);
  res.status(201).json({ success: true, data: state });
});

/** Поточне активне лобі користувача (null, якщо немає) — для відновлення після перезавантаження сторінки. */
router.get('/current', async (req, res) => {
  res.json({ success: true, data: await lobbyService.getCurrentLobby(req.user) });
});

router.get('/code/:code', validate(rules.byCode), async (req, res) => {
  res.json({ success: true, data: await lobbyService.getLobbyByCode(req.validated.code) });
});

router.get('/:id', validate(rules.byId), async (req, res) => {
  res.json({ success: true, data: await lobbyService.getLobby(req.user, req.validated.id) });
});

router.post('/:id/join', validate(rules.join), async (req, res) => {
  const { id, nickname } = req.validated;
  res.json({ success: true, data: await lobbyService.joinLobby(req.user, id, { nickname }) });
});

router.post('/:id/ready', validate(rules.ready), async (req, res) => {
  res.json({ success: true, data: await lobbyService.setReady(req.user, req.validated.id, req.validated.ready) });
});

// Правила партії: змінює лише організатор у кімнаті очікування (тіло — об'єкт змін, напр. { "minPlayers": 5 })
router.patch('/:id/settings', validate(rules.byId), async (req, res) => {
  const body = req.body || {};
  const input = body.settings && typeof body.settings === 'object' && Object.keys(body).length === 1 ? body.settings : body;
  res.json({ success: true, data: await lobbyService.updateSettings(req.user, req.validated.id, input) });
});

router.post('/:id/start', validate(rules.byId), async (req, res) => {
  res.json({ success: true, data: await lobbyService.startGame(req.user, req.validated.id) });
});

router.post('/:id/leave', validate(rules.byId), async (req, res) => {
  res.json({ success: true, data: await lobbyService.leaveLobby(req.user, req.validated.id) });
});

module.exports = router;

'use strict';

const express = require('express');
const engine = require('../services/game/engine');
const queries = require('../services/game/queries');
const actionCardCatalog = require('../services/actionCardCatalog');
const chatService = require('../services/chatService');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const rules = require('../validators/game');

/**
 * /api/game — ті самі services, що й Socket.IO-обробники.
 */
const router = express.Router();
router.use(authenticate);

const ok = (res, data) => res.json({ success: true, data });

// Довідник усіх активних карток дій (для гравців, гостей, ведучого й спостерігачів).
// Оголошено до маршрутів /:id, щоб «action-cards» не сприймався як id лобі.
router.get('/action-cards', async (req, res) => {
  ok(res, await actionCardCatalog.listActionCards());
});

router.get('/:id/my-character', validate(rules.byId), async (req, res) => {
  ok(res, await queries.myCharacter(req.user, req.validated.id));
});

router.get('/:id/votes', validate(rules.byId), async (req, res) => {
  ok(res, await queries.votes(req.user, req.validated.id));
});

router.post('/:id/reveal', validate(rules.reveal), async (req, res) => {
  ok(res, await engine.reveal(req.user, req.validated.id, req.validated.attribute));
});

router.post('/:id/vote', validate(rules.vote), async (req, res) => {
  ok(res, await engine.vote(req.user, req.validated.id, req.validated.targetId));
});

router.post('/:id/action-card/:cardId', validate(rules.actionCard), async (req, res) => {
  const { id, cardId, ...params } = req.validated;
  ok(res, await engine.useActionCard(req.user, id, cardId, params));
});

// Голосування в обговоренні; для ведучого skip-discussion — миттєвий перехід до голосування
router.post('/:id/skip-discussion', validate(rules.discussionVote), async (req, res) => {
  ok(res, await engine.voteDiscussion(req.user, req.validated.id, 'skip', req.validated.vote));
});

router.post('/:id/extra-reveal', validate(rules.discussionVote), async (req, res) => {
  ok(res, await engine.voteDiscussion(req.user, req.validated.id, 'extra', req.validated.vote));
});

// Пауза таймера discussion / voting: ведучий ставить і знімає, без ведучого — голосування більшістю
router.post('/:id/pause', validate(rules.pauseTimer), async (req, res) => {
  ok(res, await engine.hostPause(req.user, req.validated.id, req.validated.paused));
});

router.post('/:id/pause-vote', validate(rules.pauseVote), async (req, res) => {
  ok(res, await engine.votePause(req.user, req.validated.id, req.validated.vote, req.validated.action));
});

router.post('/:id/volunteer', validate(rules.volunteer), async (req, res) => {
  ok(res, await engine.volunteer(req.user, req.validated.id, { chosenPlayerId: req.validated.chosenPlayerId }));
});

// ── Керування ведучого (розділ 5.3) ──
router.post('/:id/start-voting', validate(rules.byId), async (req, res) => {
  ok(res, await engine.hostStartVoting(req.user, req.validated.id));
});

router.post('/:id/next-phase', validate(rules.byId), async (req, res) => {
  ok(res, await engine.hostNextPhase(req.user, req.validated.id));
});

router.post('/:id/timer', validate(rules.timer), async (req, res) => {
  ok(res, await engine.hostAdjustTimer(req.user, req.validated.id, req.validated.seconds));
});

router.post('/:id/event', validate(rules.triggerEvent), async (req, res) => {
  ok(res, await engine.hostTriggerEvent(req.user, req.validated.id, req.validated.eventId));
});

router.post('/:id/finish', validate(rules.byId), async (req, res) => {
  ok(res, await engine.hostFinish(req.user, req.validated.id));
});

// ── Чат ──
router.get('/:id/chat', validate(rules.chatHistory), async (req, res) => {
  ok(res, await chatService.getHistory(req.user, req.validated.id, req.validated.channel));
});

router.post('/:id/chat', validate(rules.chatSend), async (req, res) => {
  ok(res, await chatService.sendPlayerMessage(req.user, req.validated.id, req.validated));
});

module.exports = router;

'use strict';

const express = require('express');
const healthRouter = require('./health');
const authRouter = require('./auth');
const lobbyRouter = require('./lobby');
const gameRouter = require('./game');
const adminRouter = require('./admin');
const { apiLimiter } = require('../middleware/rateLimiters');

/**
 * Кореневий роутер API (/api). game — ігрова логіка (Етап 3), admin — адмін-панель (Етап 4).
 */
const router = express.Router();

router.use('/health', healthRouter);
router.use(apiLimiter);
router.use('/auth', authRouter);
router.use('/lobby', lobbyRouter);
router.use('/game', gameRouter);
router.use('/admin', adminRouter);

module.exports = router;

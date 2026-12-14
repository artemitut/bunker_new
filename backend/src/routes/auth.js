'use strict';

const express = require('express');
const authService = require('../services/authService');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { authLimiter, guestLimiter } = require('../middleware/rateLimiters');
const rules = require('../validators/auth');

const router = express.Router();

router.post('/register', authLimiter, validate(rules.register), async (req, res) => {
  res.status(201).json({ success: true, data: await authService.register(req.validated) });
});

router.post('/login', authLimiter, validate(rules.login), async (req, res) => {
  res.json({ success: true, data: await authService.login(req.validated) });
});

router.post('/guest', guestLimiter, validate(rules.guest), async (req, res) => {
  res.status(201).json({ success: true, data: await authService.guest(req.validated) });
});

router.get('/me', authenticate, async (req, res) => {
  res.json({ success: true, data: { user: req.user.toPublicJSON() } });
});

router.patch('/me', authenticate, validate(rules.updateMe), async (req, res) => {
  res.json({ success: true, data: { user: await authService.updateProfile(req.user, req.validated) } });
});

module.exports = router;

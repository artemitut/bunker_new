'use strict';

const express = require('express');
const validate = require('../middleware/validate');
const { authenticate, requireAdmin } = require('../middleware/auth');
const rules = require('../validators/admin');
const { DICTIONARY_KEYS, SCHEMAS, publicSchema } = require('../services/admin/dictionarySchemas');
const dictionaryAdmin = require('../services/admin/dictionaryAdminService');
const settingsAdmin = require('../services/admin/settingsAdminService');
const lobbyAdmin = require('../services/admin/lobbyAdminService');
const userAdmin = require('../services/admin/userAdminService');
const statsAdmin = require('../services/admin/statsAdminService');
const { LOCALES, RARITIES, LOBBY_STATUSES, GAME_PHASES, USER_ROLES, SETTING_CATEGORIES } = require('../utils/constants');

/**
 * Адмін-API (/api/admin/*, розділи 10–11 специфікації). Усі маршрути — лише для role = admin;
 * роль перевіряється за БД на кожному запиті (middleware/auth.js).
 */
const router = express.Router();

router.use(authenticate, requireAdmin);

// Заборона кешування відповідей з адмінки
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

/** Опис довідників і перелічень для побудови таблиць і форм адмін-панелі. */
router.get('/meta', (req, res) => {
  res.json({
    success: true,
    data: {
      locales: [...LOCALES],
      rarities: [...RARITIES],
      lobby_statuses: [...LOBBY_STATUSES],
      game_phases: [...GAME_PHASES],
      user_roles: [...USER_ROLES],
      setting_categories: [...SETTING_CATEGORIES],
      dictionaries: DICTIONARY_KEYS.map((key) => publicSchema(SCHEMAS[key])),
    },
  });
});

// ───────────────────────── довідники ─────────────────────────
for (const key of DICTIONARY_KEYS) {
  const base = `/${key}`;

  router.get(base, validate(rules.dictionaryList), async (req, res) => {
    res.json({ success: true, data: await dictionaryAdmin.list(key, req.query) });
  });

  router.get(`${base}/:id`, validate(rules.byId), async (req, res) => {
    res.json({ success: true, data: await dictionaryAdmin.get(key, req.validated.id) });
  });

  router.post(base, async (req, res) => {
    res.status(201).json({ success: true, data: await dictionaryAdmin.create(key, req.body, req.user) });
  });

  router.put(`${base}/:id`, validate(rules.byId), async (req, res) => {
    res.json({ success: true, data: await dictionaryAdmin.update(key, req.validated.id, req.body, req.user, { partial: false }) });
  });

  router.patch(`${base}/:id`, validate(rules.byId), async (req, res) => {
    res.json({ success: true, data: await dictionaryAdmin.update(key, req.validated.id, req.body, req.user, { partial: true }) });
  });

  router.delete(`${base}/:id`, validate(rules.byId), async (req, res) => {
    res.json({ success: true, data: await dictionaryAdmin.remove(key, req.validated.id, req.user) });
  });
}

// ───────────────────────── налаштування ─────────────────────────
router.get('/settings', async (req, res) => {
  res.json({ success: true, data: await settingsAdmin.list() });
});

router.put('/settings', async (req, res) => {
  res.json({ success: true, data: await settingsAdmin.update(req.body, req.user) });
});

// ───────────────────────── лобі ─────────────────────────
router.get('/lobbies', validate(rules.lobbyList), async (req, res) => {
  res.json({ success: true, data: await lobbyAdmin.list(req.query) });
});

router.post('/lobbies/:id/finish', validate(rules.byId), async (req, res) => {
  res.json({ success: true, data: await lobbyAdmin.finish(req.validated.id, req.user) });
});

router.delete('/lobbies/:id', validate(rules.byId), async (req, res) => {
  res.json({ success: true, data: await lobbyAdmin.remove(req.validated.id, req.user) });
});

// ───────────────────────── користувачі та статистика ─────────────────────────
router.get('/users', validate(rules.userList), async (req, res) => {
  res.json({ success: true, data: await userAdmin.list(req.query) });
});

router.patch('/users/:id', validate(rules.userUpdate), async (req, res) => {
  const { id, role, is_active: isActive } = req.validated;
  res.json({ success: true, data: await userAdmin.update(id, { role, is_active: isActive }, req.user) });
});

router.get('/stats', async (req, res) => {
  res.json({ success: true, data: await statsAdmin.getStats() });
});

module.exports = router;

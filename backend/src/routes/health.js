'use strict';

const express = require('express');
const { checkDatabase } = require('../config/database');
const pkg = require('../../../package.json');

const router = express.Router();
const startedAt = Date.now();

/**
 * GET /api/health — перевірка стану для Docker / Nginx.
 * 200, якщо база даних доступна; 503 — якщо ні.
 */
router.get('/', async (req, res) => {
  const body = {
    status: 'ok',
    version: pkg.version,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    timestamp: new Date().toISOString(),
    database: { ok: false },
  };
  try {
    body.database = await checkDatabase();
    res.json(body);
  } catch (err) {
    body.status = 'degraded';
    body.database = { ok: false, error: 'unavailable' };
    req.log.warn(`Health check: database unavailable (${err.message})`);
    res.status(503).json(body);
  }
});

module.exports = router;

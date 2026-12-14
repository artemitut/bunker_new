'use strict';

const { Server } = require('socket.io');
const config = require('../config');
const logger = require('../utils/logger');
const { resolveUser } = require('../middleware/auth');
const { errorPayload } = require('./ack');
const { createSocketLimiter } = require('./rateLimit');
const realtime = require('./realtime');
const lobbyService = require('../services/lobbyService');
const { registerLobbyHandlers } = require('./handlers/lobbyHandlers');
const { registerGameHandlers } = require('./handlers/gameHandlers');

function corsOrigin() {
  if (!config.corsOrigin || config.corsOrigin === '*') return true;
  return config.corsOrigin.split(',').map((origin) => origin.trim()).filter(Boolean);
}

/**
 * Socket.IO: авторизація JWT у handshake.auth.token, кімнати `user:<id>` і `lobby:<id>`.
 */
function initSocket(httpServer) {
  const io = new Server(httpServer, {
    path: '/socket.io',
    cors: { origin: corsOrigin(), credentials: true },
    pingInterval: 20000,
    pingTimeout: 20000,
    maxHttpBufferSize: 64 * 1024,
    connectionStateRecovery: { maxDisconnectionDuration: 0 },
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth && socket.handshake.auth.token;
      const user = await resolveUser(token);
      socket.data.user = {
        id: user.id,
        username: user.username,
        role: user.role,
        locale: user.locale,
        avatar_color: user.avatar_color,
        is_guest: user.is_guest,
      };
      next();
    } catch (err) {
      const { error } = errorPayload(err);
      const authError = new Error(error.code);
      authError.data = error;
      next(authError);
    }
  });

  io.on('connection', (socket) => {
    const { user } = socket.data;
    const limiter = createSocketLimiter(config.rateLimit.socketEventsPer10s);
    socket.data.lobbyId = null;
    socket.join(realtime.userRoom(user.id));
    logger.debug(`Socket connected: user ${user.id} (${socket.id})`);

    registerLobbyHandlers(socket, limiter);
    registerGameHandlers(socket, limiter);

    socket.on('disconnect', (reason) => {
      logger.debug(`Socket disconnected: user ${user.id} (${socket.id}): ${reason}`);
      if (realtime.isShuttingDown()) return;
      lobbyService.handleSocketDisconnect(socket.id).catch((err) => {
        logger.error(`Socket disconnect handling failed: ${err.stack || err.message}`);
      });
    });
  });

  realtime.setIO(io);
  return io;
}

module.exports = { initSocket };

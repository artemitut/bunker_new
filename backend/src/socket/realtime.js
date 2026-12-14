'use strict';

/**
 * Тонкий шар доступу до Socket.IO для services: HTTP-маршрути й socket-обробники
 * викликають ті самі services, а services розсилають події через цей модуль.
 */

let io = null;
let shuttingDown = false;

const lobbyRoom = (lobbyId) => `lobby:${lobbyId}`;
const userRoom = (userId) => `user:${userId}`;
const spectatorsRoom = (lobbyId) => `lobby:${lobbyId}:spectators`;

function setIO(instance) {
  io = instance;
}

/** Під час зупинки сервера розриви з'єднань не обробляються: після старту їх відновить recoverPresenceAfterRestart. */
function setShuttingDown() {
  shuttingDown = true;
}

function isShuttingDown() {
  return shuttingDown;
}

function getIO() {
  return io;
}

function toLobby(lobbyId, event, payload) {
  if (io) io.to(lobbyRoom(lobbyId)).emit(event, payload);
}

function toUser(userId, event, payload) {
  if (io) io.to(userRoom(userId)).emit(event, payload);
}

/** Додає всі з'єднання користувача до кімнати лобі (наприклад, після входу через HTTP). */
function joinUserToLobby(userId, lobbyId) {
  if (io) io.in(userRoom(userId)).socketsJoin(lobbyRoom(lobbyId));
}

function removeUserFromLobby(userId, lobbyId) {
  if (io) io.in(userRoom(userId)).socketsLeave([lobbyRoom(lobbyId), spectatorsRoom(lobbyId)]);
}

/** Канал спостерігачів: вибулі гравці отримують окремий чат (розділ 9). */
function joinUserToSpectators(userId, lobbyId) {
  if (io) io.in(userRoom(userId)).socketsJoin(spectatorsRoom(lobbyId));
}

function toSpectators(lobbyId, event, payload) {
  if (io) io.to(spectatorsRoom(lobbyId)).emit(event, payload);
}

module.exports = {
  setIO,
  getIO,
  setShuttingDown,
  isShuttingDown,
  toLobby,
  toUser,
  toSpectators,
  joinUserToLobby,
  removeUserFromLobby,
  joinUserToSpectators,
  lobbyRoom,
  userRoom,
  spectatorsRoom,
};

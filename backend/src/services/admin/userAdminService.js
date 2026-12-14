'use strict';

const { Op } = require('sequelize');
const models = require('../../models');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const { USER_ROLES } = require('../../utils/constants');
const realtime = require('../../socket/realtime');

const { sequelize, User, Player, Lobby } = models;

const MAX_LIMIT = 200;
const SORTABLE = new Set(['id', 'username', 'email', 'role', 'is_active', 'last_login', 'created_at']);
const SORT_ATTRIBUTE = { created_at: 'createdAt' };
const ACTIVE_LOBBY_STATUSES = ['waiting', 'playing', 'voting'];

function serializeUser(user, extra = {}) {
  return { ...user.toPublicJSON(), created_at: user.createdAt, updated_at: user.updatedAt, ...extra };
}

/**
 * GET /admin/users — пошук за іменем/поштою; фільтри role, status (active|blocked), guests (include|exclude|only).
 */
async function list(query = {}) {
  const where = {};
  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 100) : '';
  if (search) {
    const pattern = `%${search.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
    const or = [{ username: { [Op.iLike]: pattern } }, { email: { [Op.iLike]: pattern } }];
    if (/^\d+$/.test(search)) or.push({ id: Number(search) });
    where[Op.or] = or;
  }
  if (USER_ROLES.includes(query.role)) where.role = query.role;
  if (query.status === 'active') where.is_active = true;
  else if (query.status === 'blocked') where.is_active = false;
  if (query.guests === 'exclude') where.is_guest = false;
  else if (query.guests === 'only') where.is_guest = true;

  const limit = Math.min(Math.max(Number.parseInt(query.limit, 10) || 50, 1), MAX_LIMIT);
  const page = Math.max(Number.parseInt(query.page, 10) || 1, 1);
  const sort = SORTABLE.has(query.sort) ? query.sort : 'created_at';
  const order = String(query.order).toLowerCase() === 'asc' ? 'ASC' : 'DESC';

  const { rows, count } = await User.findAndCountAll({
    where,
    order: [[SORT_ATTRIBUTE[sort] || sort, `${order} NULLS LAST`], ['id', 'DESC']],
    limit,
    offset: (page - 1) * limit,
  });

  // Поточні активні лобі користувачів сторінки (для колонки «у грі»)
  const memberships = rows.length
    ? await Player.findAll({
      where: { user_id: rows.map((u) => u.id) },
      attributes: ['user_id', 'status'],
      include: [{ model: Lobby, as: 'lobby', attributes: ['id', 'code', 'status'], where: { status: ACTIVE_LOBBY_STATUSES } }],
    })
    : [];
  const lobbyByUser = new Map();
  for (const m of memberships) {
    if (!lobbyByUser.has(m.user_id)) lobbyByUser.set(m.user_id, { id: m.lobby.id, code: m.lobby.code, status: m.lobby.status });
  }

  return {
    items: rows.map((user) => serializeUser(user, { current_lobby: lobbyByUser.get(user.id) || null })),
    total: count,
    page,
    limit,
    pages: Math.max(1, Math.ceil(count / limit)),
  };
}

/**
 * PATCH /admin/users/:id — { is_active?, role? }.
 * Адміністратор не може змінити власну роль чи заблокувати себе; не можна позбутися останнього активного адміна;
 * гостьовий акаунт (без пароля) не може стати адміністратором.
 * Заблокований користувач одразу втрачає з'єднання Socket.IO; JWT перевіряє is_active на кожному запиті.
 */
async function update(userId, changes, admin) {
  const updated = await sequelize.transaction(async (transaction) => {
    const user = await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!user) throw new AppError(404, 'errors.not_found');

    const touchesRole = changes.role !== undefined && changes.role !== user.role;
    const touchesActive = changes.is_active !== undefined && changes.is_active !== user.is_active;
    if (!touchesRole && !touchesActive) return { user, changed: [] };

    if (user.id === admin.id) throw new AppError(409, 'admin.users.cannot_change_self');
    if (touchesRole && changes.role === 'admin' && user.is_guest) throw new AppError(409, 'admin.users.guest_cannot_be_admin');

    const losesAdmin = user.role === 'admin' && user.is_active && ((touchesRole && changes.role !== 'admin') || (touchesActive && !changes.is_active));
    if (losesAdmin) {
      const otherAdmins = await User.count({ where: { role: 'admin', is_active: true, id: { [Op.ne]: user.id } }, transaction });
      if (otherAdmins === 0) throw new AppError(409, 'admin.users.last_admin');
    }

    const changed = [];
    if (touchesRole) {
      user.role = changes.role;
      changed.push('role');
    }
    if (touchesActive) {
      user.is_active = changes.is_active;
      changed.push('is_active');
    }
    await user.save({ transaction, fields: changed });
    return { user, changed };
  });

  if (updated.changed.includes('is_active') && !updated.user.is_active) {
    const io = realtime.getIO();
    if (io) io.in(realtime.userRoom(updated.user.id)).disconnectSockets(true);
  }
  if (updated.changed.length) {
    logger.info(`Admin ${admin.username}: updated user ${updated.user.username} [${updated.changed.map((f) => `${f}=${updated.user[f]}`).join(', ')}]`);
  }
  return serializeUser(updated.user);
}

module.exports = { list, update };

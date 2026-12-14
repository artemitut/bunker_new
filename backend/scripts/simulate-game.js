#!/usr/bin/env node
'use strict';

/**
 * CLI-симулятор повної гри «Бункер».
 *
 * Підключається до ЗАПУЩЕНОГО сервера через HTTP (fetch) і socket.io-client, реєструє (або авторизує)
 * тестових гравців, створює лобі без ведучого, приєднує всіх за кодом, натискає «Готовий» і грає до фіналу:
 * розкриває характеристики, використовує картки дій, голосує, а вибулі гравці переходять у режим
 * спостерігача і пишуть у чат спостерігачів. Кожен крок виводиться кольоровим логом.
 *
 * Використання:
 *   npm run simulate -- [параметри]
 *   node backend/scripts/simulate-game.js --url http://localhost:3000 --players 6 --fast
 *
 * Параметри (також через змінні середовища):
 *   --url <адреса>         адреса сервера (SIM_URL, інакше http://localhost:${PORT || 3000})
 *   --players <4..16>      кількість гравців (SIM_PLAYERS, 6)
 *   --prefix <рядок>       префікс логінів гравців (SIM_PREFIX, "sim")
 *   --password <пароль>    пароль тестових гравців (SIM_PASSWORD, "simulate123")
 *   --lang <uk|en|de>      мова логу (SIM_LANG, uk)
 *   --cards <0..1>         імовірність, що гравець зіграє картку в раунді (SIM_CARD_CHANCE, 0.6)
 *   --timeout <хвилини>    аварійна зупинка (SIM_TIMEOUT_MIN, 45)
 *   --fast                 скоротити таймери до мінімальних значень на час старту гри
 *                          (потрібен адміністратор: ADMIN_USERNAME / ADMIN_PASSWORD або --admin-user / --admin-pass).
 *                          Налаштування гри «заморожуються» на старті, тож глобальні значення одразу відновлюються.
 *   --no-color             без ANSI-кольорів (також NO_COLOR=1)
 *   --help                 довідка
 */

const fs = require('fs');
const path = require('path');

require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

let ioClient;
try {
  ({ io: ioClient } = require('socket.io-client'));
} catch (err) {
  process.stderr.write('socket.io-client is not installed. Run "npm install" (devDependencies) first.\n');
  process.exit(1);
}

// ───────────────────────── параметри ─────────────────────────

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const [name, inline] = token.slice(2).split('=');
    if (inline !== undefined) args[name] = inline;
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) { args[name] = argv[i + 1]; i += 1; }
    else args[name] = true;
  }
  return args;
}

const ARGS = parseArgs(process.argv.slice(2));
if (ARGS.help) {
  const source = fs.readFileSync(__filename, 'utf8');
  const doc = source.slice(source.indexOf('/**'), source.indexOf('*/') + 2);
  process.stdout.write(`${doc.replace(/^\s*\/?\*+\/?/gm, '').trim()}\n`);
  process.exit(0);
}

const OPTIONS = {
  url: String(ARGS.url || process.env.SIM_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, ''),
  players: Number(ARGS.players || process.env.SIM_PLAYERS || 6),
  prefix: String(ARGS.prefix || process.env.SIM_PREFIX || 'sim'),
  password: String(ARGS.password || process.env.SIM_PASSWORD || 'simulate123'),
  lang: String(ARGS.lang || process.env.SIM_LANG || 'uk'),
  cardChance: Number(ARGS.cards ?? process.env.SIM_CARD_CHANCE ?? 0.6),
  timeoutMin: Number(ARGS.timeout || process.env.SIM_TIMEOUT_MIN || 45),
  fast: Boolean(ARGS.fast) || ['1', 'true'].includes(String(process.env.SIM_FAST)),
  adminUser: String(ARGS['admin-user'] || process.env.ADMIN_USERNAME || 'admin'),
  adminPass: String(ARGS['admin-pass'] || process.env.ADMIN_PASSWORD || ''),
  color: !ARGS['no-color'] && !process.env.NO_COLOR && process.stdout.isTTY !== false,
};

if (!Number.isInteger(OPTIONS.players) || OPTIONS.players < 4 || OPTIONS.players > 16) {
  process.stderr.write('--players must be an integer from 4 to 16\n');
  process.exit(1);
}
if (!['uk', 'en', 'de'].includes(OPTIONS.lang)) {
  process.stderr.write('--lang must be uk, en or de\n');
  process.exit(1);
}
if (!/^[a-zA-Z0-9_]{1,12}$/.test(OPTIONS.prefix)) {
  process.stderr.write('--prefix: 1-12 characters, letters, digits or "_"\n');
  process.exit(1);
}

/** Мінімальні таймери для --fast (не нижче обмежень game_settings.constraints). */
const FAST_SETTINGS = {
  discussion_timer_seconds: 30,
  reveal_timer_seconds: 5,
  vote_timer_seconds: 10,
  result_timer_seconds: 3,
  event_timer_seconds: 3,
};

// ───────────────────────── кольоровий лог ─────────────────────────

const ANSI = {
  reset: '\x1b[0m', bold: '\x1b[1m', dim: '\x1b[2m',
  red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', blue: '\x1b[34m',
  magenta: '\x1b[35m', cyan: '\x1b[36m', white: '\x1b[37m', gray: '\x1b[90m',
};
const paint = (color, text) => (OPTIONS.color ? `${color}${text}${ANSI.reset}` : String(text));
const startedAt = Date.now();
function stamp() {
  const seconds = (Date.now() - startedAt) / 1000;
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = (seconds % 60).toFixed(1).padStart(4, '0');
  return paint(ANSI.gray, `[${mm}:${ss}]`);
}

const TAGS = {
  setup: [ANSI.blue, 'SETUP '],
  auth: [ANSI.blue, 'AUTH  '],
  lobby: [ANSI.cyan, 'LOBBY '],
  phase: [ANSI.bold + ANSI.magenta, 'PHASE '],
  reveal: [ANSI.green, 'REVEAL'],
  card: [ANSI.yellow, 'CARD  '],
  vote: [ANSI.cyan, 'VOTE  '],
  event: [ANSI.magenta, 'EVENT '],
  elim: [ANSI.red, 'OUT   '],
  chat: [ANSI.white, 'CHAT  '],
  spect: [ANSI.gray, 'SPECT '],
  system: [ANSI.dim + ANSI.white, 'SYS   '],
  timer: [ANSI.gray, 'TIMER '],
  warn: [ANSI.yellow, 'WARN  '],
  error: [ANSI.red, 'ERROR '],
  win: [ANSI.bold + ANSI.green, 'WIN   '],
};
function log(tag, message) {
  const [color, label] = TAGS[tag] || [ANSI.white, tag.padEnd(6)];
  process.stdout.write(`${stamp()} ${paint(color, label)} ${message}\n`);
}
function banner(text) {
  const line = '═'.repeat(Math.max(12, text.length + 4));
  process.stdout.write(`\n${paint(ANSI.bold + ANSI.magenta, `╔${line}╗\n║  ${text.padEnd(line.length - 2)}║\n╚${line}╝`)}\n`);
}

// ───────────────────────── локалізація логу ─────────────────────────

let DICT = {};
try {
  DICT = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../../frontend/public/locales/${OPTIONS.lang}.json`), 'utf8'));
} catch (err) {
  log('warn', `locale file for "${OPTIONS.lang}" not found, raw keys will be shown`);
}

function lookup(key) {
  return String(key).split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), DICT);
}

/** Спрощений ICU: {x, plural, ...} → гілка other / one, # → число. */
function formatPlural(template, params) {
  return template.replace(/\{(\w+),\s*plural,\s*((?:[^{}]*\{[^{}]*\})+)\s*\}/g, (match, name, body) => {
    const value = Number(params[name]);
    const branches = {};
    body.replace(/(=?\w+)\s*\{([^{}]*)\}/g, (m, branch, text) => { branches[branch] = text; return m; });
    const text = branches[`=${value}`] ?? (value === 1 ? branches.one : undefined) ?? branches.other ?? '';
    return text.replace(/#/g, String(value));
  });
}

function paramText(value) {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(paramText).join(', ');
  if (typeof value === 'object') {
    if (value.key) return translate(value.key, value.params || {});
    if (value[OPTIONS.lang] !== undefined) return String(value[OPTIONS.lang]);
    if (value[`name_${OPTIONS.lang}`] !== undefined) return String(value[`name_${OPTIONS.lang}`]);
    return JSON.stringify(value);
  }
  return String(value);
}

function translate(key, params = {}) {
  const template = lookup(key);
  if (typeof template !== 'string') {
    const rest = Object.keys(params).length ? ` ${JSON.stringify(params)}` : '';
    return `${key}${rest}`;
  }
  const texts = {};
  for (const [name, value] of Object.entries(params || {})) texts[name] = paramText(value);
  return formatPlural(template, params || {}).replace(/\{(\w+)\}/g, (m, name) => (texts[name] !== undefined ? texts[name] : m));
}

const localized = (record, field = 'name') => (record ? record[`${field}_${OPTIONS.lang}`] || record[`${field}_en`] || record.code || '' : '');
const attrName = (attribute) => translate(`attributes.${attribute}`);

// ───────────────────────── HTTP і Socket.IO ─────────────────────────

class ApiError extends Error {
  constructor(status, body) {
    const error = (body && body.error) || {};
    super(`${status} ${error.code || 'unknown_error'}`);
    this.status = status;
    this.code = error.code;
    this.details = error.details;
  }
}

async function api(method, route, { body, token } = {}) {
  const response = await fetch(`${OPTIONS.url}/api${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let payload = null;
  try { payload = await response.json(); } catch (err) { payload = null; }
  if (!response.ok || !payload || payload.success === false) throw new ApiError(response.status, payload);
  return payload.data !== undefined ? payload.data : payload;
}

function connectSocket(token) {
  return new Promise((resolve, reject) => {
    const socket = ioClient(OPTIONS.url, { path: '/socket.io', auth: { token }, transports: ['websocket'], reconnection: false });
    const timer = setTimeout(() => reject(new Error('socket connect timeout')), 10000);
    socket.once('connect', () => { clearTimeout(timer); resolve(socket); });
    socket.once('connect_error', (err) => { clearTimeout(timer); reject(err); });
  });
}

/** emit з ack: повертає data або кидає ApiError-подібну помилку. */
function request(socket, event, payload = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${event}: ack timeout`)), 10000);
    socket.emit(event, payload, (ack) => {
      clearTimeout(timer);
      if (ack && ack.success) resolve(ack.data);
      else reject(new ApiError(409, ack));
    });
  });
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const shuffle = (list) => list.map((item) => [Math.random(), item]).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
const errorText = (err) => (err && err.code ? `${translate(err.code, (err.details && !Array.isArray(err.details) && err.details) || {})} (${err.code})` : err.message);

const ATTRIBUTES = ['profession', 'biology', 'health', 'hobby', 'skill', 'trait', 'phobia', 'personal_item'];

// ───────────────────────── гравець ─────────────────────────

class SimPlayer {
  constructor(index) {
    this.index = index;
    this.username = `${OPTIONS.prefix}_player_${index + 1}`;
    this.token = null;
    this.user = null;
    this.socket = null;
    this.state = null;
    this.busy = false;
    this.cardTriedRound = 0;
    this.spectatorGreeted = false;
  }

  get nickname() {
    const self = this.state && this.state.players && this.me.player_id
      ? this.state.players.find((p) => p.id === this.me.player_id)
      : null;
    return (self && self.nickname) || this.username;
  }

  get name() { return paint(ANSI.bold, this.nickname); }
  get me() { return (this.state && this.state.me) || {}; }
  get playerId() { return this.me.player_id; }
  get isActive() { return this.me.status === 'active'; }

  async authenticate() {
    const credentials = { username: this.username, password: OPTIONS.password, locale: OPTIONS.lang };
    try {
      const data = await api('POST', '/auth/register', { body: credentials });
      this.token = data.token; this.user = data.user;
      log('auth', `${this.username}: ${paint(ANSI.green, 'registered')} (id ${this.user.id})`);
    } catch (err) {
      if (err.code !== 'errors.username_taken') throw err;
      const data = await api('POST', '/auth/login', { body: { login: this.username, password: OPTIONS.password } });
      this.token = data.token; this.user = data.user;
      log('auth', `${this.username}: logged in (id ${this.user.id})`);
    }
    const me = await api('GET', '/auth/me', { token: this.token });
    if (!me.user || me.user.username !== this.username) throw new Error(`GET /auth/me returned another user for ${this.username}`);
  }

  /** Якщо гравець «застряг» в іншому лобі після попереднього запуску — виходимо з нього. */
  async leaveStaleLobby() {
    const current = await api('GET', '/lobby/current', { token: this.token });
    if (current && current.lobby) {
      await api('POST', `/lobby/${current.lobby.id}/leave`, { token: this.token });
      log('lobby', `${this.username}: left stale lobby ${current.lobby.code} (${current.lobby.status})`);
    }
  }

  async connect() {
    this.socket = await connectSocket(this.token);
    this.socket.on('lobby:state', (state) => { this.state = state; });
    this.socket.on('connect_error', (err) => log('error', `${this.username}: socket error ${err.message}`));
    this.socket.on('disconnect', (reason) => {
      if (!simulation.finished && reason !== 'io client disconnect') log('warn', `${this.username}: socket disconnected (${reason})`);
    });
    this.socket.on('game:action-card-result', (payload) => {
      log('card', `${this.name} ${paint(ANSI.dim, '(private)')} ${describePrivateResult(payload.result)}`);
    });
  }

  async refresh() {
    const data = await api('GET', `/lobby/${simulation.lobbyId}`, { token: this.token });
    if (data.state) this.state = data.state;
    return this.state;
  }
}

function describePrivateResult(result) {
  if (!result) return '';
  if (result.key) return translate(result.key, result.params || {});
  if (result.attributes) {
    return Object.entries(result.attributes).map(([attribute, value]) => `${attrName(attribute)}: ${paramText(value)}`).join('; ');
  }
  return JSON.stringify(result);
}

// ───────────────────────── симуляція ─────────────────────────

const simulation = {
  lobbyId: null,
  code: null,
  players: [],
  finished: false,
  phase: null,
  round: 0,
  pauses: 0,
  stats: { reveals: 0, votes: 0, cardsUsed: 0, cardsRejected: 0, events: 0, eliminated: 0, chat: 0 },
  restoreSettings: null,
  adminToken: null,
  volunteerRound: 0,
};

const observer = () => simulation.players[0];
const byPlayerId = (id) => simulation.players.find((p) => p.playerId === id);
const nicknameOf = (id) => {
  const player = (observer().state && observer().state.players || []).find((p) => p.id === id);
  return player ? player.nickname : `#${id}`;
};

/** Стан, як його бачить конкретний гравець (свіжий із сервера). */
const alivePlayers = (state) => (state.players || []).filter((p) => ['active', 'disconnected'].includes(p.status) && !(state.lobby.has_host && p.is_host));

async function applyFastSettings() {
  if (!OPTIONS.fast) return;
  if (!OPTIONS.adminPass) throw new Error('--fast needs ADMIN_PASSWORD (or --admin-pass)');
  const login = await api('POST', '/auth/login', { body: { login: OPTIONS.adminUser, password: OPTIONS.adminPass } });
  simulation.adminToken = login.token;
  const current = await api('GET', '/admin/settings', { token: simulation.adminToken });
  const items = current.items || current;
  simulation.restoreSettings = {};
  for (const key of Object.keys(FAST_SETTINGS)) {
    const item = items.find((entry) => entry.key === key);
    if (item) simulation.restoreSettings[key] = item.value;
  }
  await api('PUT', '/admin/settings', { token: simulation.adminToken, body: { settings: FAST_SETTINGS } });
  log('setup', `fast mode: timers set to ${Object.entries(FAST_SETTINGS).map(([k, v]) => `${k.replace('_timer_seconds', '')}=${v}s`).join(', ')}`);
}

async function restoreSettings() {
  if (!simulation.restoreSettings || !simulation.adminToken) return;
  const values = simulation.restoreSettings;
  simulation.restoreSettings = null;
  try {
    await api('PUT', '/admin/settings', { token: simulation.adminToken, body: { settings: values } });
    log('setup', 'global timer settings restored (the running game keeps its frozen fast settings)');
  } catch (err) {
    log('error', `could not restore settings: ${errorText(err)}`);
  }
}

// ── обробка широкомовних подій (лог ведемо від імені першого гравця, щоб не дублювати) ──

function attachObserver(player) {
  const socket = player.socket;

  socket.on('game:started', (payload) => {
    const disaster = payload.disaster || {};
    banner(`${translate('game.title') !== 'game.title' ? translate('game.title') : 'GAME'}: ${localized(disaster)}`);
    log('system', `${paint(ANSI.bold, localized(disaster))} — ${localized(disaster, 'description')}`);
    const skills = (disaster.required_skills || []).map((skill) => localized(skill)).filter(Boolean);
    if (skills.length) log('system', `required skills: ${skills.join(', ')}`);
    log('system', `bunker capacity ${paint(ANSI.bold, payload.bunker_capacity)}, rounds ${payload.total_rounds}`);
    restoreSettings();
  });

  socket.on('game:timer-paused', (payload) => {
    simulation.pauses += 1;
    log('phase', paint(ANSI.yellow, `PAUSED (${Math.ceil((payload.remaining_ms || 0) / 1000)}s left in ${String(payload.phase).toUpperCase()})`));
  });

  socket.on('game:timer-resumed', (payload) => {
    log('phase', paint(ANSI.yellow, `RESUMED (${Math.ceil((payload.remaining_ms || 0) / 1000)}s left)`));
  });

  socket.on('game:new-round', (payload) => {
    simulation.round = payload.round;
    banner(`ROUND ${payload.round}${payload.total_rounds ? ` / ${payload.total_rounds}` : ''}`);
  });

  socket.on('game:phase-changed', (payload) => {
    simulation.phase = payload.phase;
    const seconds = payload.timer_ends_at ? Math.max(0, Math.round((new Date(payload.timer_ends_at) - Date.now()) / 1000)) : null;
    log('phase', `${paint(ANSI.bold, String(payload.phase).toUpperCase())} (round ${payload.round})${seconds !== null ? paint(ANSI.gray, `, ends in ${seconds}s`) : ''}`);
  });

  socket.on('game:timer-end', (payload) => log('timer', `timer ended: ${payload.phase}`));

  socket.on('game:attribute-revealed', (payload) => {
    simulation.stats.reveals += 1;
    const how = payload.mode === 'auto' ? paint(ANSI.gray, ' (auto)') : payload.mode === 'forced' ? paint(ANSI.gray, ' (event/card)') : '';
    log('reveal', `${paint(ANSI.bold, nicknameOf(payload.player_id))} → ${attrName(payload.attribute)}: ${paint(ANSI.green, paramText(payload.value))}${how}`);
  });

  socket.on('game:vote-cast', (payload) => {
    const target = payload.target_id ? paint(ANSI.bold, nicknameOf(payload.target_id)) : paint(ANSI.gray, '(anonymous)');
    log('vote', `${nicknameOf(payload.voter_id)} → ${target}${payload.changed ? paint(ANSI.yellow, ' (changed)') : ''} ${paint(ANSI.gray, `[${payload.voted}/${payload.total}]`)}`);
  });

  socket.on('game:action-card-used', (payload) => {
    simulation.stats.cardsUsed += 1;
    const target = payload.target_id ? ` → ${paint(ANSI.bold, nicknameOf(payload.target_id))}` : '';
    log('card', `${paint(ANSI.bold, nicknameOf(payload.player_id))} plays ${paint(ANSI.yellow, `«${localized(payload.card)}»`)} ${paint(ANSI.gray, `[${payload.card.effect_type}, ${payload.phase}]`)}${target}`);
  });

  socket.on('game:event', (payload) => {
    simulation.stats.events += 1;
    const event = payload.event || {};
    const name = paramText(event.name || event) || localized(event);
    log('event', `${paint(ANSI.bold, name)} ${paint(ANSI.gray, `[${payload.kind}${payload.trigger ? `/${payload.trigger}` : ''}, source ${payload.source}]`)}`);
  });

  socket.on('game:player-eliminated', (payload) => {
    simulation.stats.eliminated += 1;
    log('elim', `${paint(ANSI.bold + ANSI.red, nicknameOf(payload.player_id))} leaves the bunker (${payload.reason}${payload.votes ? `, ${payload.votes} vote(s)` : ''})`);
    const character = payload.character || {};
    const lines = ATTRIBUTES.filter((a) => character[a]).map((a) => `${attrName(a)}: ${localized(character[a])}${a === 'biology' && character[a].age ? `, ${character[a].age}` : ''}`);
    if (lines.length) log('elim', paint(ANSI.gray, lines.join(' | ')));
  });

  socket.on('chat:message', (message) => {
    const meta = message.metadata || {};
    if (message.type === 'chat') {
      // Чат спостерігачів логує сам відправник (спостерігач-«оглядач» може бути ще живим і його не бачить)
      if (message.channel === 'spectators') return;
      simulation.stats.chat += 1;
      log('chat', `${paint(ANSI.bold, message.nickname || '?')}: ${message.content}`);
      return;
    }
    // Події, голоси й розкриття вже показані окремими рядками — у системний лог ідуть решта повідомлень
    const skip = ['attribute_revealed', 'auto_revealed', 'vote_cast', 'vote_cast_target', 'vote_changed', 'action_card_used', 'action_card_used_on'];
    const key = meta.key || message.content;
    if (skip.some((s) => key === `chat.system.${s}`)) return;
    log('system', translate(key, meta.params || {}));
  });

  socket.on('game:finished', (payload) => finish(payload));
}

// ── рішення гравців ──

/** Розкриття у вільному порядку: випадкова закрита характеристика, доки не вичерпано ліміт раунду (1 або 2). */
async function playerReveal(player) {
  const me = player.me;
  if (!player.isActive) return;
  const canReveal = typeof me.can_reveal === 'boolean' ? me.can_reveal : !me.revealed_this_round && Boolean(me.next_reveal);
  if (!canReveal) return;
  const hidden = Array.isArray(me.hidden_attributes) && me.hidden_attributes.length ? me.hidden_attributes : [me.next_reveal].filter(Boolean);
  if (!hidden.length) return;
  try {
    await request(player.socket, 'game:reveal', { attribute: pick(hidden) });
  } catch (err) {
    if (!['errors.reveal_limit', 'errors.wrong_phase', 'errors.attribute_already_revealed'].includes(err.code)) {
      log('warn', `${player.name}: reveal rejected — ${errorText(err)}`);
    }
  }
}

/**
 * Голоси під час обговорення: інколи — за додаткове розкриття (раз за раунд),
 * після власного розкриття — за достроковий перехід до голосування.
 */
async function playerDiscussionVotes(player) {
  const state = player.state;
  if (!player.isActive || !state || state.lobby.phase !== 'discussion') return;
  const votes = (state.game && state.game.discussion_votes) || null;
  if (!votes || !votes.open) return;
  const round = state.lobby.current_round;
  const send = async (event, kind) => {
    try {
      await request(player.socket, event, { vote: true });
      log('vote', `${player.name} ${paint(ANSI.gray, kind)}`);
      return true;
    } catch (err) {
      // reveals_pending — хтось ще не відкрив обов'язкову характеристику: спробуємо пізніше
      if (!['errors.wrong_phase', 'errors.extra_reveal_used', 'errors.player_not_active', 'errors.reveals_pending'].includes(err.code)) {
        log('warn', `${player.name}: ${kind} rejected — ${errorText(err)}`);
      }
      return false;
    }
  };
  if (player.extraVoteRound !== round && !votes.extra_reveal.used && !votes.extra_reveal.voted) {
    player.extraVoteRound = round;
    if (Math.random() < 0.35) await send('game:extra-reveal-vote', 'votes for an extra reveal this round');
  }
  const me = player.me;
  const doneRevealing = !me.missing_reveals && !me.can_reveal;
  const nobodyPending = !(state.game && state.game.reveals_pending_count);
  if (doneRevealing && nobodyPending && player.skipVoteRound !== round && !votes.skip.voted) {
    if (Math.random() < 0.8) {
      if (await send('game:skip-discussion', 'votes to skip the discussion')) player.skipVoteRound = round;
    } else {
      player.skipVoteRound = round;
    }
  }
}

/** Пауза для обговорення (без ведучого): одна пауза за гру в першому голосуванні, на паузі — голоси за продовження. */
async function playerPauseVotes(player) {
  const state = player.state;
  if (!player.isActive || !state || !state.game) return;
  const pv = state.game.pause_votes;
  if (!pv || !pv.enabled || !pv.open || pv.voted) return;
  const key = `${state.lobby.current_round}:${state.lobby.phase}:${pv.action}`;
  if (player.pauseVoteKey === key) return;
  player.pauseVoteKey = key;
  // Один раз за гру всі голосують за паузу в першому голосуванні, а потім одразу — за продовження
  const wants = pv.action === 'resume' ? true : simulation.pauses < 1 && state.lobby.phase === 'voting';
  if (!wants) return;
  try {
    const result = await request(player.socket, 'game:pause-vote', { vote: true, action: pv.action });
    if (result && result.stale) return;
    log('vote', `${player.name} ${paint(ANSI.gray, pv.action === 'resume' ? 'votes to resume the game' : 'votes to pause and talk it over')}`);
  } catch (err) {
    if (!['errors.wrong_phase', 'errors.player_not_active'].includes(err.code)) log('warn', `${player.name}: pause vote rejected — ${errorText(err)}`);
  }
}

function votingTargets(player, state) {
  const vote = state.vote || {};
  const immune = new Set(vote.immune || []);
  return alivePlayers(state).filter((p) => p.id !== player.playerId
    && p.status === 'active'
    && !immune.has(p.id)
    && (!Array.isArray(vote.candidates) || !vote.candidates.length || vote.candidates.includes(p.id)));
}

/** Голосуємо проти гравця з найменшою кількістю відкритих «корисних» характеристик (з елементом випадковості). */
async function playerVote(player) {
  if (!player.isActive) return;
  const state = player.state;
  if (state.vote && state.vote.my_target_id) return;
  // Один голос на кожне (пере)голосування, навіть якщо оновлений стан ще не надійшов
  const ballot = `${state.lobby.current_round}:${state.lobby.timer_ends_at}`;
  if (player.lastBallot === ballot) return;
  player.lastBallot = ballot;
  const targets = votingTargets(player, state);
  if (!targets.length) return;
  const scored = shuffle(targets).sort((a, b) => (Object.keys(b.revealed || {}).length - Object.keys(a.revealed || {}).length));
  const target = Math.random() < 0.7 ? scored[0] : pick(targets);
  try {
    await request(player.socket, 'game:vote', { targetId: target.id });
    simulation.stats.votes += 1;
  } catch (err) {
    log('warn', `${player.name}: vote rejected — ${errorText(err)}`);
  }
}

/** Параметри картки на основі effect_type / effect_data і того, що гравець бачить. */
function cardParams(player, card, state) {
  const data = card.effect_data || {};
  const me = player.me;
  const others = alivePlayers(state).filter((p) => p.id !== player.playerId);
  const otherActive = others.filter((p) => p.status === 'active');
  const myRevealed = new Set(Object.keys((state.players.find((p) => p.id === player.playerId) || {}).revealed || {}));
  const allowed = (list) => list.filter((a) => (!data.allowed_attributes || data.allowed_attributes.includes(a))
    && !(data.excluded_attributes || []).includes(a));
  const hiddenOf = (target) => ATTRIBUTES.filter((a) => !Object.keys(target.revealed || {}).includes(a));

  switch (card.effect_type) {
    case 'immunity_once':
    case 'immunity_conditional':
    case 'double_vote':
    case 'revote':
    case 'random_event':
      // «Алібі» (immunity_once після голосування) і «тільки якщо виключають мене» — лише для того, кого виключають
      if ((card.effect_type === 'revote' && data.only_if_self_eliminated)
        || (card.effect_type === 'immunity_once' && state.lobby.phase === 'result')) {
        const verdict = state.vote && state.vote.verdict;
        if (!verdict || !(verdict.eliminate || []).includes(player.playerId)) return null;
      }
      return {};
    case 'block_action_card':
      if (data.scope === 'all_other_players') return {};
      return otherActive.length ? { targetId: pick(otherActive).id } : null;
    case 'protect_ally':
      return otherActive.length ? { targetId: pick(otherActive).id } : (data.allow_self ? { targetId: player.playerId } : null);
    case 'sabotage': {
      // Саботаж знімає лише чинний імунітет — граємо його тільки проти захищених гравців
      const immune = new Set([...((state.game && state.game.immune) || []), ...((state.vote && state.vote.immune) || [])]);
      const protectedOnes = otherActive.filter((p) => immune.has(p.id));
      return protectedOnes.length ? { targetId: pick(protectedOnes).id } : null;
    }
    case 'cancel_vote':
      return otherActive.length ? { targetId: pick(otherActive).id } : null;
    case 'swap_one': {
      const options = allowed(ATTRIBUTES);
      return options.length ? { attribute: pick(options) } : null;
    }
    case 'swap_two': {
      const options = shuffle(allowed(ATTRIBUTES));
      return options.length >= 2 ? { attributes: options.slice(0, data.count || 2) } : null;
    }
    case 'peek_attribute': {
      const target = pick(others.filter((p) => hiddenOf(p).length));
      if (!target) return null;
      const attributes = shuffle(hiddenOf(target)).slice(0, data.count || 1);
      return { targetId: target.id, attribute: attributes[0], attributes };
    }
    case 'extra_reveal': {
      const target = pick(others.filter((p) => hiddenOf(p).length));
      if (!target) return null;
      return data.random_attribute ? { targetId: target.id } : { targetId: target.id, attribute: pick(hiddenOf(target)) };
    }
    case 'exchange_attributes': {
      for (const target of shuffle(otherActive)) {
        const theirs = new Set(Object.keys(target.revealed || {}));
        let options = allowed(ATTRIBUTES);
        if (data.revealed_only) options = options.filter((a) => theirs.has(a) && myRevealed.has(a));
        if (data.hidden_only) options = options.filter((a) => !theirs.has(a) && !myRevealed.has(a));
        if (options.length) return { targetId: target.id, attribute: pick(options) };
      }
      return null;
    }
    case 'steal_vote':
      if (data.mode === 'reflect_first_against_self') return {};
      if (otherActive.length < 2) return null;
      {
        const [from, to] = shuffle(otherActive);
        return { targetId: from.id, secondTargetId: to.id };
      }
    default:
      return me ? {} : null;
  }
}

async function playerUseCard(player) {
  if (!player.isActive || player.cardTriedRound === `${simulation.round}:${simulation.phase}`) return;
  player.cardTriedRound = `${simulation.round}:${simulation.phase}`;
  const usable = (player.me.action_cards || []).filter((c) => c.usable_now && !c.is_used);
  if (!usable.length || Math.random() > OPTIONS.cardChance) return;
  const entry = pick(usable);
  const card = entry.card || {};
  const params = cardParams(player, card, player.state);
  if (!params) return;
  const chosenIn = `${player.state.lobby.current_round}:${player.state.lobby.phase}`;
  try {
    await request(player.socket, 'game:use-action-card', { cardId: entry.id, ...params });
  } catch (err) {
    // Фаза встигла змінитися (наприклад, обговорення завершили достроково) — це гонка, а не помилка сервера
    const raceCodes = ['errors.card_wrong_timing', 'errors.wrong_phase'];
    if (raceCodes.includes(err.code)) await sleep(400); // новий lobby:state може прийти трохи пізніше за відмову
    const nowIn = player.state && player.state.lobby ? `${player.state.lobby.current_round}:${player.state.lobby.phase}` : chosenIn;
    if (raceCodes.includes(err.code) && nowIn !== chosenIn) {
      log('card', paint(ANSI.gray, `${player.name}: «${localized(card)}» too late, the phase has already changed`));
      return;
    }
    simulation.stats.cardsRejected += 1;
    log('warn', `${player.name}: «${localized(card)}» rejected — ${errorText(err)}`);
  }
}

async function spectatorChat(player) {
  if (player.me.status !== 'eliminated' || player.spectatorGreeted) return;
  player.spectatorGreeted = true;
  const lines = {
    uk: 'Я тепер спостерігаю. Удачі тим, хто лишився!',
    en: 'I am a spectator now. Good luck to those still inside!',
    de: 'Ich schaue jetzt nur noch zu. Viel Glück an alle, die noch drin sind!',
  };
  try {
    await request(player.socket, 'chat:send', { content: lines[OPTIONS.lang], channel: 'spectators' });
    simulation.stats.chat += 1;
    log('spect', `${player.name} ${paint(ANSI.gray, '(spectators channel)')}: ${lines[OPTIONS.lang]}`);
    // Перевірка правил: вибулий не може писати в основний чат
    await request(player.socket, 'chat:send', { content: 'test', channel: 'main' })
      .then(() => log('error', `${player.name}: eliminated player could write to the main chat`))
      .catch((err) => log('spect', paint(ANSI.gray, `${player.username}: main chat blocked for spectators as expected (${err.code})`)));
  } catch (err) {
    log('warn', `${player.name}: spectator chat rejected — ${errorText(err)}`);
  }
}

/** Подія «Доброволець» (voluntary_exit): один випадковий гравець іноді виходить сам. */
async function maybeVolunteer(player) {
  const game = player.state.game || {};
  if (!game.voluntary_exit_open || simulation.volunteerRound === simulation.round) return;
  simulation.volunteerRound = simulation.round;
  if (Math.random() > 0.5) {
    log('event', paint(ANSI.gray, 'nobody volunteers this time'));
    return;
  }
  const others = alivePlayers(player.state).filter((p) => p.id !== player.playerId && p.status === 'active');
  try {
    await request(player.socket, 'game:volunteer', others.length ? { chosenPlayerId: pick(others).id } : {});
    log('event', `${player.name} ${paint(ANSI.yellow, 'volunteers to leave the bunker')}`);
  } catch (err) {
    log('warn', `${player.name}: volunteer rejected — ${errorText(err)}`);
  }
}

/** Один «такт» гравця: дії залежно від фази. */
async function tick(player) {
  if (player.busy || simulation.finished) return;
  player.busy = true;
  try {
    // Стан приходить персонально через lobby:state після кожної зміни — HTTP-запитів не потрібно
    // (так симулятор не впирається в rate limiting API навіть у довгій грі)
    const state = player.state;
    if (!state || !state.lobby || state.lobby.status === 'finished') return;
    const phase = state.lobby.phase;
    await spectatorChat(player);
    if (!player.isActive) return;
    await maybeVolunteer(player);
    if (!player.isActive || player.state.lobby.status === 'finished') return;
    if (phase === 'discussion' || phase === 'reveal') {
      await playerReveal(player);
      await playerUseCard(player);
      await playerDiscussionVotes(player);
      await playerPauseVotes(player);
    } else if (phase === 'voting') {
      await playerPauseVotes(player);
      await playerUseCard(player);
      await playerVote(player);
    } else if (phase === 'result' || phase === 'event') {
      await playerUseCard(player);
    }
  } catch (err) {
    if (!simulation.finished) log('warn', `${player.username}: ${errorText(err)}`);
  } finally {
    player.busy = false;
  }
}

// ───────────────────────── фінал ─────────────────────────

let finishResolve;
const finished = new Promise((resolve) => { finishResolve = resolve; });

async function finish(payload) {
  if (simulation.finished) return;
  simulation.finished = true;
  await sleep(500);
  const state = await observer().refresh().catch(() => observer().state);
  banner('GAME OVER');
  const winners = new Set(payload.winners || (state.game && state.game.winners) || []);
  log('win', `reason: ${payload.reason || (state.game && state.game.finish_reason) || 'completed'}, rounds played: ${payload.round || simulation.round}`);
  for (const p of (state.players || []).filter((x) => !x.is_host || !state.lobby.has_host)) {
    const mark = winners.has(p.id) ? paint(ANSI.bold + ANSI.green, '★ WINNER') : paint(ANSI.red, `✗ out in round ${p.eliminated_in_round || '?'}`);
    const profession = p.revealed && p.revealed.profession ? localized(p.revealed.profession) : '?';
    log('win', `${mark}  ${paint(ANSI.bold, p.nickname.padEnd(18))} ${paint(ANSI.gray, profession)}`);
  }
  const s = simulation.stats;
  log('win', `stats: reveals ${s.reveals}, votes ${s.votes}, cards played ${s.cardsUsed} (rejected ${s.cardsRejected}), events ${s.events}, eliminated ${s.eliminated}, chat ${s.chat}`);
  finishResolve(payload);
}

// ───────────────────────── головний сценарій ─────────────────────────

async function main() {
  banner('BUNKER — FULL GAME SIMULATION');
  log('setup', `server ${OPTIONS.url}, ${OPTIONS.players} players, lang ${OPTIONS.lang}${OPTIONS.fast ? ', fast timers' : ''}`);

  const health = await api('GET', '/health').catch((err) => { throw new Error(`server is not reachable at ${OPTIONS.url} (${err.message})`); });
  log('setup', `health: ${paint(ANSI.green, health.status || 'ok')}${health.database ? `, database ${health.database.ok ? 'ok' : 'down'}` : ''}`);

  simulation.players = Array.from({ length: OPTIONS.players }, (_, i) => new SimPlayer(i));
  for (const player of simulation.players) {
    await player.authenticate();
    await player.leaveStaleLobby();
  }

  // Швидкі таймери ставимо до створення лобі: нове лобі успадковує поточні глобальні значення
  await applyFastSettings();

  // Лобі без ведучого створює перший гравець
  const host = simulation.players[0];
  const created = await api('POST', '/lobby', { token: host.token, body: { name: `Simulation ${new Date().toISOString().slice(11, 19)}`, max_players: Math.max(OPTIONS.players, 4), has_host: false } });
  simulation.lobbyId = created.lobby.id;
  simulation.code = created.lobby.code;
  log('lobby', `${paint(ANSI.bold, host.username)} created lobby ${paint(ANSI.bold + ANSI.cyan, simulation.code)} (id ${simulation.lobbyId}, no game host)`);
  const rules = created.lobby.settings || {};
  log('lobby', `rules: discussion ${rules.discussion_timer_seconds}s, vote ${rules.vote_timer_seconds}s, cards ${rules.action_cards_per_player}, `
    + `min players ${rules.min_players}, tie ${rules.tie_rule}, events ${rules.events_enabled ? 'on' : 'off'}`);

  for (const player of simulation.players) {
    await player.connect();
    if (player === host) attachObserver(player);
    const found = await api('GET', `/lobby/code/${simulation.code}`, { token: player.token });
    const joined = await request(player.socket, 'lobby:join', { code: simulation.code });
    player.state = joined;
    log('lobby', `${player.username} joined by code ${simulation.code} as ${paint(ANSI.bold, player.nickname)} (${found.player_count + (player === host ? 0 : 1)}/${found.max_players})`);
  }

  // Кожен гравець — свій цикл дій; стан оновлюється через lobby:state і HTTP
  for (const player of simulation.players) {
    player.socket.on('game:phase-changed', () => { setTimeout(() => tick(player), 300 + Math.random() * 1200); });
  }

  for (const player of simulation.players) {
    await request(player.socket, 'lobby:ready', { ready: true });
    log('lobby', `${player.name} is ${paint(ANSI.green, 'ready')}`);
    await sleep(150);
  }

  const loop = setInterval(() => {
    simulation.players.forEach((player) => { tick(player); });
  }, 2000);

  const timeout = setTimeout(() => {
    log('error', `timeout after ${OPTIONS.timeoutMin} min — stopping`);
    finishResolve({ timeout: true });
  }, OPTIONS.timeoutMin * 60 * 1000);

  const result = await finished;
  clearInterval(loop);
  clearTimeout(timeout);
  await restoreSettings();
  simulation.players.forEach((player) => player.socket && player.socket.disconnect());
  return result && result.timeout ? 2 : 0;
}

process.on('SIGINT', async () => {
  log('warn', 'interrupted');
  await restoreSettings();
  process.exit(130);
});

main()
  .then((code) => { process.exitCode = code; setTimeout(() => process.exit(code), 200); })
  .catch(async (err) => {
    log('error', errorText(err));
    await restoreSettings();
    process.exit(1);
  });

'use strict';

/**
 * Інтеграційні тести ігрового процесу (Jest + Supertest) на реальній PostgreSQL (тестова БД).
 *
 * Перевіряються:
 *  1. Авторизація: реєстрація, вхід, гість, JWT-захист маршрутів і ролей.
 *  2. Захист прихованих характеристик: інші гравці не отримують нерозкритих даних через HTTP.
 *  3. Блокування карток дій у невідповідній фазі (timing), чужих/використаних/заблокованих карток.
 *  4. Підрахунок голосів: подвоєння, зміна голосу, скасування, нічия → переголосування → випадковий вибір,
 *     виключення в режим спостерігача.
 *  5. Вільний порядок розкриття характеристик і ліміт розкриттів за раунд.
 *  6. Голосування в обговоренні: достроковий перехід до голосування (ведучим і більшістю гравців),
 *     додаткове розкриття (не більше 1 разу за раунд).
 *  7. Місткість бункера: мінімум 2 місця, floor(гравці / 2), узгодженість кількості раундів.
 *  8. Довідник карток дій GET /api/game/action-cards.
 *  9. Правила партії від організатора лобі: успадкування, права, валідація, скидання готовності, старт.
 * 10. Події: кожна активна подія з БД має обробник і реально змінює гру; «Голос молоді» (подвійний голос
 *     наймолодшого живого гравця) переживає перехід до наступного голосування й рахується як 2.
 *
 * Гра запускається в режимі «з ведучим» з довгими таймерами, тож фази перемикає тест через API ведучого
 * і результат детермінований (події вимкнено в налаштуваннях лобі).
 */

const request = require('supertest');
const { createApp } = require('../src/app');
const models = require('../src/models');
const timerService = require('../src/services/game/timerService');
const { CHARACTER_ATTRIBUTES, ACTION_CARD_TIMINGS } = require('../src/utils/constants');
const { bunkerCapacity, clampCapacity, MIN_BUNKER_CAPACITY } = require('../src/utils/capacity');

const app = createApp();
const RUN = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`.slice(-8);

const LOBBY_SETTINGS = {
  tie_rule: 'revote',
  max_revotes: 1,
  events_enabled: false,
  event_chance_percent: 0,
  anonymous_voting: false,
  allow_self_vote: false,
  action_cards_per_player: 2,
  discussion_timer_seconds: 1800,
  reveal_timer_seconds: 300,
  vote_timer_seconds: 600,
  result_timer_seconds: 120,
  event_timer_seconds: 120,
};

// ───────────────────────── допоміжні функції ─────────────────────────

const auth = (token) => ({ Authorization: `Bearer ${token}` });

async function guest(nickname) {
  const res = await request(app).post('/api/auth/guest').send({ nickname });
  expect(res.status).toBe(201);
  return { token: res.body.data.token, user: res.body.data.user };
}

async function lobbyState(player, lobbyId) {
  const res = await request(app).get(`/api/lobby/${lobbyId}`).set(auth(player.token));
  expect(res.status).toBe(200);
  return res.body.data.state;
}

async function myCharacter(player, lobbyId) {
  const res = await request(app).get(`/api/game/${lobbyId}/my-character`).set(auth(player.token));
  expect(res.status).toBe(200);
  return res.body.data;
}

const post = (player, url, body = {}) => request(app).post(url).set(auth(player.token)).send(body);

/** Підміняє картку гравця на картку з довідника з потрібним effect_type / timing (знімок, як при роздачі). */
async function giveCard(playerCardId, effectType, { timing, filter = () => true } = {}) {
  const candidates = await models.ActionCard.findAll({
    where: { effect_type: effectType, is_active: true, ...(timing ? { timing } : {}) },
    order: [['id', 'ASC']],
  });
  const card = candidates.find((entry) => filter(entry.effect_data || {}));
  if (!card) throw new Error(`No active action card ${effectType}${timing ? `/${timing}` : ''} in seeds`);
  await models.PlayerActionCard.update(
    { action_card_id: card.id, card_snapshot: card.toSnapshot(), is_used: false, used_in_round: null, used_at: null, use_result: null },
    { where: { id: playerCardId } }
  );
  return card;
}

/** Системні повідомлення чату лобі (ключі content). */
async function systemKeys(player, lobbyId) {
  const res = await request(app).get(`/api/game/${lobbyId}/chat?channel=main`).set(auth(player.token));
  expect(res.status).toBe(200);
  return res.body.data.messages.filter((m) => m.type === 'system' || m.type === 'event').map((m) => m.content);
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Кожен із гравців добирає обов'язкову норму розкриттів раунду (me.missing_reveals). */
async function completeReveals(list, lobbyId) {
  for (const player of list) {
    const { me } = await lobbyState(player, lobbyId);
    for (let i = 0; i < (me.missing_reveals || 0); i += 1) {
      const res = await post(player, `/api/game/${lobbyId}/reveal`, {});
      expect(res.status).toBe(200);
    }
  }
}

/** Опитує стан, доки predicate(state) не стане true (або минуть timeoutMs). */
async function waitForState(player, lobbyId, predicate, timeoutMs = 3000) {
  const started = Date.now();
  let state = await lobbyState(player, lobbyId);
  while (!predicate(state) && Date.now() - started < timeoutMs) {
    await sleep(100);
    state = await lobbyState(player, lobbyId);
  }
  return state;
}

/** Підсумок голосів зі стану: { player_id: votes }. */
const totalsOf = (vote) => Object.fromEntries((vote.results || []).map((r) => [r.player_id, r.votes]));

/** Усі тексти характеристики трьома мовами (для пошуку витоків у JSON). */
function attributeTexts(value) {
  if (!value || typeof value !== 'object') return [];
  return ['name_uk', 'name_en', 'name_de', 'description_uk', 'description_en', 'description_de']
    .map((field) => value[field])
    .filter((text) => typeof text === 'string' && text.length >= 4);
}

// ───────────────────────── 1. авторизація ─────────────────────────

describe('Авторизація', () => {
  const username = `jest_${RUN}`;
  const password = 'secret123';
  let token;

  test('реєстрація повертає JWT і публічного користувача без хешу пароля', async () => {
    const res = await request(app).post('/api/auth/register').send({ username, password, locale: 'en' });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(typeof res.body.data.token).toBe('string');
    expect(res.body.data.user).toMatchObject({ username, locale: 'en', role: 'player' });
    expect(res.body.data.user).not.toHaveProperty('password_hash');
    token = res.body.data.token;
  });

  test('повторна реєстрація з тим самим ім\'ям (без урахування регістру) — 409', async () => {
    const res = await request(app).post('/api/auth/register').send({ username: username.toUpperCase(), password });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('errors.username_taken');
  });

  test('валідація реєстрації повертає ключі validation.* для кожного поля', async () => {
    const res = await request(app).post('/api/auth/register').send({ username: 'a', password: '1' });
    expect(res.status).toBe(422);
    const fields = res.body.error.details.map((d) => d.field).sort();
    expect(fields).toEqual(['password', 'username']);
    res.body.error.details.forEach((d) => expect(d.code).toMatch(/^validation\./));
  });

  test('вхід з неправильним паролем — 401, з правильним — 200', async () => {
    const wrong = await request(app).post('/api/auth/login').send({ login: username, password: 'wrong-pass' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('errors.invalid_credentials');

    const ok = await request(app).post('/api/auth/login').send({ login: username, password });
    expect(ok.status).toBe(200);
    expect(ok.body.data.user.username).toBe(username);
  });

  test('GET /auth/me: без токена 401, з битим токеном 401, з токеном — профіль', async () => {
    const none = await request(app).get('/api/auth/me');
    expect(none.status).toBe(401);
    expect(none.body.error.code).toBe('errors.unauthorized');

    const broken = await request(app).get('/api/auth/me').set(auth('not.a.jwt'));
    expect(broken.status).toBe(401);
    expect(broken.body.error.code).toBe('errors.token_invalid');

    const me = await request(app).get('/api/auth/me').set(auth(token));
    expect(me.status).toBe(200);
    expect(me.body.data.user.username).toBe(username);
    expect(me.body.data.user.created_at).toBeTruthy();
  });

  test('PATCH /auth/me змінює мову лише на uk / en / de', async () => {
    const ok = await request(app).patch('/api/auth/me').set(auth(token)).send({ locale: 'de' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.user.locale).toBe('de');

    const bad = await request(app).patch('/api/auth/me').set(auth(token)).send({ locale: 'fr' });
    expect(bad.status).toBe(422);
  });

  test('гостьовий вхід створює гостя; ігрові й адмінські маршрути захищені', async () => {
    const g = await guest(`Guest${RUN}`.slice(0, 20));
    expect(g.user.is_guest).toBe(true);

    const game = await request(app).get('/api/game/1/my-character');
    expect(game.status).toBe(401);

    const admin = await request(app).get('/api/admin/stats').set(auth(g.token));
    expect(admin.status).toBe(403);
  });
});

// ───────────────────────── спільна гра для блоків 2–4 ─────────────────────────

describe('Налаштування партії організатором лобі', () => {
  let owner;
  let guests;
  let lobbyId;
  let globalSettings;
  const settingsUrl = () => `/api/lobby/${lobbyId}/settings`;
  const patch = (player, body) => request(app).patch(settingsUrl()).set(auth(player.token)).send(body);

  beforeAll(async () => {
    globalSettings = await models.GameSetting.getAllAsMap();
    owner = await guest(`Org${RUN}`.slice(0, 20));
    guests = [];
    for (let i = 0; i < 4; i += 1) guests.push(await guest(`G${i}_${RUN}`.slice(0, 20)));
    const created = await post(owner, '/api/lobby', { name: `Rules ${RUN}`, max_players: 6, has_host: false });
    expect(created.status).toBe(201);
    lobbyId = created.body.data.lobby.id;
    for (const p of guests) expect((await post(p, `/api/lobby/${lobbyId}/join`)).status).toBe(200);
  });

  test('нове лобі успадковує глобальні значення адміністратора; редагувати може лише організатор', async () => {
    const lobby = await models.Lobby.findByPk(lobbyId);
    const keys = ['discussion_timer_seconds', 'vote_timer_seconds', 'action_cards_per_player', 'min_players',
      'anonymous_voting', 'allow_self_vote', 'tie_rule', 'events_enabled'];
    expect(Object.keys(lobby.settings).sort()).toEqual([...keys].sort());
    keys.forEach((key) => expect(lobby.settings[key]).toEqual(globalSettings[key]));

    const mine = await lobbyState(owner, lobbyId);
    expect(mine.settings_editor.can_edit).toBe(true);
    expect(mine.settings_editor.editable_keys.sort()).toEqual([...keys].sort());
    expect(mine.settings_editor.limits.min_players).toEqual({ type: 'integer', min: 4, max: 6 });
    expect(mine.settings_editor.limits.discussion_timer_seconds).toEqual({ type: 'integer', min: 30, max: 600 });
    expect(mine.settings_editor.limits.vote_timer_seconds).toEqual({ type: 'integer', min: 15, max: 180 });
    expect(mine.settings_editor.limits.tie_rule.options.sort()).toEqual(['random', 'revote']);
    const theirs = await lobbyState(guests[0], lobbyId);
    expect(theirs.settings_editor.can_edit).toBe(false);
    expect(theirs.lobby.settings.discussion_timer_seconds).toBe(globalSettings.discussion_timer_seconds);
  });

  test('звичайний гравець отримує 403', async () => {
    const res = await patch(guests[0], { discussionDuration: 120 });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('errors.not_owner');
  });

  test('значення поза межами й неправильних типів відхиляються з помилкою валідації, нічого не застосовується', async () => {
    const before = (await models.Lobby.findByPk(lobbyId)).settings;
    const res = await patch(owner, {
      minPlayers: 3,
      discussionDuration: 5,
      actionCardsPerPlayer: 20,
      votingDuration: 200,
      tieRule: 'coin_flip',
      anonymousVoting: 'yes',
      eventsEnabled: 1,
      allowSelfVote: true,
    });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('errors.validation');
    const byField = Object.fromEntries(res.body.error.details.map((d) => [d.field, d]));
    expect(byField.min_players).toEqual({ field: 'min_players', code: 'validation.setting_range', params: { min: 4, max: 6 } });
    expect(byField.discussion_timer_seconds.params).toEqual({ min: 30, max: 600 });
    expect(byField.action_cards_per_player.params).toEqual({ min: 0, max: 5 });
    expect(byField.vote_timer_seconds.params).toEqual({ min: 15, max: 180 });
    expect(byField.tie_rule.code).toBe('validation.setting_option');
    expect(byField.anonymous_voting.code).toBe('validation.setting_boolean');
    expect(byField.events_enabled.code).toBe('validation.setting_boolean');
    expect(byField.allow_self_vote).toBeUndefined();

    // Мінімум гравців не може перевищувати місткість лобі (6); дробові числа — теж помилка
    const tooMany = await patch(owner, { minPlayers: 7 });
    expect(tooMany.status).toBe(422);
    const fraction = await patch(owner, { discussion_timer_seconds: 90.5 });
    expect(fraction.status).toBe(422);
    const empty = await patch(owner, {});
    expect(empty.status).toBe(422);
    expect(empty.body.error.details[0].code).toBe('validation.lobby_settings_empty');
    const unknown = await patch(owner, { max_revotes: 3 });
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.details[0].code).toBe('validation.setting_not_editable');

    expect((await models.Lobby.findByPk(lobbyId)).settings).toEqual(before);
  });

  test('тайм-аут відключеного гравця організатор перевизначити не може', async () => {
    const res = await patch(owner, { disconnect_timeout_seconds: 5, discussionDuration: 90 });
    expect(res.status).toBe(422);
    expect(res.body.error.details).toEqual([{ field: 'disconnect_timeout_seconds', code: 'validation.setting_admin_only' }]);
    const alias = await patch(owner, { disconnectTimeout: 5 });
    expect(alias.status).toBe(422);

    const lobby = await models.Lobby.findByPk(lobbyId);
    expect(lobby.settings).not.toHaveProperty('disconnect_timeout_seconds');
    expect(lobby.settings.discussion_timer_seconds).toBe(globalSettings.discussion_timer_seconds);
    const state = await lobbyState(owner, lobbyId);
    expect(state.lobby.settings.disconnect_timeout_seconds).toBe(globalSettings.disconnect_timeout_seconds);
  });

  test('успішне оновлення: нові правила, скинута готовність, системне повідомлення в чаті', async () => {
    for (const p of guests.slice(0, 2)) expect((await post(p, `/api/lobby/${lobbyId}/ready`, { ready: true })).status).toBe(200);
    const readyBefore = (await lobbyState(owner, lobbyId)).players.filter((p) => p.is_ready);
    expect(readyBefore).toHaveLength(2);

    const res = await patch(owner, {
      discussionDuration: 120,
      votingDuration: 45,
      actionCardsPerPlayer: 3,
      minPlayers: 5,
      anonymousVoting: true,
      allowSelfVote: true,
      tieRule: 'random',
      eventsEnabled: false,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.lobby.settings).toEqual(expect.objectContaining({
      discussion_timer_seconds: 120,
      vote_timer_seconds: 45,
      action_cards_per_player: 3,
      min_players: 5,
      anonymous_voting: true,
      allow_self_vote: true,
      tie_rule: 'random',
      events_enabled: false,
    }));
    expect(res.body.data.players.every((p) => p.is_ready === false)).toBe(true);
    const { messages } = (await request(app).get(`/api/game/${lobbyId}/chat?channel=main`).set(auth(guests[0].token))).body.data;
    const notice = messages.find((m) => m.content === 'chat.system.lobby_settings_updated');
    expect(notice).toBeDefined();
    expect(notice.metadata.params.count).toBe(8);

    // Інший гравець бачить нові правила; формат { settings: {...} } теж підтримується
    const seen = await lobbyState(guests[3], lobbyId);
    expect(seen.lobby.settings.min_players).toBe(5);
    const wrapped = await patch(owner, { settings: { vote_timer_seconds: 50 } });
    expect(wrapped.status).toBe(200);
    expect(wrapped.body.data.lobby.settings.vote_timer_seconds).toBe(50);
  });

  test('старт використовує налаштування лобі; після старту змінювати правила не можна (409)', async () => {
    // min_players = 5: без п'ятого готового гравця старту немає
    for (const p of [owner, ...guests.slice(0, 3)]) expect((await post(p, `/api/lobby/${lobbyId}/ready`, { ready: true })).status).toBe(200);
    const waiting = await lobbyState(owner, lobbyId);
    expect(waiting.lobby.status).toBe('waiting');
    expect(waiting.start.reasons.map((r) => r.code)).toContain('errors.not_all_ready');

    expect((await post(guests[3], `/api/lobby/${lobbyId}/ready`, { ready: true })).status).toBe(200);
    let state = await lobbyState(owner, lobbyId);
    if (state.lobby.status === 'waiting') {
      expect((await post(owner, `/api/lobby/${lobbyId}/start`)).status).toBe(200);
      state = await lobbyState(owner, lobbyId);
    }
    expect(state.lobby.status).toBe('playing');
    expect(state.settings_editor.can_edit).toBe(false);

    const lobby = await models.Lobby.findByPk(lobbyId);
    expect(lobby.game_state.settings).toEqual(expect.objectContaining({
      discussion_timer_seconds: 120,
      vote_timer_seconds: 50,
      action_cards_per_player: 3,
      min_players: 5,
      anonymous_voting: true,
      allow_self_vote: true,
      tie_rule: 'random',
      events_enabled: false,
      disconnect_timeout_seconds: globalSettings.disconnect_timeout_seconds,
    }));
    expect(state.me.action_cards).toHaveLength(3);
    const left = (new Date(state.lobby.timer_ends_at).getTime() - Date.now()) / 1000;
    expect(left).toBeGreaterThan(100);
    expect(left).toBeLessThanOrEqual(121);

    const late = await patch(owner, { discussionDuration: 60 });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('errors.game_already_started');
  });
});

describe('Місткість бункера', () => {
  test('мінімум 2 місця і floor(гравці / 2) для 4–16 учасників; раунди узгоджені з умовою завершення', () => {
    const expected = { 4: 2, 5: 2, 6: 3, 7: 3, 8: 4, 9: 4, 10: 5, 11: 5, 12: 6, 13: 6, 14: 7, 15: 7, 16: 8 };
    for (let players = 4; players <= 16; players += 1) {
      const capacity = bunkerCapacity(players);
      expect({ players, capacity }).toEqual({ players, capacity: expected[players] });
      expect(capacity).toBeGreaterThanOrEqual(MIN_BUNKER_CAPACITY);
      expect(models.Disaster.build({}).computeCapacity(players)).toBe(capacity);

      // Одне виключення за раунд: після roundsTotal раундів живих рівно capacity → гра завершена
      const roundsTotal = players - capacity;
      expect(roundsTotal).toBeGreaterThanOrEqual(1);
      let alive = players;
      for (let round = 1; round <= roundsTotal; round += 1) {
        expect(alive > capacity).toBe(true); // до останнього раунду гра триває
        alive -= 1;
      }
      expect(alive <= capacity).toBe(true);
      expect(alive).toBe(capacity);
    }
    expect(bunkerCapacity(0)).toBe(2);
    expect(bunkerCapacity(3)).toBe(2);
  });

  test('події й картки не опускають місткість нижче 2', async () => {
    expect(clampCapacity(0)).toBe(2);
    expect(clampCapacity(-5, { min: 1 })).toBe(2);
    expect(clampCapacity(9, { max: 4 })).toBe(4);

    const { handlers } = require('../src/services/game/events/handlers');
    const ctx = (capacity, initial) => ({
      gs: { bunker_capacity: capacity, initial_player_count: initial },
      lobby: { phase: 'discussion', total_rounds: 0 },
      round: 1,
      alive: () => [],
      message: async () => {},
    });
    // Місткість уже на мінімумі: подія нічого не змінює, тож не застосовується («вхолосту» не оголошується)
    const shrink = ctx(2, 4);
    expect(await handlers.capacity_change(shrink, { delta: -1, min_capacity: 1 })).toEqual({ skipped: true });
    expect(shrink.gs.bunker_capacity).toBe(2);
    const big = ctx(5, 10);
    expect(await handlers.capacity_change(big, { delta: -10, min_capacity: 0 })).toMatchObject({ capacity: 2, previous: 5 });
    const grow = ctx(2, 4);
    expect(await handlers.capacity_change(grow, { delta: 5 })).toMatchObject({ capacity: 3 });

    const shrinking = await models.BunkerEvent.findAll({ where: { effect_type: 'capacity_change' } });
    shrinking.forEach((event) => {
      if (event.effect_data && event.effect_data.min_capacity !== undefined) {
        expect(event.effect_data.min_capacity).toBeGreaterThanOrEqual(MIN_BUNKER_CAPACITY);
      }
    });
  });
});

describe('Довідник карток дій (GET /api/game/action-cards)', () => {
  test('без токена — 401; гість отримує всі активні картки трьома мовами без даних про руки гравців', async () => {
    const anonymous = await request(app).get('/api/game/action-cards');
    expect(anonymous.status).toBe(401);

    const viewer = await guest(`Cat${RUN}`.slice(0, 20));
    const res = await request(app).get('/api/game/action-cards').set(auth(viewer.token));
    expect(res.status).toBe(200);
    const { items, timings, total } = res.body.data;
    const active = await models.ActionCard.count({ where: { is_active: true } });
    expect(items).toHaveLength(active);
    expect(total).toBe(active);
    expect(timings).toEqual([...ACTION_CARD_TIMINGS]);

    const ids = new Set();
    items.forEach((card) => {
      ids.add(card.id);
      expect(card).toEqual(expect.objectContaining({
        id: expect.any(Number),
        code: expect.any(String),
        effect_type: expect.any(String),
        target: expect.stringMatching(/^(self|other_player|none|all_other_players)$/),
        requires_second_target: expect.any(Boolean),
        attribute: expect.stringMatching(/^(none|choice|random|allowed)$/),
      }));
      expect(ACTION_CARD_TIMINGS).toContain(card.timing);
      for (const locale of ['uk', 'en', 'de']) {
        expect(card.name[locale]).toEqual(expect.any(String));
        expect(card.name[locale].length).toBeGreaterThan(0);
        expect(card.description[locale].length).toBeGreaterThan(0);
      }
      // Лише загальний довідник: жодних полів, що описують чиюсь руку
      ['player_id', 'lobby_id', 'is_used', 'used_in_round', 'owner', 'card_snapshot', 'effect_data'].forEach((field) => {
        expect(card).not.toHaveProperty(field);
      });
    });
    expect(ids.size).toBe(items.length);
    // Порядок за фазою застосування
    const order = items.map((card) => ACTION_CARD_TIMINGS.indexOf(card.timing));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe('Режим без ведучого: достроковий перехід до голосування більшістю', () => {
  let owner;
  let others;
  let lobbyId;
  let discussionEndsAt;

  beforeAll(async () => {
    owner = await guest(`Own${RUN}`.slice(0, 20));
    others = [];
    for (let i = 0; i < 4; i += 1) others.push(await guest(`A${i}_${RUN}`.slice(0, 20)));
    const created = await post(owner, '/api/lobby', { name: `Auto ${RUN}`, max_players: 6, has_host: false });
    expect(created.status).toBe(201);
    lobbyId = created.body.data.lobby.id;
    await models.Lobby.update({
      settings: { ...LOBBY_SETTINGS, auto_start_when_ready: false, discussion_timer_seconds: 6, vote_timer_seconds: 600 },
    }, { where: { id: lobbyId } });
    for (const p of others) expect((await post(p, `/api/lobby/${lobbyId}/join`)).status).toBe(200);
    for (const p of [owner, ...others]) expect((await post(p, `/api/lobby/${lobbyId}/ready`, { ready: true })).status).toBe(200);
    const started = await post(owner, `/api/lobby/${lobbyId}/start`);
    expect(started.status).toBe(200);
  });

  test('5 гравців без ведучого → 2 місця, 3 раунди; лічильник скіпу X/3', async () => {
    const state = await lobbyState(owner, lobbyId);
    expect(state.lobby.phase).toBe('discussion');
    expect(state.game.bunker_capacity).toBe(2);
    expect(state.lobby.total_rounds).toBe(3);
    expect(state.game.discussion_votes).toEqual(expect.objectContaining({ open: true, eligible: 5, needed: 3 }));
    discussionEndsAt = new Date(state.lobby.timer_ends_at).getTime();

    // Поки хтось не відкрив обов'язкову характеристику раунду, голосувати за скіп не можна
    expect(state.game.reveals_pending_count).toBe(5);
    expect(state.me.required_reveals_this_round).toBe(1);
    expect(state.me.missing_reveals).toBe(1);
    const blocked = await post(owner, `/api/game/${lobbyId}/skip-discussion`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('errors.reveals_pending');
    expect(blocked.body.error.details.count).toBe(5);
    await completeReveals([owner, ...others], lobbyId);
    expect((await lobbyState(owner, lobbyId)).game.reveals_pending_count).toBe(0);

    const first = await post(owner, `/api/game/${lobbyId}/skip-discussion`);
    expect(first.body.data).toEqual(expect.objectContaining({ voted: true, skipped: false }));
    // Повторне натискання знімає голос, третє — повертає
    expect((await post(owner, `/api/game/${lobbyId}/skip-discussion`)).body.data.voted).toBe(false);
    expect((await post(owner, `/api/game/${lobbyId}/skip-discussion`)).body.data.voted).toBe(true);
    expect((await post(others[0], `/api/game/${lobbyId}/skip-discussion`, { vote: true })).body.data.skipped).toBe(false);

    const counted = await lobbyState(others[1], lobbyId);
    expect(counted.game.discussion_votes.skip).toEqual({ votes: 2, needed: 3, voted: false });
    expect(counted.lobby.phase).toBe('discussion');
  });

  test('вибуття гравців перераховує поріг: 2 голоси з 3 живих — більшість → голосування, старий таймер не спрацьовує', async () => {
    // Вихід одного гравця: 4 живі, поріг лишається 3
    expect((await post(others[3], `/api/lobby/${lobbyId}/leave`)).status).toBe(200);
    await sleep(150);
    let state = await lobbyState(owner, lobbyId);
    expect(state.lobby.phase).toBe('discussion');
    expect(state.game.discussion_votes).toEqual(expect.objectContaining({ eligible: 4, needed: 3 }));
    expect(state.game.discussion_votes.skip.votes).toBe(2);

    // Ще один: 3 живі, поріг 2 → наявних 2 голосів достатньо
    expect((await post(others[2], `/api/lobby/${lobbyId}/leave`)).status).toBe(200);
    let voting = null;
    for (let i = 0; i < 20 && !voting; i += 1) {
      await sleep(100);
      state = await lobbyState(owner, lobbyId);
      if (state.lobby.phase === 'voting') voting = state;
    }
    expect(voting).not.toBeNull();
    expect(voting.lobby.current_round).toBe(1);
    const votingEndsAt = voting.lobby.timer_ends_at;
    expect(await systemKeys(owner, lobbyId)).toContain('chat.system.discussion_skipped');
    // Обов'язкове розкриття раунду виконано автоматично
    voting.players.filter((p) => ['active', 'disconnected'].includes(p.status)).forEach((p) => expect(p.revealed_attributes.length).toBeGreaterThanOrEqual(1));

    // Таймер обговорення минув — повторного переходу фази немає
    await sleep(Math.max(0, discussionEndsAt - Date.now()) + 700);
    const later = await lobbyState(owner, lobbyId);
    expect(later.lobby.phase).toBe('voting');
    expect(later.lobby.current_round).toBe(1);
    expect(later.lobby.timer_ends_at).toBe(votingEndsAt);
    expect(later.game.discussion_votes.skip.votes).toBe(0);
  }, 15000);

  test('пауза голосуванням більшості: залишок часу зберігається, продовження теж більшістю', async () => {
    let state = await lobbyState(owner, lobbyId);
    expect(state.lobby.phase).toBe('voting');
    expect(state.game.is_paused).toBe(false);
    expect(state.game.pause_votes).toEqual(expect.objectContaining({ open: true, enabled: true, action: 'pause', votes: 0, needed: 2 }));
    const remainingBefore = new Date(state.lobby.timer_ends_at).getTime() - Date.now();

    const first = await post(owner, `/api/game/${lobbyId}/pause-vote`);
    expect(first.status).toBe(200);
    expect(first.body.data).toEqual(expect.objectContaining({ voted: true, changed: null, is_paused: false }));
    const second = await post(others[0], `/api/game/${lobbyId}/pause-vote`, { vote: true });
    expect(second.body.data.changed).toBe('paused');
    expect(second.body.data.is_paused).toBe(true);

    state = await lobbyState(others[1], lobbyId);
    expect(state.game.is_paused).toBe(true);
    expect(state.game.isPaused).toBe(true);
    expect(Math.abs(state.game.paused_remaining_ms - remainingBefore)).toBeLessThan(3000);
    expect(state.game.pausedRemainingMs).toBe(state.game.paused_remaining_ms);
    // Поки пауза, timer_ends_at — дедлайн автопродовження (10 хв)
    const autoResumeIn = new Date(state.lobby.timer_ends_at).getTime() - Date.now();
    expect(autoResumeIn).toBeGreaterThan(9 * 60 * 1000);
    expect(autoResumeIn).toBeLessThanOrEqual(10 * 60 * 1000);
    expect(state.game.pause_votes).toEqual(expect.objectContaining({ action: 'resume', votes: 0, needed: 2 }));
    expect(await systemKeys(owner, lobbyId)).toContain('chat.system.timer_paused_by_vote');
    const remainingPaused = state.game.paused_remaining_ms;
    // Запізнілий голос «за паузу» (клієнт ще не побачив, що пауза вже стоїть) не стає голосом за продовження
    const stale = await post(others[1], `/api/game/${lobbyId}/pause-vote`, { vote: true, action: 'pause' });
    expect(stale.body.data).toEqual(expect.objectContaining({ stale: true, voted: false }));
    expect((await lobbyState(owner, lobbyId)).game.pause_votes.votes).toBe(0);
    expect((await post(owner, `/api/game/${lobbyId}/pause-vote`, { action: 'stop' })).status).toBe(422);

    await sleep(1200);
    expect((await post(owner, `/api/game/${lobbyId}/pause-vote`, { vote: true })).body.data.changed).toBeNull();
    const resumed = await post(others[1], `/api/game/${lobbyId}/pause-vote`, { vote: true });
    expect(resumed.body.data.changed).toBe('resumed');
    state = await lobbyState(owner, lobbyId);
    expect(state.game.is_paused).toBe(false);
    // Після паузи на фазу лишилося стільки ж, скільки було на момент паузи (час на паузі не «згорів»)
    const remainingAfter = new Date(state.lobby.timer_ends_at).getTime() - Date.now();
    expect(Math.abs(remainingAfter - remainingPaused)).toBeLessThan(1500);
    expect(await systemKeys(owner, lobbyId)).toContain('chat.system.timer_resumed_by_vote');
  });
});

describe('Авторозкриття по завершенні таймера обговорення', () => {
  let players;
  let lobbyId;

  beforeAll(async () => {
    players = [];
    for (let i = 0; i < 4; i += 1) players.push(await guest(`Ar${i}_${RUN}`.slice(0, 20)));
    const created = await post(players[0], '/api/lobby', { name: `Auto reveal ${RUN}`, max_players: 4, has_host: false });
    lobbyId = created.body.data.lobby.id;
    await models.Lobby.update({
      settings: { ...LOBBY_SETTINGS, auto_start_when_ready: false, discussion_timer_seconds: 2, vote_timer_seconds: 600 },
    }, { where: { id: lobbyId } });
    for (const p of players.slice(1)) expect((await post(p, `/api/lobby/${lobbyId}/join`)).status).toBe(200);
    for (const p of players) expect((await post(p, `/api/lobby/${lobbyId}/ready`, { ready: true })).status).toBe(200);
    expect((await post(players[0], `/api/lobby/${lobbyId}/start`)).status).toBe(200);
  });

  test('гравці, що не відкрили характеристику, отримують випадкове авторозкриття перед VOTING', async () => {
    // Один гравець відкриває сам, решта «тягнуть час»
    expect((await post(players[0], `/api/game/${lobbyId}/reveal`, { attribute: 'skill' })).status).toBe(200);
    const state = await waitForState(players[1], lobbyId, (s) => s.lobby.phase === 'voting', 6000);
    expect(state.lobby.phase).toBe('voting');
    expect(state.lobby.current_round).toBe(1);
    const byId = Object.fromEntries(state.players.map((p) => [p.id, p]));
    const p0 = (await lobbyState(players[0], lobbyId)).me.player_id;
    expect(byId[p0].revealed_attributes).toEqual(['skill']);
    state.players.forEach((p) => expect(p.revealed_attributes).toHaveLength(1));
    const keys = await systemKeys(players[1], lobbyId);
    expect(keys.filter((k) => k === 'chat.system.auto_revealed')).toHaveLength(3);
    expect(keys.indexOf('chat.system.voting_started')).toBeGreaterThan(keys.lastIndexOf('chat.system.auto_revealed'));
  }, 10000);
});

// ───────────────────────── події: аудит і «Голос молоді» ─────────────────────────

/** Призначає гравцеві картку характеристики за кодом (у транзакції ctx), як при генерації персонажа. */
async function setAttributeCard(ctx, player, attribute, code, extraWhere = {}) {
  const Model = models.CHARACTER_ATTRIBUTE_MODELS[attribute];
  const where = code ? { code, ...extraWhere } : { is_active: true, ...extraWhere };
  const card = await Model.findOne({ where, order: [['id', 'ASC']], transaction: ctx.transaction });
  if (!card) throw new Error(`No ${attribute} card for ${JSON.stringify(where)}`);
  const character = ctx.character(player.id);
  character[models.PlayerCharacter.ATTRIBUTE_FOREIGN_KEYS[attribute]] = card.id;
  character.snapshot = { ...character.snapshot, [attribute]: card.toSnapshot() };
  character.changed('snapshot', true);
  await character.save({ transaction: ctx.transaction });
  return card;
}

async function revealFor(ctx, player, attributes) {
  player.revealed_attributes = attributes;
  await player.save({ transaction: ctx.transaction, fields: ['revealed_attributes'] });
}

/** Готує стан гри так, щоб подія мала на що подіяти (потрібна професія, навичка, хворий гравець тощо). */
async function prepareForEvent(ctx, event) {
  const data = event.effect_data || {};
  const [first, second] = ctx.alive();
  Object.assign(ctx.gs, {
    bunker_capacity: 3,
    pending_eliminations: 1,
    force_revote: false,
    cancel_elimination: false,
    voluntary_exit: null,
    event_counts: {},
  });
  for (const player of ctx.alive()) await revealFor(ctx, player, []);
  switch (event.effect_type) {
    case 'profession_bonus':
      await setAttributeCard(ctx, first, 'profession', data.profession_codes[0]);
      break;
    case 'extra_vote':
      if (data.selection === 'profession') await setAttributeCard(ctx, first, 'profession', data.profession_codes[0]);
      break;
    case 'skill_bonus': {
      const codes = data.skill_source === 'disaster_required_skills' ? ctx.gs.disaster.required_skills : data.skill_codes;
      await setAttributeCard(ctx, first, 'skill', codes[0]);
      if (data.revealed_only) await revealFor(ctx, first, ['skill']);
      break;
    }
    case 'health_change':
      if (data.change === 'infect') {
        await setAttributeCard(ctx, first, 'health', null, { is_contagious: true });
        for (const player of ctx.alive().slice(1)) await setAttributeCard(ctx, player, 'health', null, { severity: 'healthy', is_contagious: false });
      } else if (data.change === 'heal') {
        await setAttributeCard(ctx, second, 'health', null, { severity: 'severe' });
        await revealFor(ctx, second, ['health']);
      } else {
        for (const player of ctx.alive()) await setAttributeCard(ctx, player, 'health', null, { severity: 'mild' });
      }
      break;
    default:
      break;
  }
}

/** Знімок усього, на що може вплинути подія. */
async function effectSnapshot(ctx) {
  const { event_log: log, event_counts: counts, ...gs } = ctx.gs;
  const cards = await models.PlayerActionCard.count({
    where: { player_id: ctx.players.map((p) => p.id) },
    transaction: ctx.transaction,
  });
  const rumors = await models.ChatMessage.count({
    where: { lobby_id: ctx.lobbyId, content: 'chat.system.rumor' },
    transaction: ctx.transaction,
  });
  return JSON.stringify({
    gs,
    total_rounds: ctx.lobby.total_rounds,
    characters: [...ctx.characters.values()].map((c) => ({ id: c.player_id, snapshot: c.snapshot, age: c.age })),
    revealed: ctx.players.map((p) => [p.id, p.revealed_attributes]),
    cards,
    rumors,
  });
}

describe('Аудит подій: кожна подія має обробник і реально змінює гру', () => {
  const { runGame } = require('../src/services/game/context');
  const events = require('../src/services/game/events');
  const { EVENT_EFFECT_TYPES } = require('../src/utils/constants');
  let host;
  let players;
  let lobbyId;

  beforeAll(async () => {
    host = await guest(`AuH_${RUN}`.slice(0, 20));
    players = [];
    for (let i = 0; i < 6; i += 1) players.push(await guest(`Au${i}_${RUN}`.slice(0, 20)));
    const created = await post(host, '/api/lobby', { name: `Audit ${RUN}`, max_players: 8, has_host: true });
    lobbyId = created.body.data.lobby.id;
    await models.Lobby.update({ settings: LOBBY_SETTINGS }, { where: { id: lobbyId } });
    for (const p of players) expect((await post(p, `/api/lobby/${lobbyId}/join`)).status).toBe(200);
    for (const p of players) expect((await post(p, `/api/lobby/${lobbyId}/ready`, { ready: true })).status).toBe(200);
    expect((await post(host, `/api/lobby/${lobbyId}/start`)).status).toBe(200);
  });

  test('кожен effect_type має зареєстрований обробник; дубль «Нестача кисню» прибрано', async () => {
    expect([...events.SUPPORTED_EFFECT_TYPES].sort()).toEqual([...EVENT_EFFECT_TYPES].sort());
    const all = [
      ...(await models.GameEvent.findAll({ where: { is_active: true } })),
      ...(await models.BunkerEvent.findAll({ where: { is_active: true } })),
    ];
    expect(all.length).toBeGreaterThanOrEqual(39);
    all.forEach((event) => expect(events.SUPPORTED_EFFECT_TYPES).toContain(event.effect_type));
    expect(await models.GameEvent.count({ where: { code: 'oxygen_shortage' } })).toBe(0);

    // Коди професій і навичок у подіях існують у довідниках (інакше подія ніколи б не спрацювала)
    const professions = new Set((await models.Profession.findAll()).map((row) => row.code));
    const skills = new Set((await models.Skill.findAll()).map((row) => row.code));
    all.forEach((event) => {
      const data = event.effect_data || {};
      (data.profession_codes || []).forEach((code) => expect(professions).toContain(code));
      (data.skill_codes || []).forEach((code) => expect(skills).toContain(code));
    });
  });

  test('кожна активна подія з БД застосовується без помилок і змінює стан гри', async () => {
    const all = [
      ...(await models.GameEvent.findAll({ where: { is_active: true }, order: [['id', 'ASC']] })).map((e) => ['game', e]),
      ...(await models.BunkerEvent.findAll({ where: { is_active: true }, order: [['id', 'ASC']] })).map((e) => ['bunker', e]),
    ];
    const failures = [];
    for (const [kind, event] of all) {
      try {
        await runGame(lobbyId, async (ctx) => {
          await prepareForEvent(ctx, event);
          const before = await effectSnapshot(ctx);
          const entry = await events.applyEvent(ctx, kind, event.toSnapshot(), { source: 'host' });
          if (!entry) throw new Error('not applied (skipped)');
          const after = await effectSnapshot(ctx);
          if (before === after) throw new Error('no effect on game state');
        });
      } catch (err) {
        failures.push(`${kind}:${event.code} (${event.effect_type}) — ${err.message}`);
      }
    }
    expect(failures).toEqual([]);
  }, 60000);

  test('подія, яка нічого не змінила б, не оголошується; ведучий отримує 409 event_not_applicable', async () => {
    await runGame(lobbyId, async (ctx) => {
      ctx.gs.pending_eliminations = 2;
      ctx.gs.event_counts = {};
    });
    const crisis = await models.GameEvent.findOne({ where: { code: 'resource_crisis' } });
    const before = (await systemKeys(players[0], lobbyId)).length;
    const res = await post(host, `/api/game/${lobbyId}/event`, { eventId: crisis.id });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('errors.event_not_applicable');
    expect((await systemKeys(players[0], lobbyId)).length).toBe(before);
  });
});

describe('Подія «Голос молоді»: подвійний голос наймолодшого живого гравця', () => {
  const { runGame } = require('../src/services/game/context');
  const events = require('../src/services/game/events');
  const attrs = require('../src/services/game/attributes');
  const mods = require('../src/services/game/modifiers');
  let host;
  let players;
  let lobbyId;
  const pid = {};

  beforeAll(async () => {
    host = await guest(`YuH_${RUN}`.slice(0, 20));
    players = [];
    for (let i = 0; i < 4; i += 1) players.push(await guest(`Yu${i}_${RUN}`.slice(0, 20)));
    const created = await post(host, '/api/lobby', { name: `Youth ${RUN}`, max_players: 6, has_host: true });
    lobbyId = created.body.data.lobby.id;
    await models.Lobby.update({ settings: LOBBY_SETTINGS }, { where: { id: lobbyId } });
    for (const p of players) expect((await post(p, `/api/lobby/${lobbyId}/join`)).status).toBe(200);
    for (const p of players) expect((await post(p, `/api/lobby/${lobbyId}/ready`, { ready: true })).status).toBe(200);
    expect((await post(host, `/api/lobby/${lobbyId}/start`)).status).toBe(200);
    for (const [i, p] of players.entries()) pid[i] = (await myCharacter(p, lobbyId)).player_id;
    // Вік: P3 — наймолодший (18), але його виключать у раунді 1; P1 — 19 (наступний), P0 — 45, P2 — 33
    const ages = { 0: 45, 1: 19, 2: 33, 3: 18 };
    for (const [i, age] of Object.entries(ages)) {
      await models.PlayerCharacter.update({ age }, { where: { player_id: pid[i] } });
    }
  });

  test('вік читається з поля age або з тексту біології будь-якою мовою', () => {
    expect(attrs.ageOf({ age: 31, snapshot: {} })).toBe(31);
    expect(attrs.ageOf({ age: null, snapshot: { biology: { name_uk: 'Жінка, бісексуальна, 23' } } })).toBe(23);
    expect(attrs.ageOf({ age: null, snapshot: { biology: { name_uk: '', name_en: 'Man, heterosexual, 67' } } })).toBe(67);
    expect(attrs.ageOf({ age: undefined, snapshot: { biology: { name_de: 'Frau, heterosexuell, 41 Jahre' } } })).toBe(41);
    expect(attrs.ageOf({ age: null, snapshot: { biology: { name_uk: 'Чоловік, молодий' } } })).toBeNull();
  });

  test('при однаковому мінімальному віці бонус отримує один із наймолодших випадково', async () => {
    const { handlers } = require('../src/services/game/events/handlers');
    const chosen = new Set();
    for (let i = 0; i < 40 && chosen.size < 2; i += 1) {
      const players4 = [1, 2, 3].map((id) => ({ id, nickname: `N${id}`, revealed_attributes: [] }));
      const ages = { 1: 20, 2: 20, 3: 50 };
      const ctx = {
        gs: {},
        round: 1,
        lobby: { phase: 'voting' },
        alive: () => players4,
        character: (id) => ({ age: ages[id], snapshot: {} }),
        message: async () => {},
      };
      const outcome = await handlers.extra_vote(ctx, { selection: 'youngest_active', extra_weight: 1 }, { code: 'youth_council' });
      expect(outcome.players).toHaveLength(1);
      expect([1, 2]).toContain(outcome.players[0]);
      expect(mods.voteMod(ctx, 'extra', outcome.players[0])).toBe(1);
      chosen.add(outcome.players[0]);
    }
    expect(chosen.size).toBe(2);
    // Переголосування без збереження ефектів карток не знімає бонус події
    const ctx = { gs: {}, round: 1, lobby: { phase: 'voting' } };
    mods.setVoteMod(ctx, 'extra', 7, 1, 1, { source: 'event' });
    mods.setVoteMod(ctx, 'multiplier', 7, 2, 1);
    mods.resetVoteActionEffects(ctx);
    expect(mods.voteMod(ctx, 'extra', 7)).toBe(1);
    expect(mods.voteMod(ctx, 'multiplier', 7)).toBeUndefined();
  });

  test('бонус між раундами переживає перехід до наступного VOTING, голос рахується як 2 і після голосування зникає', async () => {
    // Раунд 1: усі відкривають, P3 виключають
    await completeReveals(players, lobbyId);
    expect((await post(host, `/api/game/${lobbyId}/start-voting`)).status).toBe(200);
    expect((await post(players[0], `/api/game/${lobbyId}/vote`, { targetId: pid[3] })).status).toBe(200);
    expect((await post(players[1], `/api/game/${lobbyId}/vote`, { targetId: pid[3] })).status).toBe(200);
    expect((await post(players[2], `/api/game/${lobbyId}/vote`, { targetId: pid[3] })).status).toBe(200);
    expect((await post(players[3], `/api/game/${lobbyId}/vote`, { targetId: pid[0] })).status).toBe(200);
    expect((await post(host, `/api/game/${lobbyId}/next-phase`)).status).toBe(200);
    expect((await lobbyState(host, lobbyId)).lobby.phase).toBe('result');

    // Подія між раундами (фаза result, вердикт ще не застосовано): P3 найменший за віком, але покидає бункер
    const youth = await models.BunkerEvent.findOne({ where: { code: 'youth_council' } });
    expect(youth).not.toBeNull();
    const entry = await runGame(lobbyId, (ctx) => events.applyEvent(ctx, 'bunker', youth.toSnapshot(), { source: 'auto', trigger: 'round_end' }));
    expect(entry).not.toBeNull();
    expect(entry.outcome.players).toEqual([pid[1]]);
    expect(entry.outcome.until_round).toBe(2);

    const messages = (await request(app).get(`/api/game/${lobbyId}/chat?channel=main`).set(auth(players[0].token))).body.data.messages;
    const granted = messages.filter((m) => m.content === 'chat.system.extra_vote_granted_next');
    expect(granted).toHaveLength(1);
    expect(granted[0].metadata.params || granted[0].params || {}).toMatchObject({ votes: 2 });
    const eventIndex = messages.findIndex((m) => m.content === 'chat.system.bunker_event_triggered');
    expect(eventIndex).toBeGreaterThan(-1);
    expect(messages.indexOf(granted[0])).toBeGreaterThan(eventIndex);

    // result → раунд 2 (обговорення): бонус не скинуто
    expect((await post(host, `/api/game/${lobbyId}/next-phase`)).status).toBe(200);
    let state = await lobbyState(players[1], lobbyId);
    expect(state.lobby.current_round).toBe(2);
    expect(state.lobby.phase).toBe('discussion');
    expect(state.game.vote_bonuses).toEqual([expect.objectContaining({ player_id: pid[1], weight: 2, until_round: 2, event: 'youth_council' })]);
    expect(state.me.vote_bonus).toMatchObject({ player_id: pid[1], weight: 2 });
    expect(state.me.vote_weight).toBe(2);
    expect((await lobbyState(players[0], lobbyId)).me.vote_weight).toBe(1);

    // Раунд 2: VOTING — голос P1 важить 2
    await completeReveals(players.slice(0, 3), lobbyId);
    expect((await post(host, `/api/game/${lobbyId}/start-voting`)).status).toBe(200);
    state = await lobbyState(players[1], lobbyId);
    expect(state.lobby.phase).toBe('voting');
    expect(state.me.vote_weight).toBe(2);
    expect((await post(players[1], `/api/game/${lobbyId}/vote`, { targetId: pid[0] })).status).toBe(200);
    expect((await post(players[0], `/api/game/${lobbyId}/vote`, { targetId: pid[2] })).status).toBe(200);
    expect((await post(players[2], `/api/game/${lobbyId}/vote`, { targetId: pid[1] })).status).toBe(200);
    expect((await post(host, `/api/game/${lobbyId}/next-phase`)).status).toBe(200);
    state = await lobbyState(host, lobbyId);
    expect(state.lobby.phase).toBe('result');
    const totals = totalsOf(state.vote);
    expect(totals[pid[0]]).toBe(2);
    expect(totals[pid[2]]).toBe(1);
    expect(totals[pid[1]]).toBe(1);
    expect(state.vote.verdict.eliminate).toEqual([pid[0]]);

    // Після голосування бонус прибрано
    expect((await post(host, `/api/game/${lobbyId}/next-phase`)).status).toBe(200);
    const lobby = await models.Lobby.findByPk(lobbyId);
    expect(((lobby.game_state.vote_mods || {}).extra || {})[pid[1]]).toBeUndefined();
  });
});

describe('Ігровий процес (режим з ведучим)', () => {
  let host;
  let players; // P0..P3
  let lobbyId;
  const pid = {};

  beforeAll(async () => {
    host = await guest(`Host${RUN}`.slice(0, 20));
    players = [];
    for (let i = 0; i < 4; i += 1) players.push(await guest(`P${i}_${RUN}`.slice(0, 20)));

    const created = await post(host, '/api/lobby', { name: `Jest ${RUN}`, max_players: 6, has_host: true });
    expect(created.status).toBe(201);
    lobbyId = created.body.data.lobby.id;
    await models.Lobby.update({ settings: LOBBY_SETTINGS }, { where: { id: lobbyId } });

    for (const p of players) {
      const joined = await post(p, `/api/lobby/${lobbyId}/join`);
      expect(joined.status).toBe(200);
    }
    // До готовності всіх старт заборонено
    const early = await post(host, `/api/lobby/${lobbyId}/start`);
    expect(early.status).toBe(409);

    for (const p of players) {
      const ready = await post(p, `/api/lobby/${lobbyId}/ready`, { ready: true });
      expect(ready.status).toBe(200);
    }
    const started = await post(host, `/api/lobby/${lobbyId}/start`);
    expect(started.status).toBe(200);

    for (const [i, p] of players.entries()) {
      p.character = await myCharacter(p, lobbyId);
      pid[i] = p.character.player_id;
    }
  });

  afterAll(async () => {
    timerService.clearAll();
    await models.sequelize.close();
  });

  test('місткість бункера: 4 учасники (ведучий не рахується) → 2 місця, 2 раунди', async () => {
    const lobby = await models.Lobby.findByPk(lobbyId);
    expect(lobby.game_state.bunker_capacity).toBe(2);
    expect(lobby.game_state.bunker_capacity).toBeGreaterThanOrEqual(MIN_BUNKER_CAPACITY);
    expect(lobby.total_rounds).toBe(2);
    const state = await lobbyState(players[0], lobbyId);
    expect(state.game.bunker_capacity).toBe(2);
  });

  // ───────────── 2. приховані характеристики ─────────────

  describe('Захист прихованих характеристик', () => {
    test('кожен гравець отримав повного тримовного персонажа і 2 картки дій', async () => {
      for (const p of players) {
        const { character, action_cards: cards } = p.character;
        expect(Object.keys(character).sort()).toEqual([...CHARACTER_ATTRIBUTES].sort());
        for (const attribute of CHARACTER_ATTRIBUTES) {
          expect(character[attribute]).toEqual(expect.objectContaining({
            name_uk: expect.any(String), name_en: expect.any(String), name_de: expect.any(String),
          }));
        }
        expect(typeof character.biology.age).toBe('number');
        expect(cards).toHaveLength(2);
      }
    });

    test('ведучий не має персонажа і, як і гравці, не бачить чужих характеристик', async () => {
      const hostCharacter = await myCharacter(host, lobbyId);
      expect(hostCharacter.character).toEqual({});

      const state = await lobbyState(host, lobbyId);
      const participants = state.players.filter((p) => !p.is_host);
      expect(participants).toHaveLength(4);
      participants.forEach((p) => {
        expect(p.revealed).toEqual({});
        expect(p.revealed_attributes).toEqual([]);
      });
    });

    test('у стані лобі жодного іншого гравця немає нерозкритих даних (повний пошук по JSON)', async () => {
      for (const viewer of players) {
        const state = await lobbyState(viewer, lobbyId);
        const json = JSON.stringify(state);
        const ownTexts = new Set(CHARACTER_ATTRIBUTES.flatMap((a) => attributeTexts(viewer.character.character[a])));
        // Публічні дані: назви навичок, потрібних для катастрофи, можуть збігатися з чиєюсь навичкою
        (state.game.disaster.required_skills || []).forEach((skill) => attributeTexts(skill).forEach((t) => ownTexts.add(t)));
        // …а назва власної картки дії — з назвою чужої професії (наприклад, «Охоронець»)
        state.me.action_cards.forEach((card) => attributeTexts(card.card).forEach((t) => ownTexts.add(t)));

        expect(state.me.character).toEqual(viewer.character.character);
        state.players.filter((p) => p.id !== viewer.character.player_id).forEach((p) => expect(p.revealed).toEqual({}));

        for (const other of players.filter((p) => p !== viewer)) {
          for (const attribute of CHARACTER_ATTRIBUTES) {
            for (const text of attributeTexts(other.character.character[attribute])) {
              if (ownTexts.has(text)) continue; // збіг із власною карткою — не витік
              expect({ viewer: viewer.user.username, attribute, text, leaked: json.includes(JSON.stringify(text)) })
                .toEqual({ viewer: viewer.user.username, attribute, text, leaked: false });
            }
          }
        }
        // Подія бункера прихована до спрацювання
        expect(state.game).not.toHaveProperty('bunker_event');
      }
    });

    test('розкриття: вільний порядок (будь-яка закрита характеристика), але не більше ліміту за раунд', async () => {
      const before = await lobbyState(players[0], lobbyId);
      expect(before.me.can_reveal).toBe(true);
      expect(before.me.reveal_limit).toBe(1);
      expect(before.me.reveals_this_round).toBe(0);
      expect([...before.me.hidden_attributes].sort()).toEqual([...CHARACTER_ATTRIBUTES].sort());

      const invalid = await post(players[1], `/api/game/${lobbyId}/reveal`, { attribute: 'password' });
      expect(invalid.status).toBe(422);

      // Професія більше не обов'язкова першою: P0 відкриває хобі, P1 — фобію
      const ok = await post(players[0], `/api/game/${lobbyId}/reveal`, { attribute: 'hobby' });
      expect(ok.status).toBe(200);
      expect(ok.body.data).toEqual(expect.objectContaining({ attribute: 'hobby', reveals_this_round: 1, reveal_limit: 1 }));
      const any = await post(players[1], `/api/game/${lobbyId}/reveal`, { attribute: 'phobia' });
      expect(any.status).toBe(200);

      const second = await post(players[0], `/api/game/${lobbyId}/reveal`, { attribute: 'profession' });
      expect(second.status).toBe(409);
      expect(second.body.error.code).toBe('errors.reveal_limit');
      expect(second.body.error.details).toEqual(expect.objectContaining({ limit: 1 }));

      const after = await lobbyState(players[0], lobbyId);
      expect(after.me.can_reveal).toBe(false);
      expect(after.me.reveals_this_round).toBe(1);
      expect(after.me.hidden_attributes).not.toContain('hobby');
      expect(after.me.hidden_attributes).toHaveLength(7);

      const hostReveal = await post(host, `/api/game/${lobbyId}/reveal`, {});
      expect(hostReveal.status).toBe(403);
    });

    test('після розкриття інші бачать рівно відкриту характеристику, решта лишається прихованою', async () => {
      const state = await lobbyState(players[1], lobbyId);
      const p0 = state.players.find((p) => p.id === pid[0]);
      expect(p0.revealed_attributes).toEqual(['hobby']);
      expect(Object.keys(p0.revealed)).toEqual(['hobby']);
      expect(p0.revealed.hobby.name_uk).toBe(players[0].character.character.hobby.name_uk);
      expect(p0.revealed.hobby.name_de).toBe(players[0].character.character.hobby.name_de);

      const json = JSON.stringify(state);
      for (const attribute of CHARACTER_ATTRIBUTES.filter((a) => a !== 'hobby')) {
        const text = players[0].character.character[attribute].name_en;
        const ownTexts = [
          ...CHARACTER_ATTRIBUTES.map((a) => players[1].character.character[a].name_en),
          ...state.me.action_cards.map((card) => card.card.name_en),
          ...(state.game.disaster.required_skills || []).map((skill) => skill.name_en),
        ];
        if (!ownTexts.includes(text)) expect(json.includes(JSON.stringify(text))).toBe(false);
      }
    });

    test('чужий користувач не отримує даних гри', async () => {
      const stranger = await guest(`Str${RUN}`.slice(0, 20));
      const res = await request(app).get(`/api/game/${lobbyId}/my-character`).set(auth(stranger.token));
      expect([403, 404]).toContain(res.status);
      const lobby = await request(app).get(`/api/lobby/${lobbyId}`).set(auth(stranger.token));
      expect(lobby.status).toBe(200);
      expect(lobby.body.data.member).toBe(false);
      expect(lobby.body.data.state).toBeUndefined();
    });
  });

  // ───────────── 2a. голосування за додаткове розкриття ─────────────

  describe('Голосування за додаткове відкриття характеристики (раз за раунд)', () => {
    const extraUrl = () => `/api/game/${lobbyId}/extra-reveal`;

    test('голос перемикається, ведучий не голосує, лічильник X/Y видно в lobby:state', async () => {
      const on = await post(players[0], extraUrl());
      expect(on.status).toBe(200);
      expect(on.body.data.voted).toBe(true);
      const off = await post(players[0], extraUrl());
      expect(off.body.data.voted).toBe(false);
      const explicit = await post(players[0], extraUrl(), { vote: true });
      expect(explicit.body.data.voted).toBe(true);
      const bad = await post(players[0], extraUrl(), { vote: 'yes' });
      expect(bad.status).toBe(422);

      const byHost = await post(host, extraUrl());
      expect(byHost.status).toBe(403);
      expect(byHost.body.error.code).toBe('errors.spectator_forbidden');

      expect((await post(players[1], extraUrl(), { vote: true })).status).toBe(200);
      const state = await lobbyState(players[1], lobbyId);
      // 4 живі гравці → більшість floor(4 / 2) + 1 = 3
      expect(state.game.discussion_votes).toEqual(expect.objectContaining({ open: true, eligible: 4, needed: 3 }));
      expect(state.game.discussion_votes.extra_reveal).toEqual({ votes: 2, needed: 3, voted: true, used: false });
      expect(state.game.extra_reveal_used_this_round).toBe(false);
      expect(state.me.reveal_limit).toBe(1);
    });

    test('більшість «за» → ліміт 2 для всіх живих, 3-тє розкриття відхилено, повторне голосування в раунді заборонено', async () => {
      const endsBefore = new Date((await models.Lobby.findByPk(lobbyId)).timer_ends_at).getTime();
      const third = await post(players[3], extraUrl(), { vote: true });
      expect(third.status).toBe(200);
      expect(third.body.data.extra_reveal_used).toBe(true);
      expect(third.body.data.reveal_limit).toBe(2);
      expect(third.body.data.phase).toBe('discussion');
      expect(third.body.data.votes.extra_reveal).toEqual(expect.objectContaining({ votes: 0, used: true }));

      // Обговорення продовжено рівно на 60 с
      const endsAfter = new Date((await models.Lobby.findByPk(lobbyId)).timer_ends_at).getTime();
      expect(endsAfter - endsBefore).toBe(60 * 1000);
      // Норма раунду — 2: P1 уже відкрив одну, тож бракує ще однієї; P3 не відкривав нічого — бракує двох
      const p1 = await lobbyState(players[1], lobbyId);
      expect(p1.me.required_reveals_this_round).toBe(2);
      expect(p1.me.missing_reveals).toBe(1);
      expect((await lobbyState(players[3], lobbyId)).me.missing_reveals).toBe(2);

      const state = await lobbyState(players[0], lobbyId);
      expect(state.game.extra_reveal_used_this_round).toBe(true);
      expect(state.game.discussion_votes.extra_reveal.used).toBe(true);
      expect(state.me.reveal_limit).toBe(2);
      expect(state.me.can_reveal).toBe(true);

      const secondReveal = await post(players[0], `/api/game/${lobbyId}/reveal`, { attribute: 'trait' });
      expect(secondReveal.status).toBe(200);
      expect(secondReveal.body.data).toEqual(expect.objectContaining({ reveals_this_round: 2, reveal_limit: 2 }));
      const thirdReveal = await post(players[0], `/api/game/${lobbyId}/reveal`, { attribute: 'skill' });
      expect(thirdReveal.status).toBe(409);
      expect(thirdReveal.body.error.code).toBe('errors.reveal_limit');
      expect(thirdReveal.body.error.details).toEqual(expect.objectContaining({ limit: 2 }));

      const again = await post(players[2], extraUrl(), { vote: true });
      expect(again.status).toBe(409);
      expect(again.body.error.code).toBe('errors.extra_reveal_used');

      const { messages } = (await request(app).get(`/api/game/${lobbyId}/chat?channel=main`).set(auth(players[1].token))).body.data;
      const notice = messages.find((m) => m.content === 'chat.system.extra_reveal_activated');
      expect(notice.metadata.params).toEqual(expect.objectContaining({ limit: 2, seconds: 60 }));
    });

    test('ведучий ставить на паузу й знімає її: залишок часу зберігається; гравці в режимі з ведучим паузою не керують', async () => {
      const before = await models.Lobby.findByPk(lobbyId);
      const remainingBefore = new Date(before.timer_ends_at).getTime() - Date.now();

      const byPlayer = await post(players[0], `/api/game/${lobbyId}/pause-vote`);
      expect(byPlayer.status).toBe(403);
      expect(byPlayer.body.error.code).toBe('errors.host_controls_pause');
      const notHost = await post(players[0], `/api/game/${lobbyId}/pause`);
      expect(notHost.status).toBe(403);

      const paused = await post(host, `/api/game/${lobbyId}/pause`, { paused: true });
      expect(paused.status).toBe(200);
      expect(paused.body.data.is_paused).toBe(true);
      const state = await lobbyState(players[1], lobbyId);
      expect(state.game.is_paused).toBe(true);
      expect(Math.abs(state.game.paused_remaining_ms - remainingBefore)).toBeLessThan(2000);
      const lobbyPaused = await models.Lobby.findByPk(lobbyId);
      expect(lobbyPaused.game_state.pause).toEqual(expect.objectContaining({ paused: true, phase: 'discussion' }));
      expect(timerService.has(lobbyId)).toBe(true); // таймер запобіжника (автопродовження за 10 хв)

      // Ведучий може подовжити таймер і на паузі — змінюється збережений залишок
      const extended = await post(host, `/api/game/${lobbyId}/timer`, { seconds: 30 });
      expect(extended.status).toBe(200);
      expect(extended.body.data.paused_remaining_ms - state.game.paused_remaining_ms).toBe(30 * 1000);

      await sleep(1000);
      const resumed = await post(host, `/api/game/${lobbyId}/pause`, { paused: false });
      expect(resumed.body.data.is_paused).toBe(false);
      const remainingAfter = new Date(resumed.body.data.timer_ends_at).getTime() - Date.now();
      expect(Math.abs(remainingAfter - extended.body.data.paused_remaining_ms)).toBeLessThan(1500);
      const keys = await systemKeys(players[1], lobbyId);
      expect(keys).toContain('chat.system.host_paused');
      expect(keys).toContain('chat.system.host_resumed');
    });

    test('запобіжник: пауза довше 10 хв знімається автоматично (і переживає рестарт сервера)', async () => {
      expect((await post(host, `/api/game/${lobbyId}/pause`)).body.data.is_paused).toBe(true);
      const lobby = await models.Lobby.findByPk(lobbyId);
      const remaining = lobby.game_state.pause.remaining_ms;
      // «Рестарт»: таймери в пам'яті втрачено, відновлення з БД ставить таймер на дедлайн автопродовження
      timerService.clearAll();
      expect(await timerService.restoreAfterRestart()).toBeGreaterThanOrEqual(1);
      expect(timerService.has(lobbyId)).toBe(true);
      // Спрацювання цього таймера (через 10 хв) — знімає паузу, а не завершує фазу
      const engine = require('../src/services/game/engine');
      await engine.onTimer(lobbyId, 'discussion', new Date(lobby.timer_ends_at).toISOString());
      const state = await lobbyState(players[0], lobbyId);
      expect(state.lobby.phase).toBe('discussion');
      expect(state.game.is_paused).toBe(false);
      const left = new Date(state.lobby.timer_ends_at).getTime() - Date.now();
      expect(Math.abs(left - remaining)).toBeLessThan(1500);
      expect(await systemKeys(players[0], lobbyId)).toContain('chat.system.timer_auto_resumed');
    });
  });

  // ───────────── 3. картки дій і фази ─────────────

  describe('Картки дій: перевірка фази, власника, одноразовості, блокування', () => {
    let doubleVoteCardId;
    let cancelVoteCardId;

    beforeAll(async () => {
      [doubleVoteCardId, cancelVoteCardId] = players[0].character.action_cards.map((c) => c.id);
      await giveCard(doubleVoteCardId, 'double_vote', { timing: 'during_vote' });
      await giveCard(cancelVoteCardId, 'cancel_vote', { timing: 'during_vote' });
      await giveCard(players[1].character.action_cards[0].id, 'revote', { timing: 'after_vote' });
      // Блокування конкретного гравця (не scope: all_other_players), у будь-якій фазі до голосування
      await giveCard(players[2].character.action_cards[0].id, 'block_action_card', {
        filter: (data) => data.scope !== 'all_other_players',
      });
      await giveCard(players[3].character.action_cards[0].id, 'immunity_once', { timing: 'before_vote' });
    });

    test('картка «під час голосування» в обговоренні — 409 card_wrong_timing, картка лишається невикористаною', async () => {
      const state = await lobbyState(players[0], lobbyId);
      expect(state.lobby.phase).toBe('discussion');
      const card = state.me.action_cards.find((c) => c.id === doubleVoteCardId);
      expect(card.usable_now).toBe(false);

      const res = await post(players[0], `/api/game/${lobbyId}/action-card/${doubleVoteCardId}`);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('errors.card_wrong_timing');
      expect(res.body.error.details.timing).toEqual({ key: 'action_cards.timings.during_vote' });

      const row = await models.PlayerActionCard.findByPk(doubleVoteCardId);
      expect(row.is_used).toBe(false);
    });

    test('картка «після голосування» до голосування — 409 card_wrong_timing', async () => {
      const cardId = players[1].character.action_cards[0].id;
      const res = await post(players[1], `/api/game/${lobbyId}/action-card/${cardId}`);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('errors.card_wrong_timing');
      expect(res.body.error.details.timing.key).toBe('action_cards.timings.after_vote');
    });

    test('чужу картку зіграти не можна (403), неіснуючу — 404, ведучий карток не грає', async () => {
      const foreign = await post(players[1], `/api/game/${lobbyId}/action-card/${doubleVoteCardId}`);
      expect(foreign.status).toBe(403);
      expect(foreign.body.error.code).toBe('errors.card_not_owned');

      const missing = await post(players[1], `/api/game/${lobbyId}/action-card/99999999`);
      expect(missing.status).toBe(404);

      const byHost = await post(host, `/api/game/${lobbyId}/action-card/${doubleVoteCardId}`);
      expect(byHost.status).toBe(403);
    });

    test('заблокований гравець не може грати картки (409 card_blocked)', async () => {
      const blockCardId = players[2].character.action_cards[0].id;
      const blocked = await post(players[2], `/api/game/${lobbyId}/action-card/${blockCardId}`, { targetId: pid[3] });
      expect(blocked.status).toBe(200);

      const immunityCardId = players[3].character.action_cards[0].id;
      const res = await post(players[3], `/api/game/${lobbyId}/action-card/${immunityCardId}`);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('errors.card_blocked');

      const state = await lobbyState(players[3], lobbyId);
      expect(state.me.blocked).toBe(true);
      expect(state.me.action_cards.every((c) => !c.usable_now)).toBe(true);
    });

    test('гравець не може перемикати фази — це право ведучого', async () => {
      const res = await post(players[0], `/api/game/${lobbyId}/start-voting`);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('errors.not_host');
    });

    // ───────────── 4. підрахунок голосів ─────────────

    describe('Підрахунок голосів', () => {
      test('раунд 1: подвоєний голос і зміна голосу враховуються, виключено лідера', async () => {
        // Доки хтось не виконав норму розкриттів (2 після додаткового відкриття), ведучий не може почати голосування
        const early = await post(host, `/api/game/${lobbyId}/start-voting`);
        expect(early.status).toBe(409);
        expect(early.body.error.code).toBe('errors.reveals_pending');
        await completeReveals(players, lobbyId);
        const started = await post(host, `/api/game/${lobbyId}/start-voting`);
        expect(started.status).toBe(200);
        expect(started.body.data.phase).toBe('voting');

        // Тепер картка «під час голосування» доступна
        const state = await lobbyState(players[0], lobbyId);
        expect(state.me.action_cards.find((c) => c.id === doubleVoteCardId).usable_now).toBe(true);

        const doubled = await post(players[0], `/api/game/${lobbyId}/action-card/${doubleVoteCardId}`);
        expect(doubled.status).toBe(200);
        const again = await post(players[0], `/api/game/${lobbyId}/action-card/${doubleVoteCardId}`);
        expect(again.status).toBe(409);
        expect(again.body.error.code).toBe('errors.card_already_used');

        const self = await post(players[1], `/api/game/${lobbyId}/vote`, { targetId: pid[1] });
        expect(self.status).toBe(409);
        expect(self.body.error.code).toBe('errors.self_vote_forbidden');
        const byHost = await post(host, `/api/game/${lobbyId}/vote`, { targetId: pid[1] });
        expect(byHost.status).toBe(403);
        const ghost = await post(players[1], `/api/game/${lobbyId}/vote`, { targetId: 99999999 });
        expect(ghost.status).toBe(404);

        // P0 (×2) → P2; P1 → P2, потім змінює на P3; P2 → P3; P3 → P2
        expect((await post(players[0], `/api/game/${lobbyId}/vote`, { targetId: pid[2] })).status).toBe(200);
        expect((await post(players[1], `/api/game/${lobbyId}/vote`, { targetId: pid[2] })).status).toBe(200);
        const changed = await post(players[1], `/api/game/${lobbyId}/vote`, { targetId: pid[3] });
        expect(changed.status).toBe(200);
        expect((await post(players[2], `/api/game/${lobbyId}/vote`, { targetId: pid[3] })).status).toBe(200);
        expect((await post(players[3], `/api/game/${lobbyId}/vote`, { targetId: pid[2] })).status).toBe(200);

        const votes = await request(app).get(`/api/game/${lobbyId}/votes`).set(auth(players[1].token));
        expect(votes.status).toBe(200);
        expect(votes.body.data.my_target_id).toBe(pid[3]);

        const closed = await post(host, `/api/game/${lobbyId}/next-phase`);
        expect(closed.body.data.phase).toBe('result');

        const result = await lobbyState(players[0], lobbyId);
        const { verdict } = result.vote;
        const totals = totalsOf(result.vote);
        expect(totals[pid[2]]).toBe(3); // 2 (подвоєний) + 1
        expect(totals[pid[3]]).toBe(2);
        expect(totals[pid[0]]).toBe(0);
        expect(result.vote.results[0]).toEqual({ player_id: pid[2], votes: 3 });
        expect(verdict.eliminate).toEqual([pid[2]]);
        expect(verdict.tie).toBeFalsy();
      });

      test('після фази результату виключений стає спостерігачем: усі його характеристики відкриті, голосувати не може', async () => {
        const next = await post(host, `/api/game/${lobbyId}/next-phase`);
        expect(next.status).toBe(200);
        expect(next.body.data.phase).toBe('discussion');

        const state = await lobbyState(players[0], lobbyId);
        expect(state.lobby.current_round ?? state.game.round).toBe(2);
        const out = state.players.find((p) => p.id === pid[2]);
        expect(out.status).toBe('eliminated');
        expect(out.eliminated_in_round).toBe(1);
        expect(out.revealed_attributes.sort()).toEqual([...CHARACTER_ATTRIBUTES].sort());
        expect(out.revealed.health.name_en).toBe(players[2].character.character.health.name_en);

        const reveal = await post(players[2], `/api/game/${lobbyId}/reveal`, {});
        expect(reveal.status).toBe(403);

        // Чат спостерігачів: вибулий пише туди, живий гравець його не читає
        const spectatorMsg = await post(players[2], `/api/game/${lobbyId}/chat`, { content: 'hello from outside', channel: 'spectators' });
        expect(spectatorMsg.status).toBe(200);
        const mainMsg = await post(players[2], `/api/game/${lobbyId}/chat`, { content: 'hi', channel: 'main' });
        expect(mainMsg.status).toBe(403);
        const aliveRead = await request(app).get(`/api/game/${lobbyId}/chat?channel=spectators`).set(auth(players[0].token));
        expect(aliveRead.status).toBe(403);
      });

      test('новий раунд: голоси обговорення й додаткове розкриття скинуто, ліміт знову 1', async () => {
        const state = await lobbyState(players[0], lobbyId);
        expect(state.lobby.phase).toBe('discussion');
        // 3 живі гравці → більшість 2
        expect(state.game.discussion_votes).toEqual(expect.objectContaining({ open: true, eligible: 3, needed: 2 }));
        expect(state.game.discussion_votes.skip.votes).toBe(0);
        expect(state.game.discussion_votes.extra_reveal).toEqual({ votes: 0, needed: 2, voted: false, used: false });
        expect(state.game.extra_reveal_used_this_round).toBe(false);
        expect(state.me.reveal_limit).toBe(1);
        expect(state.me.reveals_this_round).toBe(0);
      });

      test('ведучий достроково переходить до голосування; гравець голосує за скіп лише в обговоренні', async () => {
        // Спершу всі живі мають відкрити обов'язкову характеристику раунду
        const blockedVote = await post(players[0], `/api/game/${lobbyId}/skip-discussion`, { vote: true });
        expect(blockedVote.status).toBe(409);
        expect(blockedVote.body.error.code).toBe('errors.reveals_pending');
        const blockedHost = await post(host, `/api/game/${lobbyId}/skip-discussion`);
        expect(blockedHost.status).toBe(409);
        await completeReveals([players[0], players[1], players[3]], lobbyId);

        const vote = await post(players[0], `/api/game/${lobbyId}/skip-discussion`, { vote: true });
        expect(vote.status).toBe(200);
        expect(vote.body.data).toEqual(expect.objectContaining({ voted: true, skipped: false, phase: 'discussion' }));
        const counted = await lobbyState(players[1], lobbyId);
        expect(counted.game.discussion_votes.skip).toEqual({ votes: 1, needed: 2, voted: false });

        const skipped = await post(host, `/api/game/${lobbyId}/skip-discussion`);
        expect(skipped.status).toBe(200);
        expect(skipped.body.data).toEqual({ skipped: true, phase: 'voting' });

        const state = await lobbyState(players[1], lobbyId);
        expect(state.lobby.phase).toBe('voting');
        // Голоси за скіп скинуто при зміні фази
        expect(state.game.discussion_votes.open).toBe(false);
        expect(state.game.discussion_votes.skip.votes).toBe(0);
        expect(await systemKeys(players[1], lobbyId)).toContain('chat.system.host_skipped_discussion');

        const late = await post(players[1], `/api/game/${lobbyId}/skip-discussion`, { vote: true });
        expect(late.status).toBe(409);
        expect(late.body.error.code).toBe('errors.wrong_phase');
        const hostLate = await post(host, `/api/game/${lobbyId}/skip-discussion`);
        expect(hostLate.status).toBe(409);
      });

      test('раунд 2: скасований голос не рахується → нічия → переголосування → випадковий вибір серед лідерів', async () => {

        const cancel = await post(players[0], `/api/game/${lobbyId}/action-card/${cancelVoteCardId}`, { targetId: pid[3] });
        expect(cancel.status).toBe(200);

        const eliminatedVote = await post(players[2], `/api/game/${lobbyId}/vote`, { targetId: pid[0] });
        expect(eliminatedVote.status).toBe(403);
        expect(eliminatedVote.body.error.code).toBe('errors.player_not_active');
        const voteForOut = await post(players[0], `/api/game/${lobbyId}/vote`, { targetId: pid[2] });
        expect(voteForOut.status).toBe(409);
        expect(voteForOut.body.error.code).toBe('errors.target_not_active');

        // P0 → P1, P1 → P0, P3 → P1 (голос P3 скасовано) ⇒ 1 : 1
        await post(players[0], `/api/game/${lobbyId}/vote`, { targetId: pid[1] });
        await post(players[1], `/api/game/${lobbyId}/vote`, { targetId: pid[0] });
        await post(players[3], `/api/game/${lobbyId}/vote`, { targetId: pid[1] });

        const afterTie = await post(host, `/api/game/${lobbyId}/next-phase`);
        expect(afterTie.body.data.phase).toBe('voting');
        const revoteState = await lobbyState(players[3], lobbyId);
        expect(revoteState.vote.is_revote).toBe(true);
        expect([...revoteState.vote.candidates].sort()).toEqual([pid[0], pid[1]].sort());

        // Голос лише за кандидатів
        const outsider = await post(players[0], `/api/game/${lobbyId}/vote`, { targetId: pid[3] });
        expect(outsider.status).toBe(409);
        expect(outsider.body.error.code).toBe('errors.vote_not_allowed');

        // Ефекти карток зберігаються: знову 1 : 1, ліміт переголосувань (1) вичерпано → random
        await post(players[0], `/api/game/${lobbyId}/vote`, { targetId: pid[1] });
        await post(players[1], `/api/game/${lobbyId}/vote`, { targetId: pid[0] });
        await post(players[3], `/api/game/${lobbyId}/vote`, { targetId: pid[1] });

        const closed = await post(host, `/api/game/${lobbyId}/next-phase`);
        expect(closed.body.data.phase).toBe('result');
        const { vote } = await lobbyState(players[1], lobbyId);
        const { verdict } = vote;
        const totals = totalsOf(vote);
        expect(totals[pid[0]]).toBe(1);
        expect(totals[pid[1]]).toBe(1);
        expect(totals[pid[3]]).toBe(0);
        expect(verdict.tie).toBe(true);
        expect(verdict.eliminate).toHaveLength(1);
        expect([pid[0], pid[1]]).toContain(verdict.eliminate[0]);
      });

      test('живих стало стільки, скільки місць (2): гра завершується, живі — переможці, відкрито всіх персонажів', async () => {
        const next = await post(host, `/api/game/${lobbyId}/next-phase`);
        expect(next.status).toBe(200);
        expect(next.body.data.phase).toBe('finished');
        const finish = await post(host, `/api/game/${lobbyId}/finish`);
        expect(finish.status).toBe(409);

        const state = await lobbyState(players[3], lobbyId);
        expect(state.lobby.status).toBe('finished');
        expect(state.game.finish_reason).toBe('completed');
        const alive = state.players.filter((p) => !p.is_host && p.status !== 'eliminated').map((p) => p.id).sort();
        expect([...state.game.winners].sort()).toEqual(alive);
        expect(alive).toHaveLength(2);
        state.players.filter((p) => !p.is_host).forEach((p) => expect(p.revealed_attributes).toHaveLength(8));

        const lateVote = await post(players[3], `/api/game/${lobbyId}/vote`, { targetId: pid[0] });
        expect(lateVote.status).toBe(409);
        expect(lateVote.body.error.code).toBe('errors.lobby_finished');
      });
    });
  });
});

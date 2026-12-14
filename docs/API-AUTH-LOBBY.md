# Автентифікація та лобі (HTTP і Socket.IO)

Усі відповіді API мають формат `{ "success": true, "data": … }` або
`{ "success": false, "error": { "code": "errors.…", "message": "…", "details": … } }`.
`error.code` — ключ i18n із `frontend/public/locales/*.json`, `details` — параметри для перекладу
(для помилок валідації — масив `{ field, code }`, де `code` — ключ `validation.*`).

## Auth (`/api/auth`)

| Метод | Шлях | Опис |
| --- | --- | --- |
| POST | `/register` | `{ username, password, email?, locale?, avatar_color? }` → `{ token, user }` |
| POST | `/login` | `{ login (username або email), password }` → `{ token, user }` |
| POST | `/guest` | `{ nickname?, locale? }` → гостьовий акаунт без пароля |
| GET | `/me` | профіль поточного користувача |
| PATCH | `/me` | `{ locale: uk\|en\|de, avatar_color: #RRGGBB }` |

JWT передається в `Authorization: Bearer <token>`; роль і блокування перевіряються в БД на кожному запиті
(`middleware/auth.js`: `authenticate`, `requireRole`, `requireAdmin`).
Rate limiting: увесь `/api` — 600 запитів / 15 хв з IP; невдалі входи й реєстрації — 20 / 15 хв; гості — 30 / год;
створення лобі — 20 / 10 хв; Socket.IO — 40 подій / 10 с на з'єднання (змінні `RATE_LIMIT_*`).

## Lobby (`/api/lobby`, потрібен JWT)

| Метод | Шлях | Опис |
| --- | --- | --- |
| POST | `/` | `{ name, max_players?, has_host?, nickname? }` — лобі з унікальним 6-символьним кодом |
| GET | `/current` | активне лобі користувача (для відновлення після перезавантаження) або `null` |
| GET | `/code/:code` | коротка інформація (назва, гравці, чи можна увійти) |
| GET | `/:id` | повний стан для учасника, коротка інформація для інших |
| POST | `/:id/join` | вхід, поки статус `waiting` (повторний вхід учасника ідемпотентний) |
| POST | `/:id/ready` | `{ ready? }` — встановити або перемкнути готовність |
| PATCH | `/:id/settings` | правила партії (лише організатор, лише `waiting`): тіло — об'єкт змін або `{ settings: {…} }` |
| POST | `/:id/start` | старт: з ведучим — ведучий, без ведучого — власник лобі |
| POST | `/:id/leave` | вихід |

Правила:
- Користувач може бути «зайнятий» лише в одному лобі (очікування або гра, де він ще не вибув).
- Режим **з ведучим**: ведучий має статус `spectator`, не грає й не позначає готовність; старт робить ведучий.
- Режим **без ведучого**: гра стартує автоматично, щойно всі готові й гравців не менше `min_players`
  (якщо `auto_start_when_ready = true`); інакше власник лобі натискає «Почати».
- Причини, чому старт неможливий, приходять у `state.start.reasons` (`errors.not_enough_players`, `errors.not_all_ready`, …).
- Вихід в очікуванні видаляє гравця; власник/ведучий передається найдавнішому гравцю; порожнє лобі видаляється.
  Вихід під час гри — гравець вибуває, усі його характеристики відкриваються; якщо вийшов ведучий, гра переходить в автоматичний режим.
- Старт гри: катастрофа обирається зважено, місткість = `max(2, floor(учасники / 2))` (ведучий не рахується), раундів = учасники − місткість,
  кожен отримує 8 характеристик (без повторів, поки вистачає карток) і `action_cards_per_player` карток дій.
  Налаштування «заморожуються» в `lobbies.game_state.settings`, тож зміни адміна діють лише в нових іграх.

### Правила партії від організатора

Нове лобі копіює в `lobbies.settings` (JSONB) поточні глобальні значення 8 параметрів, які організатор
(власник лобі, `players.is_host`) може змінити в кімнаті очікування. Решта налаштувань береться з глобальних
до самого старту, а на старті все разом «заморожується» в `game_state.settings`.

| Ключ (`game_settings`) | Псевдонім | Межі |
| --- | --- | --- |
| `discussion_timer_seconds` | `discussionDuration` | ціле 30…600 |
| `vote_timer_seconds` | `votingDuration` | ціле 15…180 |
| `action_cards_per_player` | `actionCardsPerPlayer` | ціле 0…5 |
| `min_players` | `minPlayers` | ціле 4…`max_players` лобі |
| `anonymous_voting` | `anonymousVoting` | `true` / `false` |
| `allow_self_vote` | `allowSelfVote` | `true` / `false` |
| `tie_rule` | `tieRule` | `revote` / `random` |
| `events_enabled` | `eventsEnabled` | `true` / `false` |

- Інший учасник отримує `403 errors.not_owner`, а спроба після старту — `409 errors.game_already_started`.
- Помилки валідації повертаються як `422 errors.validation` з `details: [{ field, code, params }]`. Можливі коди:
  `validation.setting_range { min, max }`, `setting_boolean`, `setting_option { options }`, `setting_not_editable`,
  `setting_admin_only` (тайм-аут відключеного гравця `disconnect_timeout_seconds` змінює лише адміністратор),
  `setting_duplicate`, `lobby_settings_empty`. Запит застосовується лише повністю, частково нічого не змінюється.
- Після успішної зміни готовність усіх учасників скидається, у чат іде `chat.system.lobby_settings_updated
  { nickname, settings, count }`, усім розсилаються `lobby:settings-updated { changed, by }` і новий `lobby:state`.
  Якщо значення не змінилися, нічого не відбувається.
- У `lobby:state` є `settings_editor { can_edit, editable_keys, limits, admin_only }`, щоб клієнт побудував форму.

## Socket.IO

Підключення: `io({ path: '/socket.io', auth: { token } })`. Кімнати: `user:<id>` (особисті події) і `lobby:<id>`.

Клієнт → сервер (кожна подія повертає ack `{ success, data | error }`):

| Подія | Payload |
| --- | --- |
| `lobby:join` | `{ lobbyId }` або `{ code }`, `nickname?` — вхід або перепідключення; ack і `lobby:state` містять повний стан |
| `lobby:ready` | `{ lobbyId?, ready? }` |
| `lobby:update-settings` | `{ lobbyId?, settings: { … } }` — те саме, що `PATCH /:id/settings` |
| `lobby:leave` | `{ lobbyId? }` |
| `game:start` | `{ lobbyId? }` |

Сервер → клієнти: `lobby:state` (персональний: власний персонаж і картки лише в `me`, в інших гравців — тільки
відкриті характеристики), `lobby:player-joined`, `lobby:player-ready`, `lobby:player-left`, `lobby:player-disconnected`,
`lobby:player-reconnected`, `lobby:settings-updated`, `game:started`, `game:phase-changed`, `game:timer-start`, `game:player-eliminated`,
`game:finished`, `chat:message`.

**Відключення:** гравець не вибуває одразу. Сервер запам'ятовує `players.disconnected_at` і чекає
`disconnect_timeout_seconds` (за замовчуванням 120 с). Якщо гравець повертається (`lobby:join` з тим самим JWT),
він отримує повний актуальний стан. Інакше: в очікуванні його прибирають із лобі, під час гри він вибуває.
Після рестарту сервера тайм-аути відновлюються з БД.

**Системні повідомлення чату** зберігаються як `content = ключ`, `metadata = { key, params }`. Параметри-об'єкти
`{ uk, en, de }` (наприклад, назва катастрофи) клієнт перекладає мовою користувача.

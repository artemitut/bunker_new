# Етап 4: адмін-панель

Крок 10 розділу 19 специфікації: REST API `/api/admin/*` і сторінка `/admin` (розділи 10–11).

## Як встановити поверх проєкту

Розпакуйте архів у корінь репозиторію (поруч із `backend/`, `frontend/`, `database/`).
Нових залежностей і міграцій немає: адмінка працює з моделями та таблицями Етапів 1–2.

```bash
npm run build:frontend      # перевіряє ключі locales (uk/en/de) і копіює public → dist
docker compose up -d --build
```

Сторінка: `http(s)://<домен>/admin`. Вхід — обліковий запис з `role = admin`
(створюється сидером з `ADMIN_USERNAME` / `ADMIN_PASSWORD` з `.env`).

## Файли

| Файл | Що робить |
| --- | --- |
| `backend/src/routes/admin.js` | Усі маршрути `/api/admin/*`, захищені `authenticate` + `requireAdmin` (роль перевіряється в БД на кожному запиті) |
| `backend/src/routes/index.js` | **змінено**: додано `router.use('/admin', adminRouter)` |
| `backend/src/validators/admin.js` | express-validator для id, пагінації, фільтрів, PATCH користувача |
| `backend/src/services/admin/dictionarySchemas.js` | Опис полів 12 довідників: білий список полів, правила перевірки, метадані для форм |
| `backend/src/services/admin/payload.js` | Перевірка й нормалізація тіла запиту довідника, перевірка `*_uk/_en/_de` у JSONB |
| `backend/src/services/admin/dictionaryAdminService.js` | CRUD, пошук, фільтри, сортування, пагінація |
| `backend/src/services/admin/settingsAdminService.js` | Читання й атомарне оновлення `game_settings` |
| `backend/src/services/admin/lobbyAdminService.js` | Список лобі, примусове завершення, видалення |
| `backend/src/services/admin/userAdminService.js` | Список користувачів, блокування, зміна ролі |
| `backend/src/services/admin/statsAdminService.js` | Лічильники для розділу «Статистика» |
| `frontend/public/admin.html`, `css/admin.css`, `js/admin.js` | Адмін-панель |
| `frontend/public/js/i18n.js` | Модуль i18n з `frontend-i18n.zip` (без змін) |
| `frontend/public/locales/{uk,en,de}.json` | **змінено**: додано лише нові ключі в `admin.*` (однаковий набір у трьох мовах) |

## REST API

Усі відповіді: `{ success: true, data }` або `{ success: false, error: { code, details } }`,
де `code` і `details[].code` — ключі i18n (наприклад, `admin.validation.range` з `params`).

### Довідники

`professions`, `biologies`, `health`, `hobbies`, `skills`, `traits`, `phobias`, `personal-items`,
`action-cards`, `disasters`, `bunker-events`, `game-events`:

| Метод | Шлях | Опис |
| --- | --- | --- |
| GET | `/api/admin/<довідник>` | Список. Параметри: `search` (код, назва й опис усіма мовами, id), `is_active=true\|false`, `rarity=rare,epic`, фільтри полів-перелічень (`category`, `gender`, `severity`, `effect_type`, `timing`, `trigger`, `event_type` …), `sort`, `order=asc\|desc`, `page`, `limit` (до 500). Відповідь: `items`, `total`, `page`, `pages`, `counts {all, active, inactive}`; кожен запис має `missing_translations` |
| GET | `/api/admin/<довідник>/:id` | Один запис |
| POST | `/api/admin/<довідник>` | Створення. Обов'язково: `code`, `name_uk`, `name_en`, `name_de` (+ `trigger_*` для фобій, `effect_type`, `gender`/`orientation` для біології) |
| PUT | `/api/admin/<довідник>/:id` | Повне редагування (ті самі обов'язкові поля) |
| PATCH | `/api/admin/<довідник>/:id` | Часткове: `{ "is_active": false }`, `{ "weight": 25 }`, `{ "rarity": "epic" }` тощо |
| DELETE | `/api/admin/<довідник>/:id` | Видалення. Активні ігри не ламаються: персонажі й картки зберігають знімки, зовнішні ключі — `ON DELETE SET NULL` |

Перевірки: невідомі поля ігноруються; числа в межах моделі; `age_min ≤ age_max`;
`required_skills` катастрофи — лише наявні коди навичок; у `extra_data` / `effect_data`
кожне текстове поле `*_uk` має пару `*_en` і `*_de`. Дубль `code` → `409 errors.conflict`.

`GET /api/admin/meta` — опис полів усіх довідників і перелічень (з нього адмінка будує таблиці й форми).

### Налаштування

- `GET /api/admin/settings` — усі ключі: `value`, `value_type`, `constraints`, `category`, `is_editable`, `description_uk/en/de`.
- `PUT /api/admin/settings` — атомарно, в одній транзакції:
  ```json
  { "settings": [
      { "key": "vote_timer_seconds", "value": 90 },
      { "key": "tie_rule", "value": "random", "description_de": "Regel bei Gleichstand" }
  ] }
  ```
  Також приймається `{ "vote_timer_seconds": 90 }`. Значення перевіряється за `value_type` і `constraints`;
  `is_editable = false` → `409 errors.setting_not_editable`. Кеш налаштувань скидається одразу;
  зміни діють у нових іграх (активні ігри тримають знімок у `game_state.settings`).

### Лобі

- `GET /api/admin/lobbies?status=active|all|waiting|playing|voting|finished&search=` — код, статус, фаза, гравці (живі / усього / онлайн), раунд, режим, організатор, катастрофа, список гравців.
- `POST /api/admin/lobbies/:id/finish` — примусове завершення: `status = phase = finished`, таймер скидається,
  відкриті раунди отримують `ended_at`, у `game_state.finished` записується `{ reason: 'admin', winners, … }`.
  Під час гри живі учасники оголошуються переможцями (розділ 5.1, крок 6). У кімнату лобі йдуть
  `chat:message` (`chat.system.game_finished_by_admin`), `game:phase-changed`, `game:finished { reason: 'admin', winners }`
  і персональний `lobby:state`. Тайм-аути відключення гравців скасовуються.
- `DELETE /api/admin/lobbies/:id` — видаляє лобі разом з гравцями, голосами, раундами й чатом;
  клієнти отримують `lobby:deleted` (і `game:finished { reason: 'deleted' }`, якщо гра не завершилась) та виходять з кімнати.

### Користувачі та статистика

- `GET /api/admin/users?search=&role=&status=active|blocked&guests=include|exclude|only&sort=&order=&page=`
- `PATCH /api/admin/users/:id` — `{ "is_active": false }` і/або `{ "role": "admin" }`.
  Не можна змінити себе (`admin.users.cannot_change_self`), зробити адміном гостя (`admin.users.guest_cannot_be_admin`)
  чи позбавити прав останнього активного адміна (`admin.users.last_admin`). Заблокований користувач одразу
  втрачає з'єднання Socket.IO, а будь-який його запит отримує `403 errors.account_disabled`.
- `GET /api/admin/stats` — користувачі (усього, гості, адміни, заблоковані, нові / активні за 24 год),
  лобі за статусами, ігри (триває, завершено, за 24 год), гравці онлайн, з'єднання Socket.IO,
  повідомлення, раунди, голоси, записи кожного довідника (усього / увімкнено), стан сервера.

## Адмін-панель (`/admin`)

- Окремий вхід лише для `role = admin`, власний токен `bunker.admin.token` (не змішується з ігровою сесією).
- Перемикач UK / EN / DE у шапці: перекладається весь інтерфейс і тексти з БД, без перезавантаження й без втрати
  введених у форму даних; мова зберігається в профілі адміністратора й `localStorage`.
- Довідники, картки дій, катастрофи й події: таблиця з пошуком, фільтрами, сортуванням за колонками, пагінацією;
  вмикання/вимикання, вага й рідкість змінюються прямо в рядку; позначка «Бракує перекладу».
- Модальна форма: три колонки UK / EN / DE одночасно, «Скопіювати з UK», перевірка JSON-параметрів
  (`*_uk/_en/_de`), вибір потрібних навичок для катастроф, помилки сервера показуються біля полів.
- Налаштування: згруповані за категоріями, редактори за типом (число з межами, перемикач, список, порядок
  розкриття стрілками), описи трьома мовами, збереження всіх змін однією кнопкою.
- Лобі: автооновлення кожні 10 с, список гравців, завершення й видалення з підтвердженням.
- Користувачі: пошук і фільтри, блокування/розблокування, зміна ролі.
- Адаптивна верстка (таблиці стають картками на мобільних), фокус-стилі, aria-атрибути, контраст.

## Узгодження з Етапом 3

- Змінено лише `backend/src/routes/index.js` (підключення `/admin`) і `locales/*.json` (нові ключі в `admin.*`).
  `app.js`, моделі, `lobbyService`, сокети не змінювались.
- Примусове завершення спирається на поля Етапу 2 (`status`, `phase`, `timer_ends_at`, `game_state`).
  Автомат станів Етапу 3 має ігнорувати лобі зі `status = 'finished'` при спрацюванні таймера
  (а клієнт — обробляти `game:finished` з `reason: 'admin'` і `lobby:deleted`).

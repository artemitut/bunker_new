# Бункер / Bunker

Мультиплеєрна веб-гра на виживання для 4–16 гравців. Світ спіткала катастрофа, а місць у бункері менше, ніж охочих.
Кожен гравець отримує персонажа з восьми характеристик і поступово їх розкриває; щораунду гравці голосують, кого
виключити. Хто лишився в бункері, коли живих не більше, ніж місць, — переможці. Місткість бункера —
`max(2, floor(гравці / 2))` (ведучий не рахується): 4–5 гравців → 2 місця, 6–7 → 3, 8–9 → 4, …, 16 → 8.

Весь інтерфейс, ігровий контент (довідники, події, картки дій), адмін-панель і системні повідомлення —
трьома мовами: українська (`uk`, за замовчуванням), англійська (`en`), німецька (`de`).

**Можливості**

- Режими «з ведучим» (ведучий керує фазами й таймером) і «без ведучого» (усе автоматично на сервері).
- Серверний автомат станів раундів `discussion → reveal → voting → result → [event]`, таймери з відновленням після рестарту.
- 15 типів карток дій, події бункера та випадкові ігрові події, переголосування й правило нічиєї.
  Кожна подія має робочий обробник: подія, що нічого не змінила б, не оголошується й замінюється іншою.
- Вільний порядок розкриття характеристик (будь-яка закрита картка, 1 за раунд), голосування гравців за достроковий
  перехід до голосування («До голосування (X/Y)») і за додаткове відкриття в раунді (раз за раунд, ліміт 2);
  у ведучого — кнопка «Перейти до голосування достроково».
- Обов'язкова норма відкриттів у раунді: скіп заблоковано, доки всі не відкрили характеристику, а по таймеру
  сервер відкриває випадкові за тих, хто не встиг. Додаткове відкриття подовжує обговорення на 60 с.
- Пауза таймера в обговоренні й голосуванні: кнопка ведучого або голосування гравців «Пауза для обговорення (X/Y)»,
  індикатор «ПАУЗА», автовідновлення через 10 хвилин (переживає рестарт сервера).
- Правила партії в кімнаті очікування: організатор змінює 8 параметрів (таймери обговорення й голосування, картки,
  мінімум гравців, анонімність, голос за себе, правило нічиєї, події) з валідацією меж; інші бачать їх лише для читання.
- Довідник «Усі картки дій» у шапці (лобі й гра, для гравців, ведучого та спостерігачів): пошук і фільтр за фазою.
- Жорсткий захист прихованих характеристик: інші клієнти не отримують нерозкритих даних ні через HTTP, ні через Socket.IO.
- Режим спостерігача й окремий чат спостерігачів, перепідключення без втрати стану.
- Адмін-панель `/admin`: довідники, налаштування, лобі, користувачі, статистика.
- 3D-фон на Three.js (гермодвері бункера, голограма катастрофи) і процедурний звук на Web Audio API — з перемикачами в шапці.
- Сцена реагує на події: мерехтіння світла, тривога, вода, дим, отруйний туман, струс. Без 3D замість цього грає
  легкий 2D-ефект. Якість 3D можна обрати (Авто, Висока, Середня, Низька), а на слабкому пристрої фон сам
  переходить у 2D.
- Інтерфейс і 3D-сцена змінюють палітру під категорію катастрофи.
- SVG-портрети персонажів: стать, вік і професія видно на портреті лише після того, як їх відкрили.
- Інтеграційні тести (Jest + Supertest) і CLI-симулятор повної гри.

## Зміст

1. [Розгортання через Docker Compose](#розгортання-через-docker-compose)
2. [Конфігурація (.env)](#конфігурація-env)
3. [HTTPS](#https)
4. [Адмін-панель](#адмін-панель)
5. [Симулятор гри](#симулятор-гри)
6. [Тести](#тести)
7. [Локальна розробка без Docker](#локальна-розробка-без-docker)
8. [Архітектура](#архітектура)
9. [База даних і сиди](#база-даних-і-сиди)
10. [Фронтенд: 3D і звук](#фронтенд-3d-і-звук)
11. [Документація](#документація)
12. [Усунення несправностей](#усунення-несправностей)

## Розгортання через Docker Compose

Потрібні Docker 24+ з Compose v2.

```bash
git clone <репозиторій> bunker && cd bunker      # або розпакуйте bunker-full.zip
cp .env.example .env
```

Відкрийте `.env` і **обов'язково** змініть:

| Змінна | Що вписати |
| --- | --- |
| `DB_PASSWORD` | надійний пароль PostgreSQL |
| `JWT_SECRET` | випадковий рядок ≥ 32 символів: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` або `openssl rand -hex 48` |
| `ADMIN_PASSWORD` | пароль адміністратора (≥ 8 символів) |
| `CORS_ORIGIN` | домен сайту, наприклад `https://bunker.example.com` (для локального запуску — `http://localhost`) |

Запуск:

```bash
docker compose up --build -d
docker compose ps          # postgres, backend — healthy; frontend — exited (0); nginx — healthy
```

- Гра: http://localhost (порт змінюється `HTTP_PORT`)
- Адмін-панель: http://localhost/admin
- Перевірка API: http://localhost/api/health

Що відбувається під час старту:

1. `postgres` — PostgreSQL 16, дані в томі `postgres_data`.
2. `backend` чекає на БД, застосовує міграції й ідемпотентний сидер (вимикається `RUN_MIGRATIONS_ON_START` / `RUN_SEEDS_ON_START`),
   відновлює таймери активних ігор і тайм-аути відключених гравців.
3. `frontend` — одноразовий контейнер: `frontend/build.js` перевіряє, що `uk/en/de.json` мають однаковий набір ключів
   і всі `data-i18n` ключі існують, і копіює статику в том `frontend_dist`.
4. `nginx` роздає статику, проксіює `/api/` і `/socket.io/` (WebSocket) на `backend:3000`.

Корисні команди:

```bash
docker compose logs -f backend                 # логи сервера
docker compose exec backend npm run seed       # повторно запустити сидер (нових дублікатів не буде)
docker compose exec backend npm run migrate:status
docker compose up --build -d frontend nginx    # перезібрати лише статику після змін у frontend/
docker compose down                            # зупинити (дані БД зберігаються)
docker compose down -v                         # зупинити й видалити всі томи (БД буде порожня!)
```

Оновлення до нової версії: замініть файли проєкту й виконайте `docker compose up --build -d`.
Міграції й нові записи сидів застосуються автоматично; зміни, зроблені в адмінці, сидер не перезаписує.

## Конфігурація (.env)

Повний перелік з коментарями — у [`.env.example`](.env.example). Основне:

| Група | Змінні |
| --- | --- |
| Сервер | `NODE_ENV` (`production` у Docker), `PORT` (3000), `LOG_LEVEL`, `CORS_ORIGIN` |
| Порти Nginx | `HTTP_PORT` (80), `HTTPS_PORT` (443) |
| БД | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL`, `DB_POOL_MAX` |
| JWT | `JWT_SECRET`, `JWT_EXPIRES_IN` (7d) |
| Адміністратор | `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_EMAIL` — створюється сидером, якщо його ще немає |
| Ліміти | `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_API_MAX`, `RATE_LIMIT_AUTH_MAX`, `RATE_LIMIT_GUEST_MAX`, `RATE_LIMIT_SOCKET_EVENTS_PER_10S` |
| Тести / симулятор | `TEST_DB_NAME`, `SIM_URL`, `SIM_PLAYERS`, `SIM_LANG` |

У `production` сервер не стартує з паролями й секретами за замовчуванням або без `CORS_ORIGIN`.
Ігрові параметри (таймери, кількість карток, правило нічиєї, події тощо) зберігаються в таблиці `game_settings`
і змінюються в адмін-панелі; активні ігри використовують «заморожену» на старті копію.

## HTTPS

Покладіть сертифікат у `nginx/ssl/`:

```
nginx/ssl/fullchain.pem    # сертифікат разом із ланцюжком
nginx/ssl/privkey.pem      # приватний ключ
```

і виконайте `docker compose restart nginx`. Скрипт `nginx/entrypoint/select-site.sh` сам увімкне `nginx/sites/https.conf`
(HTTP/2, HSTS, редірект HTTP → HTTPS). Без сертифікатів працює `nginx/sites/http.conf`. Не забудьте оновити `CORS_ORIGIN`.

## Адмін-панель

`/admin`, вхід обліковим записом з роллю `admin` (`ADMIN_USERNAME` / `ADMIN_PASSWORD` з `.env`).

- **Довідники** (12): професії, біологія, здоров'я, хобі, навички, риси, фобії, особисті речі, картки дій, катастрофи,
  події бункера, ігрові події — створення, редагування (усі тексти трьома мовами), рідкість, вага, вмикання/вимикання.
- **Налаштування гри** — значення з перевіркою обмежень і описи трьома мовами.
- **Лобі** — список, примусове завершення, видалення. **Користувачі** — блокування, ролі. **Статистика.**

Подробиці: [`docs/STAGE-4-ADMIN.md`](docs/STAGE-4-ADMIN.md).

## Симулятор гри

`backend/scripts/simulate-game.js` підключається до **запущеного** сервера через HTTP і `socket.io-client`
і грає повну гру шістьма ботами: реєстрація/вхід, лобі без ведучого, вхід за кодом, «Готовий», розкриття характеристик,
картки дій, голосування, виключення в режим спостерігача з чатом спостерігачів — до оголошення переможців.
Кожен крок виводиться кольоровим логом мовою `--lang`.

```bash
npm install                                              # devDependencies: socket.io-client, jest, supertest
npm run simulate -- --url http://localhost --fast        # проти Docker-розгортання (через Nginx)
npm run simulate -- --url http://localhost:3000          # проти локального `npm run dev`
npm run simulate -- --players 8 --lang en --fast
npm run simulate -- --help
```

Без Node.js на хості — у контейнері, в мережі складу:

```bash
docker compose -f docker-compose.yml -f docker-compose.test.yml run --rm tests \
  npm run simulate -- --url http://nginx --fast
```

`--fast` входить як адміністратор (`ADMIN_USERNAME` / `ADMIN_PASSWORD`) і на час старту гри ставить мінімальні
таймери (обговорення 30 с, голосування 10 с…), а глобальні налаштування одразу відновлює. Гра на 6 ботів триває
~2–3 хвилини (без `--fast` — 10–15 хвилин). Код виходу: `0` — є переможці, `1` — помилка, `2` — тайм-аут.

Усі параметри: [`docs/TESTING.md`](docs/TESTING.md#симулятор-гри-npm-run-simulate).

## Тести

Інтеграційні тести Jest + Supertest (`backend/tests/gameFlow.test.js`, 48 тестів): авторизація, захист прихованих
характеристик, вільний порядок і ліміт розкриттів, блокування карток дій у невідповідній фазі, підрахунок голосів
(подвоєння, скасування, нічия, переголосування, випадковий вибір), режим спостерігача, достроковий перехід до
голосування (ведучим і більшістю) та його блокування до виконання норми відкриттів, авторозкриття після таймера,
аудит усіх подій (кожна має обробник і реально змінює гру), подвійний голос наймолодшого гравця,
додаткове розкриття (+60 с), пауза ведучим і більшістю зі збереженням залишку часу та автовідновленням, правила партії від організатора лобі, місткість бункера (мінімум 2), довідник карток дій, фінал.

```bash
npm install
DB_HOST=localhost npm test           # потрібен доступний PostgreSQL
# або в Docker, проти PostgreSQL зі складу:
docker compose -f docker-compose.yml -f docker-compose.test.yml run --rm tests
```

Тести використовують окрему БД `<DB_NAME>_test` (або `TEST_DB_NAME`): створюють її за потреби, мігрують і заповнюють
сидами. Робоча БД не зачіпається. Детально: [`docs/TESTING.md`](docs/TESTING.md).

## Локальна розробка без Docker

Потрібні Node.js 22 і PostgreSQL 16.

```bash
cp .env.example .env        # DB_HOST=localhost, NODE_ENV=development
npm install
npm run db:setup            # міграції + сиди
npm run dev                 # backend з автоперезапуском на :3000
npm run build:frontend      # перевірка перекладів і збірка статики у frontend/dist
```

Статику з `frontend/dist` роздає Nginx (див. `nginx/snippets/app-locations.conf`); для швидкої перевірки можна
запустити будь-який статичний сервер з проксі `/api` і `/socket.io` на `:3000`.

## Архітектура

```
bunker/
├── backend/
│   ├── src/
│   │   ├── app.js, server.js        # Express 5 + Socket.IO 4, graceful shutdown, відновлення таймерів
│   │   ├── config/                  # змінні середовища, підключення Sequelize з очікуванням БД
│   │   ├── models/                  # 21 модель Sequelize (тримовні поля *_uk/_en/_de, JSONB-знімки)
│   │   ├── routes/                  # /api/health, /auth, /lobby, /game, /admin
│   │   ├── middleware/              # JWT і ролі, валідація, rate limiting, логи, обробка помилок
│   │   ├── validators/              # express-validator
│   │   ├── services/                # auth, lobby, стан лобі (фільтрація прихованих даних), чат, присутність
│   │   │   ├── game/                # рушій: engine, таймери, розкриття, голосування, модифікатори,
│   │   │   │                        # actionCards/ (реєстр 15 ефектів), events/ (події)
│   │   │   └── admin/               # адмін-API
│   │   └── socket/                  # підключення за JWT, кімнати, обробники lobby:*, game:*, chat:*
│   ├── scripts/simulate-game.js     # CLI-симулятор
│   └── tests/                       # Jest + Supertest
├── database/
│   ├── migrations/                  # Umzug
│   ├── seeds/                       # ідемпотентний сидер; data/ — базовий набір, data/extended/ — розширений
│   ├── migrator.js, cli.js
├── frontend/
│   ├── public/                      # SPA (index.html), адмінка (admin.html), css/, js/, locales/{uk,en,de}.json
│   │   └── js/                      # api, socket, game (стор), ui, app, i18n, admin, scene3d (Three.js), sound (Web Audio)
│   ├── build.js, Dockerfile
├── nginx/                           # nginx.conf, sites/ (http, https), snippets/, entrypoint/, ssl/
├── docs/                            # детальна документація
├── Dockerfile                       # образ backend (лише production-залежності)
├── docker-compose.yml               # postgres, backend, frontend, nginx
├── docker-compose.test.yml          # сервіс tests для npm test / npm run simulate у Docker
├── jest.config.js, package.json, .env.example
```

Єдиний `package.json` у корені — це пакет бекенду (його використовує `Dockerfile`); у ньому ж скрипти
`test`, `simulate` і dev-залежності `jest`, `supertest`, `socket.io-client`. Фронтенд — статичні файли без збирача
і без npm-залежностей.

**Протокол.** HTTP API: `{ success, data }` або `{ success: false, error: { code, message, details } }`, де `code` —
ключ перекладу `errors.*`. Socket.IO: підключення з `auth: { token }`, кімнати `user:<id>`, `lobby:<id>`,
`lobby:<id>:spectators`; кожна подія клієнта повертає ack у тому ж форматі. Персональний повний стан — подія `lobby:state`.
Системні повідомлення чату — ключ i18n + параметри, тож кожен клієнт бачить їх своєю мовою.

## База даних і сиди

- **Ігрові сесії:** `users`, `lobbies`, `players`, `player_characters`, `player_action_cards`, `votes`, `game_rounds`, `chat_messages`.
- **Довідники:** `professions`, `biologies`, `health_conditions`, `hobbies`, `skills`, `traits`, `phobias`, `personal_items`,
  `action_cards`, `disasters`, `bunker_events`, `game_events`, а також `game_settings`.

Кожен довідник має `code`, `name_uk/en/de`, `description_uk/en/de`, `rarity`, `weight`, `is_active`, `extra_data`.
`player_characters.snapshot` і `player_action_cards.card_snapshot` зберігають повні тримовні копії, тож зміна чи видалення
запису в адмінці не ламає активні ігри.

```bash
npm run migrate | migrate:undo | migrate:status   # 20261214000002: мінімум місткості 2 і новий опис порядку розкриття в наявній БД
npm run seed            # ідемпотентно: повторний чи паралельний запуск дає +0, правки адміністратора зберігаються
npm run db:setup        # migrate + seed
npm run check:seeds     # перевірка даних без БД: 3 мови, унікальність, посилання
```

### Початкові дані

| Таблиця | Базовий набір | Розширений пакет | Разом |
| --- | --- | --- | --- |
| professions, biologies, health_conditions, hobbies, skills, traits, phobias, personal_items | по 20 | по 50 | по 70 |
| action_cards | 12 | 15 | 27 |
| disasters | 5 | 15 | 20 |
| bunker_events / game_events | 5 / 5 | 15 / 14 | 20 / 19 |
| game_settings | 19 ключів з описами UK / EN / DE | — | 19 |
| users | адміністратор із `.env` | — | 1 |

Базовий набір лежить у `database/seeds/data/*.js`, розширений пакет (extended-seeds) — у `database/seeds/data/extended/*.js`;
`database/seeds/data/index.js` об'єднує їх. Коди двох наборів не перетинаються, тож на вже заповненій БД
`npm run seed` просто додасть нові записи.

Сидер створює лише відсутні записи (за `code`, `key`, `username`) і ніколи не перезаписує зміни адміністратора. Паралельні запуски серіалізуються через `pg_advisory_xact_lock`.

`npm run check:seeds` без підключення до БД перевіряє: унікальність кодів і назв (кожною мовою) в межах довідника,
наявність усіх трьох мов (зокрема в `extra_data` / `effect_data`), посилання на коди професій і навичок
у катастрофах та подіях, а також кожен запис валідаторами моделей Sequelize (переліки, діапазони, вік, ємність бункера).

## Фронтенд: 3D і звук

У шапці поруч із перемикачем мови — дві кнопки: 🔊 (звук) і **3D** (фон). Вибір зберігається в `localStorage`
(`bunker.sound`, `bunker.scene3d`), підписи кнопок перекладено (`locales/*.json`, розділ `effects`).

- **3D-фон** (`js/scene3d.js`, Three.js r187 локально в `js/vendor/three/`): гермодвері бункера реагують на фазу гри
  (лобі, обговорення, голосування, виключення, старт, фінал), голограма катастрофи в панелі катастрофи. Автоматично знижує
  якість на слабких пристроях; без WebGL 2 кнопка ховається, а інтерфейс працює як звичайно. Докладно: [`frontend/SCENE3D.md`](frontend/SCENE3D.md).
- **Звук** (`js/sound.js`, Web Audio API, без аудіофайлів): переворот картки, картка дії, сирена голосування,
  цокання останніх 30 с таймера, гермодвері на старті й фіналі, виключення. Запускається після першої взаємодії
  користувача. Докладно: [`frontend/SOUND.md`](frontend/SOUND.md).

## Документація

| Файл | Зміст |
| --- | --- |
| [`docs/API-AUTH-LOBBY.md`](docs/API-AUTH-LOBBY.md) | Автентифікація, лобі, Socket.IO лобі, відключення |
| [`docs/STAGE-3-GAME.md`](docs/STAGE-3-GAME.md) | Ігрове ядро: правила, фази, картки, події, `/api/game/*`, усі події Socket.IO |
| [`docs/STAGE-4-ADMIN.md`](docs/STAGE-4-ADMIN.md) | Адмін-панель і `/api/admin/*` |
| [`docs/TESTING.md`](docs/TESTING.md) | Тести й симулятор |
| [`frontend/FRONTEND.md`](frontend/FRONTEND.md), [`frontend/I18N.md`](frontend/I18N.md) | Клієнт, контракт подій, локалізація |
| [`frontend/SCENE3D.md`](frontend/SCENE3D.md), [`frontend/SOUND.md`](frontend/SOUND.md) | 3D-фон і звук |
| [`database/seeds/data/extended/README.md`](database/seeds/data/extended/README.md) | Розширений пакет сидів |

## Усунення несправностей

| Симптом | Причина й рішення |
| --- | --- |
| `backend` не стартує: `Invalid production configuration` | У `.env` лишилися значення за замовчуванням або немає `CORS_ORIGIN`. Виправте й `docker compose up -d backend` |
| `nginx` чекає й не стартує | Чекає на healthy `backend` і завершений `frontend`: `docker compose logs backend frontend` |
| `frontend` завершився з кодом 1 | `build.js` знайшов розбіжність ключів у `locales/*.json` — повідомлення в `docker compose logs frontend` |
| Помилка CORS / сокет не підключається | `CORS_ORIGIN` має точно збігатися з адресою сайту (схема, домен, порт) |
| 429 «Забагато запитів» | Ліміти `RATE_LIMIT_*` у `.env` (за Nginx враховується реальна IP-адреса клієнта) |
| `npm test`: `could not be created (permission denied)` | Користувач БД без `CREATEDB`: один раз `CREATE DATABASE bunker_test OWNER bunker;` |
| Симулятор: `--fast needs ADMIN_PASSWORD` | Передайте `--admin-pass` або запускайте з каталогу проєкту з `.env` |

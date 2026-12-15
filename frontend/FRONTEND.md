# Клієнт «Бункера» (Етап 5)

Статичний SPA без фреймворків: `public/` → `dist/` (`node frontend/build.js` перевіряє однаковість ключів `uk/en/de.json`
і що кожен `data-i18n` у HTML існує). Socket.IO-клієнт підключається з `/socket.io/socket.io.js`, який роздає backend через Nginx.

| Файл | Призначення |
| --- | --- |
| `public/index.html` | Розмітка всіх екранів: вхід/реєстрація/гість → головна → лобі → ігровий стіл → фінал |
| `public/css/style.css` | Адаптивна темна тема (мобільні вкладки < 900px), режим спостерігача `body.is-spectator`, фокус, `prefers-reduced-motion`, `forced-colors` |
| `public/js/i18n.js` | Локалізація (з треду локалізації, без змін) |
| `public/js/api.js` | `fetch` + JWT (`localStorage['bunker.token']`), `ApiError { code, status, details }`, тайм-аути, 401 → подія `api:unauthorized` |
| `public/js/socket.js` | Socket.IO з JWT у `handshake.auth.token`, `emit()` з ack → Promise, автоперепідключення з `lobby:join { lobbyId }` |
| `public/js/game.js` | Стор: лобі, раунд, фаза, гравці, розкриті характеристики, голосування, картки дій, події, чат, таймер за `timer_ends_at` (з поправкою годинника) |
| `public/js/ui.js` | Рендер екранів, картка персонажа з кнопками розкриття, меню карток, оверлеї (голосування, результати, виключення, події, переможці), чати, тости |
| `public/js/app.js` | Маршрутизація (`#/login`, `#/`, `#/lobby/CODE`, `#/game/CODE`, `#/final/CODE`, запрошення `#/join/CODE`), відновлення сесії, дії |

## Контракт подій (узгоджено з бекендом Етапу 3)

Клієнт → сервер (усі з ack `{ success, data | error: { code, details } }`, у payload завжди `lobbyId`):
`lobby:join`, `lobby:ready`, `lobby:leave`, `game:start`, `game:reveal { attribute }`, `game:vote { targetId }`,
`game:start-voting`, `game:next-phase`, `game:use-action-card { cardId, targetId?, secondTargetId?, attribute?, attributes? }`,
`game:volunteer`, `game:adjust-timer { seconds }`, `game:trigger-event { eventId? }`, `game:finish`,
`game:skip-discussion { vote? }` (гравець — голос «До голосування (X/Y)», ведучий — миттєвий перехід),
`game:extra-reveal-vote { vote? }`, `game:pause-timer { paused? }` (ведучий), `game:pause-vote { vote?, action }`, `lobby:update-settings { settings }`, `chat:send { content, channel }`, `chat:history { channel }`.

Сервер → клієнт: `lobby:state` (джерело правди), `lobby:player-*`, `game:started`, `game:phase-changed`, `game:timer-start`,
`game:timer-end`, `game:attribute-revealed`, `game:vote-cast`, `game:player-eliminated`, `game:action-card-used`, `game:event`,
`game:new-round`, `game:finished`, `game:discussion-votes`, `game:extra-reveal-activated`, `game:timer-paused`, `game:timer-resumed`, `game:pause-votes`, `chat:message`. Необов'язкові поля стану, які клієнт використовує, якщо вони є:
`state.vote { voted, my_target_id, candidates, results, immune, verdict }`, `me.next_reveal`, `me.revealed_this_round`,
`me.hidden_attributes`, `me.reveals_this_round`, `me.reveal_limit`, `me.can_reveal`, `state.game.discussion_votes`,
`state.game.extra_reveal_used_this_round`, `state.game.is_paused`, `state.game.paused_remaining_ms`,
`state.game.pause_auto_resume_at`, `state.game.pause_votes`, `state.game.reveals_pending_count`,
`me.required_reveals_this_round`, `me.missing_reveals`,
`me.action_cards[].blocked`, `state.game.events`, `state.game.volunteer`, `state.chat { main, spectators }`.

Блок «Налаштування гри» в лобі: для організатора (`state.settings_editor.can_edit`) це форма з межами з
`settings_editor.limits`, клієнтською перевіркою й показом серверних помилок біля полів; незбережені зміни не
перетираються оновленнями `lobby:state`. Іншим гравцям і в грі (згорнутий блок у панелі катастрофи) правила показано
лише для читання. Тайм-аут відключеного гравця завжди лише інформаційний.

Довідник «Усі картки дій» (кнопка 🃏 у шапці, видима після входу) завантажує `GET /api/game/action-cards` один раз
за сесію сторінки й показує модальне вікно з пошуком за назвою/описом і фільтром за `timing`; закривається хрестиком,
`Esc` або кліком поза вікном.

Файли Етапу 1 `public/css/main.css` і `public/js/status.js` більше не потрібні (сторінку стану замінив SPA) — їх видалено.

## Візуал v6: тема катастрофи, портрети, реакція на події, якість 3D

- **Тема під катастрофу.** На ігровому столі й фінальному екрані `body[data-disaster-theme="<категорія>"]` змінює
  `--accent`, рамки, поверхні й тонований фон: військова — червоно-помаранчева, біологічна — отруйно-зелена,
  космічна — фіолетова, природна — бурштинова, кліматична — крижана, техногенна — електрично-бірюзова.
  Контраст тексту на акценті ≥ 4,5:1. Режим спостерігача має пріоритет над темою.
- **SVG-портрети** (`js/portrait.js`, `window.portrait.build({ seed, gender, age, category })`). У грі кружечок
  з ініціалом замінюється портретом:
  - зачіска й борода залежать від статі;
  - сивина, залисини й зморшки залежать від віку (до 30, 30–49, 50–64, 65+);
  - головний убір чи аксесуар залежить від категорії професії: медицина, інженерія, ремесла, аграрії, сервіс,
    освіта, безпека, наука, мистецтво, менеджмент.

  Свій персонаж малюється повністю, а для чужих беруться лише відкриті біологія й професія. Поки біологію не
  відкрито, на місці обличчя тінь і «?». Тон шкіри й колір волосся визначає стабільний сід гравця, тож вони нічого
  не розкривають. Вибулі гравці показуються сірими. Великий портрет є в панелі «Мій персонаж».
- **Реакція на події** (`js/eventfx.js`). На `game:event` клієнт визначає вид ефекту. Якщо 3D увімкнено, ефект
  грає сцена (`Scene3D.playEventEffect`). Інакше на 1,5–3 с з'являється CSS-шар `.event-fx--*`, а для поштовху
  струшується інтерфейс.
- **Якість 3D.** Список «Авто / Висока / Середня / Низька» біля кнопки «3D». Автоматичний перехід у 2D показує
  тост `effects.scene3d_auto_off`. Деталі в [SCENE3D.md](SCENE3D.md).

## Пауза й обов'язкові відкриття (v4)

- Поки `game.is_paused`, біля таймера показується індикатор «ПАУЗА» з часом автовідновлення, локальний відлік
  зупинено, а таймер показує збережений залишок (`paused_remaining_ms`).
- Без ведучого в панелі фази є кнопка «Пауза для обговорення (X/Y)» / «Продовжити гру (X/Y)» (`#btn-pause-vote`).
  У ведучого в панелі керування є кнопка «Пауза» / «Продовжити гру».
- Кнопка «До голосування» та скіп ведучого вимкнені, поки `reveals_pending_count > 0`; підказка показує, скільки
  гравців ще не відкрили характеристику, а в «Моєму персонажі» видно прогрес обов'язкової норми.

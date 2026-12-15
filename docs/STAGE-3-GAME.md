# Етап 3: ігрове ядро

Сервер — єдине джерело правди про стан гри. Уся логіка в `backend/src/services/game/`; HTTP (`/api/game/*`)
і Socket.IO викликають ті самі функції `engine.js`.

## Структура

| Файл | Призначення |
| --- | --- |
| `services/gameService.js` | Старт гри: зважений вибір катастрофи (`weight`, лише `is_active`), ємність, подія бункера, генерація персонажів, роздача карток дій |
| `services/characterService.js` | Зважений вибір карток характеристик, тримовні JSONB-знімки в `player_characters.snapshot` |
| `services/game/context.js` | `runGame()`: транзакція + `SELECT … FOR UPDATE` рядка лобі; побічні ефекти (emit, таймери) виконуються лише після коміту |
| `services/game/engine.js` | Автомат станів, переходи фаз, керування ведучого, точки входу |
| `services/game/timerService.js` | Серверні таймери за `lobbies.timer_ends_at`, відновлення після рестарту |
| `services/game/reveal.js` | Розкриття характеристик у вільному порядку, ліміт добровільних розкриттів за раунд (1 або 2) |
| `services/game/discussionVotes.js` | Голосування в обговоренні: достроковий перехід до голосування та додаткове розкриття |
| `services/actionCardCatalog.js` | Довідник усіх активних карток дій (`GET /api/game/action-cards`) |
| `utils/capacity.js` | Місткість бункера: `max(2, floor(гравці / 2))`, обмеження змін місткості |
| `services/game/voting.js` | Голоси, ваги, імунітети, нічия (`tie_rule`), вердикт |
| `services/game/modifiers.js` | Імунітети, модифікатори голосів, блокування карток, модифікатори таймерів |
| `services/game/attributes.js` | Заміна / обмін / зміна здоров'я характеристик |
| `services/game/actionCards/` | Реєстр обробників карток дій за `effect_type` |
| `services/game/events/` | Події бункера, ігрові події між раундами, журнал і записи в `game_rounds` |
| `services/lobbyStateService.js` | Персональний стан для кожного клієнта (фільтрація прихованих даних) |
| `services/chatService.js` | Чат: канали `main` / `spectators`, права, екранування, rate limit |

## Цикл гри

```
discussion → voting → result → [event] → наступний раунд / finished
```

- **Старт.** Місткість бункера = `max(2, floor(учасники / 2))`, де учасники — гравці без ведучого
  (4–5 → 2, 6–7 → 3, 8–9 → 4, 10–11 → 5, … 16 → 8); раундів = учасники − місткість. Гра завершується, коли живих
  не більше, ніж місць (`alive ≤ bunker_capacity`). Події й картки, що змінюють місткість (`capacity_change`), не можуть
  опустити її нижче 2 (і підняти вище «учасники − 1»). Поле `bunker_capacity` катастрофи лишається довідковим. У режимі «з ведучим»
  ведучий не грає й не отримує персонажа. Кожен гравець отримує 8 характеристик і `action_cards_per_player` (2) карток дій.
  Подія бункера вибирається на старті й прихована, доки не спрацює.
- **discussion.** За раунд гравець відкриває одну будь-яку закриту характеристику у довільному порядку
  (`attribute_reveal_order` — лише підказка для автоматичного розкриття). Понад ліміт раунду —
  `409 errors.reveal_limit { limit }`. Примусові розкриття від карток і подій (`mode: 'forced'`) у ліміт не зараховуються.
- **Обов'язкова норма відкриттів.** Кожен живий гравець мусить відкрити в раунді `required_reveals_this_round`
  характеристик: 1, або 2 після активації додаткового відкриття (але не більше, ніж у нього лишилося закритих).
  Поки хоч один живий гравець не виконав норму, достроковий перехід до голосування заблоковано: голос «так» за скіп,
  `game:skip-discussion` ведучого та `game:start-voting` у фазі обговорення повертають
  `409 errors.reveals_pending { count, players }`. Коли таймер обговорення закінчується (або ведучий натискає
  `game:next-phase`), сервер сам відкриває випадкові закриті характеристики тим, хто не виконав норму
  (`mode: 'auto'`, `chat.system.auto_revealed`), і лише потім перемикає фазу на `voting`.
  У стані: `me.required_reveals_this_round`, `me.missing_reveals`, `game.reveals_pending_count`.
- **Голосування в обговоренні** (лише живі гравці в статусі `active`, без ведучого й спостерігачів; більшість —
  `floor(живі / 2) + 1`; повторне натискання знімає голос, `{ vote: true|false }` задає його явно):
  - *достроковий перехід до голосування* — щойно набрано більшість, фаза перемикається на `voting`
    (`chat.system.discussion_skipped`); у режимі з ведучим його `game:skip-discussion` перемикає фазу одразу
    (`chat.system.host_skipped_discussion`). Новий таймер голосування замінює таймер обговорення, а застаріле
    спрацювання старого таймера ігнорується (перевірка фази й `timer_ends_at`);
  - *додаткове відкриття* — після більшості ліміт і обов'язкова норма розкриттів у поточному раунді зростають з 1
    до 2 для всіх живих, а обговорення подовжується на 60 с (`gs.extra_reveal_round`,
    `chat.system.extra_reveal_activated { limit, seconds: 60 }`, подія
    `game:extra-reveal-activated { round, limit, added_seconds, timer_ends_at }` і новий `lobby:state`). Якщо гру
    на паузі, 60 с додаються до збереженого залишку. Не більше 1 разу за раунд (`409 errors.extra_reveal_used`).
  - Голоси скидаються при будь-якій зміні фази; голос вибулого гравця видаляється, а поріг перевіряється повторно після
    вибуття, виходу чи відключення гравця.
  - Лічильники — у `lobby:state` → `game.discussion_votes { open, eligible, needed, skip: { votes, needed, voted },
    extra_reveal: { votes, needed, voted, used } }`, `game.extra_reveal_used_this_round`, `game.reveal_limit`,
    а також `me.reveals_this_round`, `me.reveal_limit`, `me.can_reveal`, `me.hidden_attributes`.
- **voting.** Голосують лише гравці в статусі `active`: відключені не голосують і не блокують завершення. Голос можна
  змінити (до 5 разів). Без ведучого голосування закривається, коли проголосували всі або вийшов таймер.
- **Підрахунок.** Скасовані голоси (`cancel_vote`), множники (`double_vote`), перенаправлення та відбиття (`steal_vote`)
  ураховуються; гравці з імунітетом не можуть бути виключені (за картки з `fallback: next_most_votes` виключається
  наступний за голосами). Нічия: `tie_rule = revote` → переголосування між лідерами (до `max_revotes`), далі випадковий
  вибір; `tie_rule = random` → одразу випадковий вибір.
- **result.** Вердикт видно всім; картки з timing `after_vote` (переголосування, алібі) ще можуть його змінити.
  Виключення застосовується після завершення фази result.
- **Виключений гравець** стає `eliminated`: усі його характеристики відкриваються, він стає спостерігачем
  (не голосує, не відкриває характеристики, не грає картки), переходить у кімнату `lobby:<id>:spectators` і бачить
  чат спостерігачів.
- **event.** З імовірністю `event_chance_percent` між раундами відбувається випадкова ігрова подія.
- **Фініш.** Гра завершується, щойно живих гравців не більше за ємність бункера. Живі гравці — переможці;
  після фіналу всі персонажі відкриваються.

### Режими керування

| | Без ведучого | З ведучим |
| --- | --- | --- |
| Переходи фаз | Сервер за таймерами та умовами (усі розкрили / усі проголосували) | Ведучий: `game:next-phase`, `game:start-voting` |
| Таймер вийшов | Автоматичний перехід | `game:timer-end` і `game.timer_expired = true`, фаза чекає на ведучого |
| Пауза | Голосування живих гравців «Пауза для обговорення (X/Y)» / «Продовжити гру (X/Y)» | `game:pause-timer` |
| Додатково | — | `game:adjust-timer` (±N с), `game:trigger-event`, `game:finish` |

### Таймери

Тривалості фаз беруться з налаштувань: `discussion_timer_seconds`, `reveal_timer_seconds`, `vote_timer_seconds`,
`result_timer_seconds`, `event_timer_seconds`. Події можуть їх змінювати (`timer_modifier`). Сервер зберігає `timer_ends_at`
у БД і розсилає час завершення (`game:timer-start { phase, ends_at }`). Після рестарту `timerService.restoreAfterRestart()`
перепланує таймери всіх лобі в `playing`/`voting`: прострочені спрацьовують одразу. Застарілий таймер (фаза або час
змінилися) і таймер завершеного лобі ігноруються.

### Пауза таймера

Паузу можна поставити лише у фазах `discussion` і `voting`.

- **З ведучим** — `game:pause-timer { paused? }` (без `paused` перемикає стан), чат `host_paused` / `host_resumed`.
- **Без ведучого** — голосування живих гравців у статусі `active` (`game:pause-vote { vote?, action }`), більшість
  `floor(n / 2) + 1`; чат `timer_paused_by_vote` / `timer_resumed_by_vote { votes, total }`. `action` (`pause` |
  `resume`) — це дія, яку бачив клієнт: якщо стан уже змінився, голос ігнорується (`stale: true`), тож запізнілий
  «продовжити» не стане голосом за нову паузу. У режимі з ведучим гравцям повертається
  `403 errors.host_controls_pause`, ведучому — `403 errors.use_host_pause`.
- Голоси скидаються при зміні стану паузи, зміні фази та вибутті гравця.

Збереження стану:

- `game_state.pause = { paused, remaining_ms, paused_at, auto_resume_at, phase, round, by }`, де
  `remaining_ms = max(1000, timer_ends_at − now)`.
- Поки гра на паузі, `lobbies.timer_ends_at` зберігає момент автоматичного відновлення (now + 10 хв). Тому
  `restoreAfterRestart()` працює без змін: після рестарту таймер планується на цей момент, а `onTimer` бачить паузу
  й відновлює гру (`chat.system.timer_auto_resumed`), а не перемикає фазу.
- Під час відновлення `timer_ends_at = now + remaining_ms`, і розсилаються `game:timer-resumed` та `game:timer-start`.
- `game:adjust-timer` на паузі змінює збережений залишок.

У `lobby:state` → `game` є такі поля:

- `is_paused`, `paused_remaining_ms` і `pause_auto_resume_at`;
- аліаси `isPaused` і `pausedRemainingMs`;
- `pause_votes { open, enabled, action, votes, needed, voted }`.

## Картки дій

Обробник вибирається за `effect_type`. Перед виконанням сервер перевіряє: власника, одноразовість (`is_used`),
блокування (`block_action_card`), статус гравця (`active`) і `timing`:

| timing | Фази |
| --- | --- |
| `anytime` | discussion, reveal, voting, result, event |
| `before_vote` | discussion, reveal |
| `during_vote` | voting |
| `after_vote` | result |

| effect_type | Параметри запиту | Параметри `effect_data` |
| --- | --- | --- |
| `immunity_once` | — | `duration_votes`, `fallback` (`next_most_votes`) |
| `immunity_conditional` | — | `condition` (`tie`), `max_votes_against` |
| `protect_ally` | `targetId` | `allow_self`, `duration_votes` |
| `sabotage` | `targetId` | `removes[]` |
| `swap_one` / `swap_two` | `attribute` / `attributes[]` | `count`, `attribute_choice`, `allowed_attributes`, `excluded_attributes` |
| `peek_attribute` | `targetId`, `attribute` / `attributes[]` | `count`; результат лише власнику |
| `exchange_attributes` | `targetId`, `attribute` | `revealed_only`, `hidden_only`, `blind`, `excluded_attributes` |
| `cancel_vote` | `targetId` | — |
| `double_vote` | — | `multiplier` |
| `block_action_card` | `targetId` | `scope` (`all_other_players`), `duration_rounds` / `duration_votes` |
| `revote` | — | `keep_action_effects`, `only_if_self_eliminated` |
| `extra_reveal` | `targetId`, `attribute` | `attribute_choice`, `random_attribute` |
| `steal_vote` | `targetId`, `secondTargetId` | `mode` (`reflect_first_against_self`) |
| `random_event` | — | `source` (`game_events` / `bunker_events`), `exclude_event_types`, `ignore_chance` |

Публічний результат розсилається в `game:action-card-used`, приватний (наприклад, підглянуті характеристики) —
лише власнику в `game:action-card-result` і зберігається в `player_action_cards.use_result.private`.

## Події

- **Подія бункера** (`bunker_events`): тригери `round_start`, `round_end`, `vote_start`, `vote_end`, `random`;
  ураховуються `chance`, `max_times_per_game`, `events_enabled`.
- **Ігрові події** (`game_events`) між раундами або з картки / від ведучого.
- Типи ефектів: `profession_bonus`, `skill_bonus`, `cancel_elimination`, `extra_vote`, `double_elimination`,
  `voluntary_exit` (`game:volunteer`), `revote`, `reveal_attribute_all`, `shuffle_attribute`, `timer_modifier`,
  `capacity_change`, `grant_action_card`, `health_change`, `announcement`.
- Кожна подія потрапляє в `lobbies.game_state.event_log`, у `game_rounds.vote_results.events` (ігрова — також у
  `game_rounds.event_id` / `event_snapshot`), у чат (`chat.system.event_triggered` / `bunker_event_triggered`) і в
  `game:event`. Повідомлення ефекту (хто отримав голос, імунітет тощо) йдуть у чаті одразу після оголошення події.

### Жодна подія не працює «вхолосту» (аудит v5)

- Кожен `effect_type` з `EVENT_EFFECT_TYPES` має обробник (`events.SUPPORTED_EFFECT_TYPES`), а адмінка не дає
  зберегти інший тип. Коди професій і навичок у `effect_data` звірено з довідниками.
- Якщо обробник нічого не змінив би, він повертає `{ skipped: true }`. Тоді подія не оголошується, не потрапляє
  в журнал і не зараховується в `max_times_per_game`. Таке буває, коли немає гравця з потрібною професією чи
  навичкою, місткість уже на межі, вікно «Доброволець» уже відкрите, переголосування вже заплановане,
  характеристику вже відкрили всі, усі вже здорові або заражені, тощо.
- Випадкова подія між раундами або з картки `random_event` у такому разі замінюється іншою з пулу.
  Ведучий, який обрав конкретну подію, отримує `409 errors.event_not_applicable { event }`.
- Ефекти, видані між раундами (фази `result` / `event` або раунд без голосування), діють у наступному раунді.
  Гравців, яких зараз виключать за вердиктом, бонуси не стосуються.

| effect_type | Що робить | Деталі |
| --- | --- | --- |
| `profession_bonus` / `skill_bonus` | Імунітет гравцям із професією / навичкою | Чат `event_immunity_granted` для кожного; `skill_source: disaster_required_skills` бере навички катастрофи |
| `extra_vote` | Додатковий голос | `selection`: `youngest_active`, `oldest_active`, `profession` або випадковий гравець; див. нижче |
| `cancel_elimination` | Скасування виключення | Вердикт, який ще не застосовано (`vote_end`, фаза result), інакше найближче голосування |
| `double_elimination` | Двоє покидають бункер | Лише якщо після цього лишиться щонайменше `min_remaining_rounds` зайвих |
| `voluntary_exit` | Вікно «Доброволець» | Вікно з картки закривається з початком голосування |
| `revote` | Переголосування | На `vote_end` одразу, інакше в найближчому голосуванні |
| `reveal_attribute_all` | Примусове розкриття характеристики всім | Лише тим, у кого вона ще закрита |
| `shuffle_attribute` | Обмін характеристикою між двома гравцями | Пара з різними картками; чат `event_attribute_swapped`, відкриті значення оновлюються в усіх |
| `timer_modifier` | Зміна тривалості фаз | Подія з картки або від ведучого посеред фази змінює й поточний таймер |
| `capacity_change` | ±місця в бункері | Не нижче 2 і не вище «учасники − 1»; `total_rounds` перераховується |
| `grant_action_card` | Нова картка дій | Випадковому або всім активним гравцям |
| `health_change` | Погіршення, лікування, зараження | Лише тим, кому це щось змінить. Постраждалим особисто приходить `game:event-personal { text }` (`announcement_*`). Відкрите здоров'я оновлюється в усіх |
| `announcement` | Анонімна чутка зі справжнім значенням закритої характеристики | Якщо потрібна вже відкрита в усіх, береться інша закрита |

Ігрову подію `oxygen_shortage` («Нестача кисню») видалено: вона дослівно дублювала `resource_crisis`.
Із наявних БД її прибирає міграція `20261214000003-events-audit.js`. Посилання в `game_rounds.event_id` стають
`NULL`, а знімок події лишається в `event_snapshot`.

### Подвійний голос наймолодшого («Голос молоді», `youth_council`)

- Вік береться з `player_characters.age`. Це число, яке на старті обирається в межах `age_min..age_max` біології.
  Якщо його немає, вік шукається як число в назві біології будь-якою мовою. Сервер знає вік і тоді, коли біологію
  ще не відкрито.
- Кандидати — живі гравці (`active` + `disconnected`), крім тих, кого зараз виключать за вердиктом. Якщо
  наймолодших із однаковим віком кілька, бонус отримує один із них випадково. Так само працює `elder_council`
  для найстаршого.
- Бонус зберігається в `game_state.vote_mods.extra[playerId] = { value, until_round, source: 'event', event }`.
  Подія, що спрацювала між раундами, діє в голосуванні наступного раунду: `until_round = round + 1`, і бонус
  переживає `EVENT → DISCUSSION → VOTING`. Переголосування в тому ж раунді бонус не скидає, навіть якщо скидаються
  ефекти карток. Бонус прибирається після застосування вердикту (`modifiers.clearSpentVoteBonuses`).
- Сповіщення в чаті: `chat.system.extra_vote_granted { nickname, votes }` (у цьому голосуванні) або
  `extra_vote_granted_next` (у наступному).
- У `lobby:state` є `game.vote_bonuses [{ player_id, extra, weight, until_round, source, event }]`, а також
  `me.vote_weight` і `me.vote_bonus`. Клієнт показує бейдж «Голос ×2» біля гравця і рядок «Ваш голос у цьому
  голосуванні рахується як 2» у вікні голосування.

## Захист прихованих даних

- Стан будується окремо для кожного користувача (`lobby:state` у кімнату `user:<id>`). Власний персонаж і картки є лише
  в `me`; в інших гравців — тільки `revealed` (відкриті характеристики).
- `game_state.bunker_event` не передається, доки подія не спрацювала; `outcome` подій у стан не потрапляє.
- Анонімне голосування приховує, хто за кого голосував (`target_id: null` у `game:vote-cast`).
- Чат спостерігачів розсилається лише в кімнату `lobby:<id>:spectators`; HTTP-історія перевіряє права.

## HTTP API (`/api/game`, потрібен JWT)

| Метод | Шлях | Тіло | Хто |
| --- | --- | --- | --- |
| GET | `/action-cards` | — | будь-який авторизований (зокрема гість) |
| GET | `/:id/my-character` | — | учасник |
| GET | `/:id/votes` | — | учасник |
| POST | `/:id/reveal` | `{ attribute? }` | гравець |
| POST | `/:id/vote` | `{ targetId }` | гравець |
| POST | `/:id/action-card/:cardId` | `{ targetId?, secondTargetId?, attribute?, attributes? }` | гравець |
| POST | `/:id/volunteer` | `{ chosenPlayerId? }` | гравець |
| POST | `/:id/skip-discussion` | `{ vote? }` | живий гравець (голос); ведучий — миттєвий перехід |
| POST | `/:id/extra-reveal` | `{ vote? }` | живий гравець |
| POST | `/:id/pause` | `{ paused? }` | ведучий |
| POST | `/:id/pause-vote` | `{ vote?, action? }` (`pause`\|`resume`) | живий гравець (без ведучого) |
| POST | `/:id/start-voting` | — | ведучий |
| POST | `/:id/next-phase` | — | ведучий |
| POST | `/:id/timer` | `{ seconds }` (−3600…3600, ≠ 0) | ведучий |
| POST | `/:id/event` | `{ eventId? }` | ведучий |
| POST | `/:id/finish` | — | ведучий |
| GET | `/:id/chat?channel=main\|spectators` | — | учасник з правом читання |
| POST | `/:id/chat` | `{ content, channel? }` | учасник з правом запису |

Відповідь: `{ success: true, data }` або `{ success: false, error: { code: 'errors.*', message, details } }`.

`GET /api/game/action-cards` → `{ items, timings, total }`. Кожен елемент: `id`, `code`, `name { uk, en, de }`,
`description { uk, en, de }`, `rarity`, `timing`, `effect_type`, `icon`, вимоги до цілі (`target`:
`self | other_player | none | all_other_players`, `requires_second_target`, `allow_self`), до характеристик
(`attribute`: `none | choice | random | allowed`, `attribute_count`, `allowed_attributes`, `excluded_attributes`,
`revealed_only`, `hidden_only`, `blind`) і параметри дії (`multiplier`, `duration_votes`, `duration_rounds`,
`condition { uk, en, de } | null`). Ендпоінт віддає лише загальний довідник: жодних даних про те, у кого яка картка.

## Socket.IO

Клієнт → сервер (ack `{ success, data | error }`): `game:start`, `game:reveal { attribute? }`, `game:vote { targetId }`,
`game:use-action-card { cardId, targetId?, secondTargetId?, attribute?, attributes? }`, `game:volunteer { chosenPlayerId? }`,
`game:skip-discussion { vote? }`, `game:extra-reveal-vote { vote? }`, `game:pause-timer { paused? }`,
`game:pause-vote { vote?, action? }`,
`game:start-voting`, `game:next-phase`, `game:adjust-timer { seconds }`, `game:trigger-event { eventId? }`, `game:finish`,
`chat:send { content, channel? }`, `chat:history { channel? }`.

Сервер → клієнти:

| Подія | Payload |
| --- | --- |
| `game:started` | `{ lobby_id, disaster, bunker_capacity, total_rounds, … }` |
| `game:new-round` | `{ round }` |
| `game:phase-changed` | `{ phase, round, timer_ends_at }` |
| `game:timer-start` / `game:timer-end` | `{ phase, ends_at, seconds? }` / `{ phase, round }` |
| `game:attribute-revealed` | `{ player_id, attribute, value, mode }` |
| `game:discussion-votes` | `{ round, open, eligible, needed, skip: { votes, needed }, extra_reveal: { votes, needed, used } }` |
| `game:extra-reveal-activated` | `{ round, limit, added_seconds, timer_ends_at }` |
| `game:timer-paused` | `{ phase, round, remaining_ms, auto_resume_at }` |
| `game:timer-resumed` | `{ phase, round, ends_at, remaining_ms }` |
| `game:pause-votes` | `{ round, phase, open, action, votes, needed }` |
| `game:vote-cast` | `{ voter_id, target_id \| null, changed, voted, total }` |
| `game:action-card-used` | `{ player_id, player_card_id, card, target_id, result, round, phase }` |
| `game:action-card-result` | `{ player_card_id, result }` — лише власнику |
| `game:event-personal` | `{ player_id, text: { uk, en, de } }` — лише гравцю, якого зачепила подія |
| `game:event` | `{ kind, trigger, source, round, event }` |
| `game:player-eliminated` | `{ player_id, reason, round, votes, character }` |
| `game:finished` | `{ winners, reason, round }` |
| `chat:message` | `{ id, player_id, nickname, type, channel, content, metadata, created_at }` |
| `lobby:state` | персональний повний стан (`lobby`, `game`, `vote`, `players`, `me`, `chat`) |

`game:player-eliminated.reason`: `vote`, `timeout`, `left`, `voluntary_exit`. `game:finished.reason`: `completed`, `host`,
`admin`, `abandoned`, `deleted`.

`game.disaster.required_skills` у стані та в `game:started` — масив `{ code, name_uk, name_en, name_de }`.

## Чат

| Хто | Читає | Пише |
| --- | --- | --- |
| Живий гравець | main | main |
| Ведучий | main, spectators | main, spectators |
| Вибулий гравець / спостерігач | main, spectators | spectators |
| До старту та після фіналу | main, spectators | main |

Текст екранується, керівні символи прибираються, довжина — до `chat_max_length`, частота — `chat_messages_per_10s`.
Системні повідомлення: `content = ключ i18n`, `metadata = { key, params }`; параметри можуть бути рядками,
`{ key: 'attributes.x' }` або `{ uk, en, de }`.

# Розширений пакет початкових даних (extended-seeds)

Усі тексти — трьома мовами: українська (`uk`), англійська (`en`), німецька (`de`).

| Файл | Таблиця | Записів |
| --- | --- | --- |
| `professions.js` | professions | 50 |
| `biologies.js` | biologies | 50 |
| `healthConditions.js` | health_conditions | 50 |
| `hobbies.js` | hobbies | 50 |
| `skills.js` | skills | 50 |
| `traits.js` | traits | 50 |
| `phobias.js` | phobias (з тригерами) | 50 |
| `personalItems.js` | personal_items | 50 |
| `disasters.js` | disasters | 15 |
| `bunkerEvents.js` | bunker_events | 15 |
| `gameEvents.js` | game_events | 14 (дубль «Нестача кисню» прибрано у v5) |
| `actionCards.js` | action_cards | 15 |

## Як встановити

1. Скопіюйте вміст архіву в корінь проєкту поверх Stage 1 (шляхи збігаються):
   - нові файли: `database/seeds/data/extended/*`;
   - оновлені файли: `database/seeds/data/index.js` (об'єднує базовий і розширений набори),
     `database/seeds/index.js` і `database/cli.js` (додаткові перевірки), `README.md`.
2. Перевірте дані без БД: `npm run check:seeds`.
3. Заповніть БД: `npm run seed` (або `docker compose exec backend npm run seed`).
   Під час старту backend із `RUN_SEEDS_ON_START=true` пакет підхопиться автоматично.

## Гарантії

- Коди не перетинаються з базовим набором Stage 1, назви унікальні кожною мовою в межах довідника.
- Сидер ідемпотентний: вставляє лише відсутні за `code` записи, не змінює наявних (зокрема відредагованих
  або вимкнених адміністратором). Повторний запуск дає `+0`.
- Тексти всередині `extra_data` / `effect_data` (`surface_threat_*`, `condition_*`, `prompt_*`,
  `announcement_*`, `message_*`) мають усі три варіанти мови.
- `bunker_capacity` катастроф — частка гравців (0.30–0.60); `required_skills` і `skill_codes` /
  `profession_codes` подій посилаються лише на наявні коди (перевіряє `check:seeds`).
- Нові картки використовують ефекти `protect_ally`, `sabotage`, `random_event`, а також нові варіанти
  наявних ефектів (потрійний голос, умовний імунітет при нічиїй, алібі після голосування тощо).
  Нові параметри `effect_data` (`allowed_attributes`, `blind`, `scope`, `mode`, `fallback`,
  `only_if_self_eliminated`, `skill_source` тощо) враховуються обробниками на етапі 8 «Картки дій і події».

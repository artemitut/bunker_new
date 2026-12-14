'use strict';

const { L } = require('./localized');
const { CHARACTER_ATTRIBUTES, TIE_RULES } = require('../../../backend/src/utils/constants');

/**
 * Налаштування гри за замовчуванням (розділ 4.3 специфікації).
 * Адміністратор змінює value; сидер ніколи не перезаписує вже наявні значення.
 */
module.exports = [
  // ── Таймери ────────────────────────────────────────────────────
  {
    key: 'discussion_timer_seconds', category: 'timers', value_type: 'integer', value: 180,
    constraints: { min: 30, max: 1800 },
    description: L(
      'Тривалість фази обговорення (секунди).',
      'Duration of the discussion phase (seconds).',
      'Dauer der Diskussionsphase (Sekunden).'
    ),
  },
  {
    key: 'vote_timer_seconds', category: 'timers', value_type: 'integer', value: 60,
    constraints: { min: 10, max: 600 },
    description: L(
      'Тривалість голосування (секунди).',
      'Duration of the voting phase (seconds).',
      'Dauer der Abstimmungsphase (Sekunden).'
    ),
  },
  {
    key: 'reveal_timer_seconds', category: 'timers', value_type: 'integer', value: 30,
    constraints: { min: 5, max: 300 },
    description: L(
      'Час на розкриття характеристики (секунди).',
      'Time to reveal an attribute (seconds).',
      'Zeit zum Aufdecken einer Eigenschaft (Sekunden).'
    ),
  },
  {
    key: 'result_timer_seconds', category: 'timers', value_type: 'integer', value: 10,
    constraints: { min: 3, max: 120 },
    description: L(
      'Скільки секунд показується результат голосування.',
      'How many seconds the vote result is shown.',
      'Wie viele Sekunden das Abstimmungsergebnis angezeigt wird.'
    ),
  },
  {
    key: 'event_timer_seconds', category: 'timers', value_type: 'integer', value: 15,
    constraints: { min: 3, max: 120 },
    description: L(
      'Скільки секунд показується подія між раундами.',
      'How many seconds an event between rounds is shown.',
      'Wie viele Sekunden ein Ereignis zwischen den Runden angezeigt wird.'
    ),
  },

  // ── Геймплей ───────────────────────────────────────────────────
  {
    key: 'action_cards_per_player', category: 'gameplay', value_type: 'integer', value: 2,
    constraints: { min: 0, max: 5 },
    description: L(
      'Кількість карток дій, яку отримує кожен гравець на старті.',
      'Number of action cards each player receives at the start.',
      'Anzahl der Aktionskarten, die jeder Spieler zu Beginn erhält.'
    ),
  },
  {
    key: 'min_players', category: 'gameplay', value_type: 'integer', value: 4,
    constraints: { min: 4, max: 16 },
    description: L(
      'Мінімальна кількість гравців для старту гри.',
      'Minimum number of players required to start a game.',
      'Mindestanzahl an Spielern für den Spielstart.'
    ),
  },
  {
    key: 'max_players', category: 'gameplay', value_type: 'integer', value: 16,
    constraints: { min: 4, max: 16 },
    description: L(
      'Максимальна кількість гравців у лобі.',
      'Maximum number of players in a lobby.',
      'Maximale Anzahl an Spielern in einer Lobby.'
    ),
  },
  {
    key: 'attribute_reveal_order', category: 'gameplay', value_type: 'array',
    value: [...CHARACTER_ATTRIBUTES],
    constraints: { items: [...CHARACTER_ATTRIBUTES], unique: true, minItems: 1 },
    description: L(
      'Рекомендований порядок характеристик: підказка в інтерфейсі й порядок автоматичного розкриття, якщо гравець не встиг. Гравці можуть відкривати будь-яку закриту характеристику.',
      'Suggested attribute order: a hint in the interface and the order of automatic reveals when a player runs out of time. Players may reveal any hidden attribute.',
      'Empfohlene Reihenfolge der Eigenschaften: Hinweis in der Oberfläche und Reihenfolge der automatischen Aufdeckung, wenn die Zeit abläuft. Du kannst jede verdeckte Eigenschaft aufdecken.'
    ),
  },
  {
    key: 'auto_start_when_ready', category: 'gameplay', value_type: 'boolean', value: true,
    constraints: {},
    description: L(
      'У лобі без ведучого гра стартує автоматично, коли всі гравці готові.',
      'In lobbies without a host, the game starts automatically once all players are ready.',
      'In Lobbys ohne Spielleiter startet das Spiel automatisch, sobald alle bereit sind.'
    ),
  },
  {
    key: 'events_enabled', category: 'gameplay', value_type: 'boolean', value: true,
    constraints: {},
    description: L(
      'Вмикає випадкові події між раундами та події бункера.',
      'Enables random events between rounds and bunker events.',
      'Aktiviert zufällige Ereignisse zwischen den Runden und Bunkerereignisse.'
    ),
  },
  {
    key: 'event_chance_percent', category: 'gameplay', value_type: 'integer', value: 50,
    constraints: { min: 0, max: 100 },
    description: L(
      'Імовірність (у відсотках) випадкової події між раундами.',
      'Probability (percent) of a random event between rounds.',
      'Wahrscheinlichkeit (Prozent) eines zufälligen Ereignisses zwischen den Runden.'
    ),
  },

  // ── Голосування ────────────────────────────────────────────────
  {
    key: 'anonymous_voting', category: 'voting', value_type: 'boolean', value: false,
    constraints: {},
    description: L(
      'Приховувати, хто за кого голосував.',
      'Hide who voted for whom.',
      'Verbergen, wer für wen gestimmt hat.'
    ),
  },
  {
    key: 'allow_self_vote', category: 'voting', value_type: 'boolean', value: false,
    constraints: {},
    description: L(
      'Дозволити гравцю голосувати проти самого себе.',
      'Allow players to vote against themselves.',
      'Spielern erlauben, gegen sich selbst zu stimmen.'
    ),
  },
  {
    key: 'tie_rule', category: 'voting', value_type: 'enum', value: 'revote',
    constraints: { options: [...TIE_RULES] },
    description: L(
      'Що робити при нічиїй: random — випадковий вибір серед лідерів, revote — повторне голосування між ними.',
      'What happens on a tie: random — random pick among the leaders, revote — a new vote between them.',
      'Was bei Gleichstand passiert: random — Zufallsauswahl unter den Führenden, revote — erneute Abstimmung zwischen ihnen.'
    ),
  },
  {
    key: 'max_revotes', category: 'voting', value_type: 'integer', value: 1,
    constraints: { min: 0, max: 3 },
    description: L(
      'Скільки разів можна переголосовувати при нічиїй, перш ніж застосувати випадковий вибір.',
      'How many tie revotes are allowed before a random pick is applied.',
      'Wie oft bei Gleichstand neu abgestimmt werden darf, bevor zufällig entschieden wird.'
    ),
  },

  // ── Чат ────────────────────────────────────────────────────────
  {
    key: 'chat_max_length', category: 'chat', value_type: 'integer', value: 500,
    constraints: { min: 50, max: 500 },
    description: L(
      'Максимальна довжина повідомлення в чаті (символи).',
      'Maximum chat message length (characters).',
      'Maximale Länge einer Chatnachricht (Zeichen).'
    ),
  },
  {
    key: 'chat_messages_per_10s', category: 'chat', value_type: 'integer', value: 5,
    constraints: { min: 1, max: 30 },
    description: L(
      'Скільки повідомлень гравець може надіслати за 10 секунд (захист від спаму).',
      'How many messages a player may send within 10 seconds (spam protection).',
      'Wie viele Nachrichten ein Spieler innerhalb von 10 Sekunden senden darf (Spamschutz).'
    ),
  },

  // ── З'єднання ──────────────────────────────────────────────────
  {
    key: 'disconnect_timeout_seconds', category: 'connection', value_type: 'integer', value: 120,
    constraints: { min: 15, max: 900 },
    description: L(
      'Скільки секунд чекати на перепідключення гравця, перш ніж він вважатиметься таким, що вибув.',
      'How many seconds to wait for a player to reconnect before they are considered out.',
      'Wie viele Sekunden auf die Wiederverbindung eines Spielers gewartet wird, bevor er als ausgeschieden gilt.'
    ),
  },
];

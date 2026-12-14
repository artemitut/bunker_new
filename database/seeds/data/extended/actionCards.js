'use strict';

const { L } = require('../localized');

/**
 * Розширений набір карток дій (15).
 * timing: before_vote | during_vote | after_vote | anytime
 * effect_data — параметри обробника ефекту:
 *  target: 'self' | 'other_player' | 'none'; attribute_choice: true — гравець обирає характеристику;
 *  allowed_attributes — характеристики, які дозволено змінювати цією карткою;
 *  будь-який текст, який бачить гравець, має варіанти *_uk / *_en / *_de.
 */
module.exports = [
  {
    code: 'bodyguard',
    icon: '🦺',
    name: L('Охоронець', 'Bodyguard', 'Leibwache'),
    description: L(
      'Візьми іншого гравця під захист: у поточному голосуванні його не можуть виключити.',
      'Take another player under your protection: they cannot be eliminated in the current vote.',
      'Nimm einen anderen Spieler unter deinen Schutz: Er kann in der aktuellen Abstimmung nicht ausscheiden.'
    ),
    rarity: 'rare', weight: 4, effect_type: 'protect_ally', timing: 'before_vote',
    effect_data: { target: 'other_player', duration_votes: 1, allow_self: false },
  },
  {
    code: 'sabotage',
    icon: '🧨',
    name: L('Диверсія', 'Sabotage', 'Sabotage'),
    description: L(
      'Зніми з обраного гравця будь-який імунітет у поточному голосуванні — його картка чи бонус згорає даремно.',
      'Strip the chosen player of any immunity in the current vote — their card or bonus goes up in smoke.',
      'Nimm dem gewählten Spieler in der aktuellen Abstimmung jede Immunität — seine Karte oder sein Bonus verpufft.'
    ),
    rarity: 'rare', weight: 4, effect_type: 'sabotage', timing: 'during_vote',
    effect_data: { target: 'other_player', removes: ['immunity_once', 'immunity_conditional', 'protect_ally', 'event_immunity'] },
  },
  {
    code: 'chaos_theory',
    icon: '🎲',
    name: L('Теорія хаосу', 'Chaos theory', 'Chaostheorie'),
    description: L(
      'Запусти випадкову ігрову подію просто зараз. Ніхто, навіть ти, не знає, що станеться.',
      'Trigger a random game event right now. Nobody, not even you, knows what will happen.',
      'Löse sofort ein zufälliges Spielereignis aus. Niemand, nicht einmal du, weiß, was passiert.'
    ),
    rarity: 'uncommon', weight: 6, effect_type: 'random_event', timing: 'anytime',
    effect_data: { target: 'none', source: 'game_events', exclude_event_types: ['crisis'] },
  },
  {
    code: 'false_alarm',
    icon: '🚨',
    name: L('Хибна тривога', 'False alarm', 'Fehlalarm'),
    description: L(
      'Натисни тривожну кнопку: спрацьовує випадкова подія бункера, ігноруючи її звичайну ймовірність.',
      'Hit the alarm button: a random bunker event fires, ignoring its usual probability.',
      'Drück den Alarmknopf: Ein zufälliges Bunkerereignis tritt ein, unabhängig von seiner üblichen Wahrscheinlichkeit.'
    ),
    rarity: 'uncommon', weight: 5, effect_type: 'random_event', timing: 'before_vote',
    effect_data: { target: 'none', source: 'bunker_events', ignore_chance: true },
  },
  {
    code: 'tie_breaker',
    icon: '⚖️',
    name: L('Нічия на мою користь', 'Tie in my favour', 'Unentschieden für mich'),
    description: L(
      'Якщо голосування завершилося нічиєю і ти серед лідерів, тебе не виключать — правило нічиєї застосують до решти.',
      'If the vote ends in a tie and you are among the leaders, you are not eliminated — the tie rule applies to the others.',
      'Endet die Abstimmung unentschieden und du gehörst zu den Führenden, scheidest du nicht aus — die Gleichstandsregel gilt für die anderen.'
    ),
    rarity: 'common', weight: 8, effect_type: 'immunity_conditional', timing: 'during_vote',
    effect_data: {
      target: 'self',
      condition: 'tie',
      condition_uk: 'Діє лише в разі нічиєї, якщо ти серед лідерів голосування',
      condition_en: 'Only works in a tie when you are among the vote leaders',
      condition_de: 'Wirkt nur bei Gleichstand, wenn du zu den Führenden gehörst',
    },
  },
  {
    code: 'therapy_session',
    icon: '🛋️',
    name: L('Сеанс терапії', 'Therapy session', 'Therapiesitzung'),
    description: L(
      'Психотерапевт творить дива: заміни свою фобію на нову випадкову.',
      'The therapist works wonders: replace your phobia with a new random one.',
      'Der Therapeut wirkt Wunder: Ersetze deine Phobie durch eine neue zufällige.'
    ),
    rarity: 'common', weight: 9, effect_type: 'swap_one', timing: 'anytime',
    effect_data: { target: 'self', count: 1, attribute_choice: false, allowed_attributes: ['phobia'] },
  },
  {
    code: 'miracle_healing',
    icon: '💉',
    name: L('Чудесне зцілення', 'Miracle healing', 'Wunderheilung'),
    description: L(
      'Заміни свій стан здоров’я на новий випадковий. Може стати краще… а може й гірше.',
      'Replace your health condition with a new random one. It could get better… or worse.',
      'Ersetze deinen Gesundheitszustand durch einen neuen zufälligen. Es kann besser werden … oder schlimmer.'
    ),
    rarity: 'common', weight: 8, effect_type: 'swap_one', timing: 'before_vote',
    effect_data: { target: 'self', count: 1, attribute_choice: false, allowed_attributes: ['health'] },
  },
  {
    code: 'dossier',
    icon: '📁',
    name: L('Досьє', 'Dossier', 'Dossier'),
    description: L(
      'Отримай таємне досьє: подивись дві приховані характеристики обраного гравця.',
      'Get a secret dossier: look at two hidden attributes of the chosen player.',
      'Hol dir ein geheimes Dossier: Sieh dir zwei verborgene Eigenschaften des gewählten Spielers an.'
    ),
    rarity: 'rare', weight: 4, effect_type: 'peek_attribute', timing: 'anytime',
    effect_data: { target: 'other_player', attribute_choice: true, count: 2, visible_to: 'self' },
  },
  {
    code: 'interrogation',
    icon: '💡',
    name: L('Допит', 'Interrogation', 'Verhör'),
    description: L(
      'Посвіти лампою в обличчя: обраний гравець відкриває всім випадкову приховану характеристику.',
      'Shine a lamp in their face: the chosen player reveals a random hidden attribute to everyone.',
      'Leuchte ihm mit der Lampe ins Gesicht: Der gewählte Spieler deckt für alle eine zufällige verborgene Eigenschaft auf.'
    ),
    rarity: 'common', weight: 8, effect_type: 'extra_reveal', timing: 'anytime',
    effect_data: { target: 'other_player', attribute_choice: false, random_attribute: true, visible_to: 'all' },
  },
  {
    code: 'majority_voice',
    icon: '📣',
    name: L('Голос більшості', 'Voice of the majority', 'Stimme der Mehrheit'),
    description: L(
      'Твій голос у поточному голосуванні рахується тричі.',
      'Your vote counts three times in the current vote.',
      'Deine Stimme zählt in der aktuellen Abstimmung dreifach.'
    ),
    rarity: 'legendary', weight: 1, effect_type: 'double_vote', timing: 'during_vote',
    effect_data: { target: 'self', multiplier: 3 },
  },
  {
    code: 'forged_papers',
    icon: '🪪',
    name: L('Підроблені документи', 'Forged papers', 'Gefälschte Papiere'),
    description: L(
      'Наосліп обміняйся прихованою характеристикою з іншим гравцем. Що саме ти отримав — дізнаєшся лише ти.',
      'Blindly swap a hidden attribute with another player. Only you will find out what you got.',
      'Tausche blind eine verborgene Eigenschaft mit einem anderen Spieler. Was du bekommen hast, erfährst nur du.'
    ),
    rarity: 'rare', weight: 4, effect_type: 'exchange_attributes', timing: 'before_vote',
    effect_data: { target: 'other_player', attribute_choice: true, revealed_only: false, hidden_only: true, blind: true, excluded_attributes: ['biology', 'profession'] },
  },
  {
    code: 'moratorium',
    icon: '🔒',
    name: L('Мораторій', 'Moratorium', 'Moratorium'),
    description: L(
      'Оголоси мораторій: до кінця поточного голосування ніхто, крім тебе, не може використовувати картки дій.',
      'Declare a moratorium: until the end of the current vote nobody but you can use action cards.',
      'Verhänge ein Moratorium: Bis zum Ende der aktuellen Abstimmung darf außer dir niemand Aktionskarten nutzen.'
    ),
    rarity: 'epic', weight: 2, effect_type: 'block_action_card', timing: 'before_vote',
    effect_data: { target: 'none', scope: 'all_other_players', duration_votes: 1 },
  },
  {
    code: 'second_chance',
    icon: '🔁',
    name: L('Другий шанс', 'Second chance', 'Zweite Chance'),
    description: L(
      'Якщо за результатами голосування виключають саме тебе — вимагай переголосування. Після нього — жодних апеляцій.',
      'If the vote result eliminates you — demand a revote. After that, no more appeals.',
      'Wenn das Ergebnis dich hinauswirft — fordere eine neue Abstimmung. Danach gibt es keinen Einspruch mehr.'
    ),
    rarity: 'rare', weight: 3, effect_type: 'revote', timing: 'after_vote',
    effect_data: {
      target: 'none',
      only_if_self_eliminated: true,
      keep_action_effects: true,
      condition_uk: 'Можна зіграти, лише якщо виключають тебе',
      condition_en: 'Can only be played if you are the one being eliminated',
      condition_de: 'Nur spielbar, wenn du selbst ausscheiden würdest',
    },
  },
  {
    code: 'mirror',
    icon: '🪞',
    name: L('Дзеркало', 'Mirror', 'Spiegel'),
    description: L(
      'Перший голос, відданий проти тебе в поточному голосуванні, повертається до того, хто його віддав.',
      'The first vote cast against you in the current vote is turned back on the player who cast it.',
      'Die erste Stimme gegen dich in der aktuellen Abstimmung fällt auf den Spieler zurück, der sie abgegeben hat.'
    ),
    rarity: 'uncommon', weight: 5, effect_type: 'steal_vote', timing: 'during_vote',
    effect_data: { target: 'none', mode: 'reflect_first_against_self', count: 1 },
  },
  {
    code: 'alibi',
    icon: '📜',
    name: L('Алібі', 'Alibi', 'Alibi'),
    description: L(
      'Підтверджене алібі: скасуй своє виключення після підрахунку голосів. Наступним за кількістю голосів вибуває інший гравець.',
      'A confirmed alibi: cancel your elimination after the votes are counted. The player with the next-highest votes leaves instead.',
      'Ein bestätigtes Alibi: Hebe dein Ausscheiden nach der Auszählung auf. Stattdessen scheidet der Spieler mit den nächstmeisten Stimmen aus.'
    ),
    rarity: 'epic', weight: 2, effect_type: 'immunity_once', timing: 'after_vote',
    effect_data: { target: 'self', duration_votes: 1, fallback: 'next_most_votes' },
  },
];

'use strict';

const { L } = require('./localized');

/**
 * effect_data — параметри обробника ефекту:
 *  target: 'self' | 'other_player' | 'none'  — кого обирає гравець під час застосування;
 *  attribute_choice: true — гравець обирає характеристику;
 *  будь-який текст, який бачить гравець, має варіанти *_uk / *_en / *_de.
 */
module.exports = [
  {
    code: 'immunity',
    icon: '🛡️',
    name: L('Імунітет', 'Immunity', 'Immunität'),
    description: L(
      'Проти тебе не можна голосувати в поточному голосуванні.',
      'Nobody can vote against you in the current vote.',
      'In der aktuellen Abstimmung kann niemand gegen dich stimmen.'
    ),
    rarity: 'rare', weight: 4, effect_type: 'immunity_once', timing: 'before_vote',
    effect_data: { target: 'self', duration_votes: 1 },
  },
  {
    code: 'conditional_immunity',
    icon: '🔰',
    name: L('Умовний імунітет', 'Conditional immunity', 'Bedingte Immunität'),
    description: L(
      'Рятує від виключення, якщо проти тебе проголосувало менше трьох гравців.',
      'Saves you from elimination if fewer than three players voted against you.',
      'Rettet dich vor dem Ausscheiden, wenn weniger als drei Spieler gegen dich gestimmt haben.'
    ),
    rarity: 'uncommon', weight: 7, effect_type: 'immunity_conditional', timing: 'during_vote',
    effect_data: {
      target: 'self',
      max_votes_against: 2,
      condition_uk: 'Діє, якщо голосів проти тебе не більше двох',
      condition_en: 'Works if there are no more than two votes against you',
      condition_de: 'Wirkt, wenn höchstens zwei Stimmen gegen dich abgegeben wurden',
    },
  },
  {
    code: 'new_life',
    icon: '🔄',
    name: L('Нове життя', 'New life', 'Neues Leben'),
    description: L(
      'Заміни одну свою характеристику на нову випадкову.',
      'Replace one of your attributes with a new random one.',
      'Ersetze eine deiner Eigenschaften durch eine neue zufällige.'
    ),
    rarity: 'common', weight: 9, effect_type: 'swap_one', timing: 'before_vote',
    effect_data: { target: 'self', count: 1, attribute_choice: true, excluded_attributes: ['biology'] },
  },
  {
    code: 'total_reboot',
    icon: '♻️',
    name: L('Перезавантаження', 'Total reboot', 'Kompletter Neustart'),
    description: L(
      'Заміни дві свої характеристики на нові випадкові.',
      'Replace two of your attributes with new random ones.',
      'Ersetze zwei deiner Eigenschaften durch neue zufällige.'
    ),
    rarity: 'rare', weight: 4, effect_type: 'swap_two', timing: 'before_vote',
    effect_data: { target: 'self', count: 2, attribute_choice: true, excluded_attributes: ['biology'] },
  },
  {
    code: 'spy',
    icon: '🕵️',
    name: L('Шпигун', 'Spy', 'Spion'),
    description: L(
      'Таємно подивись одну приховану характеристику іншого гравця.',
      'Secretly look at one hidden attribute of another player.',
      'Sieh dir heimlich eine verborgene Eigenschaft eines anderen Spielers an.'
    ),
    rarity: 'common', weight: 9, effect_type: 'peek_attribute', timing: 'anytime',
    effect_data: { target: 'other_player', attribute_choice: true, count: 1, visible_to: 'self' },
  },
  {
    code: 'swap_deal',
    icon: '🤝',
    name: L('Обмін', 'Swap deal', 'Tauschgeschäft'),
    description: L(
      'Обміняйся однією відкритою характеристикою з іншим гравцем.',
      'Exchange one revealed attribute with another player.',
      'Tausche eine aufgedeckte Eigenschaft mit einem anderen Spieler.'
    ),
    rarity: 'uncommon', weight: 6, effect_type: 'exchange_attributes', timing: 'before_vote',
    effect_data: { target: 'other_player', attribute_choice: true, revealed_only: true, excluded_attributes: ['biology'] },
  },
  {
    code: 'veto',
    icon: '✋',
    name: L('Вето', 'Veto', 'Veto'),
    description: L(
      'Скасуй голос обраного гравця в поточному голосуванні.',
      'Cancel the chosen player\'s vote in the current vote.',
      'Annulliere die Stimme des gewählten Spielers in der aktuellen Abstimmung.'
    ),
    rarity: 'uncommon', weight: 7, effect_type: 'cancel_vote', timing: 'during_vote',
    effect_data: { target: 'other_player' },
  },
  {
    code: 'double_vote',
    icon: '✌️',
    name: L('Подвійний голос', 'Double vote', 'Doppelte Stimme'),
    description: L(
      'Твій голос у поточному голосуванні рахується двічі.',
      'Your vote counts twice in the current vote.',
      'Deine Stimme zählt in der aktuellen Abstimmung doppelt.'
    ),
    rarity: 'uncommon', weight: 7, effect_type: 'double_vote', timing: 'during_vote',
    effect_data: { target: 'self', multiplier: 2 },
  },
  {
    code: 'blockade',
    icon: '⛔',
    name: L('Блокада', 'Blockade', 'Blockade'),
    description: L(
      'Обраний гравець не може використовувати картки дій до кінця раунду.',
      'The chosen player cannot use action cards until the end of the round.',
      'Der gewählte Spieler kann bis zum Rundenende keine Aktionskarten nutzen.'
    ),
    rarity: 'uncommon', weight: 6, effect_type: 'block_action_card', timing: 'anytime',
    effect_data: { target: 'other_player', duration_rounds: 1 },
  },
  {
    code: 'recount',
    icon: '🗳️',
    name: L('Переголосування', 'Recount', 'Neuauszählung'),
    description: L(
      'Скасуй результат голосування — гравці голосують ще раз.',
      'Cancel the vote result — players vote again.',
      'Annulliere das Abstimmungsergebnis — es wird erneut abgestimmt.'
    ),
    rarity: 'rare', weight: 4, effect_type: 'revote', timing: 'after_vote',
    effect_data: { target: 'none', keep_action_effects: false },
  },
  {
    code: 'exposure',
    icon: '🔦',
    name: L('Викриття', 'Exposure', 'Enthüllung'),
    description: L(
      'Змусь іншого гравця відкрити одну характеристику поза чергою — її побачать усі.',
      'Force another player to reveal one attribute out of turn — everyone sees it.',
      'Zwinge einen anderen Spieler, außer der Reihe eine Eigenschaft aufzudecken — alle sehen sie.'
    ),
    rarity: 'common', weight: 8, effect_type: 'extra_reveal', timing: 'before_vote',
    effect_data: { target: 'other_player', attribute_choice: true, visible_to: 'all' },
  },
  {
    code: 'interception',
    icon: '🎯',
    name: L('Перехоплення', 'Interception', 'Abfangen'),
    description: L(
      'Перенаправ голос обраного гравця на іншу ціль.',
      'Redirect the chosen player\'s vote to another target.',
      'Lenke die Stimme des gewählten Spielers auf ein anderes Ziel um.'
    ),
    rarity: 'rare', weight: 4, effect_type: 'steal_vote', timing: 'during_vote',
    effect_data: { target: 'other_player', requires_second_target: true },
  },
];

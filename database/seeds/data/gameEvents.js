'use strict';

const { L } = require('./localized');

/**
 * Випадкові події між раундами та особливі сценарії виживання.
 */
module.exports = [
  {
    code: 'medical_checkup',
    name: L('Медогляд', 'Medical check-up', 'Ärztliche Untersuchung'),
    description: L(
      'Через підозру на інфекцію всі гравці мусять відкрити свій стан здоров\'я.',
      'Due to a suspected infection, all players must reveal their health.',
      'Wegen Verdachts auf eine Infektion müssen alle Spieler ihren Gesundheitszustand aufdecken.'
    ),
    rarity: 'common', weight: 10, event_type: 'between_rounds', effect_type: 'reveal_attribute_all',
    effect_data: { attribute: 'health' },
  },
  {
    code: 'supply_drop',
    name: L('Скидання припасів', 'Supply drop', 'Versorgungsabwurf'),
    description: L(
      'Біля входу знайшли контейнер. Випадковий гравець отримує нову картку дій.',
      'A container was found near the entrance. A random player receives a new action card.',
      'Am Eingang wurde ein Container gefunden. Ein zufälliger Spieler erhält eine neue Aktionskarte.'
    ),
    rarity: 'uncommon', weight: 7, event_type: 'opportunity', effect_type: 'grant_action_card',
    effect_data: { count: 1, recipient: 'random_active_player' },
  },
  {
    code: 'resource_crisis',
    name: L('Ресурсна криза', 'Resource crisis', 'Ressourcenkrise'),
    description: L(
      'Запасів катастрофічно не вистачає. У наступному голосуванні бункер покинуть двоє.',
      'Supplies are catastrophically short. Two people will leave the bunker after the next vote.',
      'Die Vorräte reichen bei Weitem nicht. Nach der nächsten Abstimmung müssen zwei den Bunker verlassen.'
    ),
    rarity: 'rare', weight: 4, event_type: 'crisis', effect_type: 'double_elimination',
    effect_data: { eliminations: 2, applies_to: 'next_vote', min_remaining_rounds: 2 },
  },
  {
    code: 'volunteer',
    name: L('Доброволець', 'Volunteer', 'Freiwilliger'),
    description: L(
      'Будь-хто може добровільно покинути бункер, щоб врятувати інших. Якщо доброволець знайдеться, голосування цього раунду не буде.',
      'Anyone may voluntarily leave the bunker to save the others. If someone volunteers, there will be no vote this round.',
      'Jeder darf den Bunker freiwillig verlassen, um die anderen zu retten. Meldet sich jemand, entfällt die Abstimmung dieser Runde.'
    ),
    rarity: 'rare', weight: 4, event_type: 'special_scenario', effect_type: 'voluntary_exit',
    effect_data: {
      decision_seconds: 30,
      prompt_uk: 'Покинути бункер добровільно?',
      prompt_en: 'Leave the bunker voluntarily?',
      prompt_de: 'Den Bunker freiwillig verlassen?',
    },
  },
  {
    code: 'document_mixup',
    name: L('Плутанина в документах', 'Document mix-up', 'Verwechselte Unterlagen'),
    description: L(
      'Особові справи переплутали: двоє випадкових гравців обмінюються професіями.',
      'Personal files got mixed up: two random players swap professions.',
      'Die Personalakten wurden vertauscht: zwei zufällige Spieler tauschen ihre Berufe.'
    ),
    rarity: 'uncommon', weight: 7, event_type: 'between_rounds', effect_type: 'shuffle_attribute',
    effect_data: { attribute: 'profession', players: 2, mode: 'swap' },
  },
];

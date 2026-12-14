'use strict';

const { L } = require('./localized');

/**
 * Події бункера: тригер (коли перевіряється) + тип ефекту + параметри.
 * chance — імовірність спрацювання при тригері (0..1).
 */
module.exports = [
  {
    code: 'generator_failure',
    name: L('Аварія генератора', 'Generator failure', 'Generatorausfall'),
    description: L(
      'Генератор зупинився. Інженери, електрики й сантехніки отримують імунітет у цьому раунді — без них бункер загине.',
      'The generator has stopped. Engineers, electricians and plumbers get immunity this round — the bunker will die without them.',
      'Der Generator ist ausgefallen. Ingenieure, Elektriker und Klempner sind in dieser Runde immun — ohne sie stirbt der Bunker.'
    ),
    rarity: 'uncommon', weight: 8, trigger: 'round_start', effect_type: 'profession_bonus',
    effect_data: {
      chance: 0.35,
      profession_codes: ['mechanical_engineer', 'electrician', 'plumber'],
      bonus: 'immunity',
      duration_rounds: 1,
    },
  },
  {
    code: 'spoiled_supplies',
    name: L('Зіпсовані запаси', 'Spoiled supplies', 'Verdorbene Vorräte'),
    description: L(
      'Частина консервів виявилася зіпсованою. У бункері стало на одне місце менше.',
      'Some of the canned food turned out to be spoiled. The bunker now has one place fewer.',
      'Ein Teil der Konserven ist verdorben. Der Bunker hat nun einen Platz weniger.'
    ),
    rarity: 'rare', weight: 5, trigger: 'round_end', effect_type: 'capacity_change',
    effect_data: { chance: 0.2, delta: -1, min_capacity: 2, max_times_per_game: 1 },
  },
  {
    code: 'hidden_storage',
    name: L('Прихований склад', 'Hidden storage', 'Verstecktes Lager'),
    description: L(
      'За фальшстіною знайшли склад із провізією. У бункері з\'явилося ще одне місце.',
      'A storeroom full of provisions was found behind a false wall. The bunker gains one more place.',
      'Hinter einer Scheinwand wurde ein Lager voller Vorräte entdeckt. Der Bunker bekommt einen weiteren Platz.'
    ),
    rarity: 'rare', weight: 5, trigger: 'random', effect_type: 'capacity_change',
    effect_data: { chance: 0.15, delta: 1, max_times_per_game: 1 },
  },
  {
    code: 'radio_signal',
    name: L('Сигнал по радіо', 'Radio signal', 'Funksignal'),
    description: L(
      'Інший бункер повідомив, що прийме одного вигнанця. Виключення в цьому раунді скасовується.',
      'Another bunker reports that it will take in one exile. This round\'s elimination is cancelled.',
      'Ein anderer Bunker meldet, dass er einen Verbannten aufnimmt. Das Ausscheiden in dieser Runde entfällt.'
    ),
    rarity: 'epic', weight: 2, trigger: 'vote_end', effect_type: 'cancel_elimination',
    effect_data: { chance: 0.1, max_times_per_game: 1 },
  },
  {
    code: 'elder_council',
    name: L('Рада старійшин', 'Elder council', 'Ältestenrat'),
    description: L(
      'Найстарший активний гравець отримує додатковий голос у цьому голосуванні.',
      'The oldest active player gets an extra vote in this vote.',
      'Der älteste aktive Spieler erhält in dieser Abstimmung eine zusätzliche Stimme.'
    ),
    rarity: 'uncommon', weight: 7, trigger: 'vote_start', effect_type: 'extra_vote',
    effect_data: { chance: 0.3, selection: 'oldest_active', extra_weight: 1, duration_votes: 1 },
  },
];

'use strict';

const { L } = require('./localized');

/**
 * Біологія: стать, вікова група (конкретний вік випадково обирається в межах age_min..age_max
 * під час генерації персонажа) та орієнтація.
 */
module.exports = [
  {
    code: 'male_hetero_young',
    name: L('Чоловік, гетеросексуальний, молодий', 'Man, heterosexual, young', 'Mann, heterosexuell, jung'),
    description: L(
      'Молодий і витривалий, здатний продовжити рід.',
      'Young and resilient, able to have children.',
      'Jung und belastbar, kann Kinder zeugen.'
    ),
    rarity: 'common', weight: 10, gender: 'male', age_min: 18, age_max: 29, orientation: 'heterosexual',
  },
  {
    code: 'male_hetero_adult',
    name: L('Чоловік, гетеросексуальний, зрілий', 'Man, heterosexual, adult', 'Mann, heterosexuell, erwachsen'),
    description: L(
      'У розквіті сил: досвід поєднується з хорошою фізичною формою.',
      'In his prime: experience combined with good physical shape.',
      'In den besten Jahren: Erfahrung und gute körperliche Verfassung.'
    ),
    rarity: 'common', weight: 10, gender: 'male', age_min: 30, age_max: 45, orientation: 'heterosexual',
  },
  {
    code: 'male_hetero_middle',
    name: L('Чоловік, гетеросексуальний, середнього віку', 'Man, heterosexual, middle-aged', 'Mann, heterosexuell, mittleren Alters'),
    description: L(
      'Багато життєвого досвіду, але сили вже не ті.',
      'Plenty of life experience, though strength is fading.',
      'Viel Lebenserfahrung, aber die Kräfte lassen nach.'
    ),
    rarity: 'common', weight: 8, gender: 'male', age_min: 46, age_max: 60, orientation: 'heterosexual',
  },
  {
    code: 'male_hetero_senior',
    name: L('Чоловік, гетеросексуальний, літній', 'Man, heterosexual, elderly', 'Mann, heterosexuell, älter'),
    description: L(
      'Мудрий, але потребує догляду і швидше втомлюється.',
      'Wise, but needs care and tires quickly.',
      'Weise, braucht aber Pflege und ermüdet schnell.'
    ),
    rarity: 'uncommon', weight: 5, gender: 'male', age_min: 61, age_max: 80, orientation: 'heterosexual',
  },
  {
    code: 'female_hetero_young',
    name: L('Жінка, гетеросексуальна, молода', 'Woman, heterosexual, young', 'Frau, heterosexuell, jung'),
    description: L(
      'Молода й здорова, здатна народити дітей.',
      'Young and healthy, able to bear children.',
      'Jung und gesund, kann Kinder bekommen.'
    ),
    rarity: 'common', weight: 10, gender: 'female', age_min: 18, age_max: 29, orientation: 'heterosexual',
  },
  {
    code: 'female_hetero_adult',
    name: L('Жінка, гетеросексуальна, зріла', 'Woman, heterosexual, adult', 'Frau, heterosexuell, erwachsen'),
    description: L(
      'Досвідчена й енергійна, ще може мати дітей.',
      'Experienced and energetic, can still have children.',
      'Erfahren und energisch, kann noch Kinder bekommen.'
    ),
    rarity: 'common', weight: 10, gender: 'female', age_min: 30, age_max: 45, orientation: 'heterosexual',
  },
  {
    code: 'female_hetero_middle',
    name: L('Жінка, гетеросексуальна, середнього віку', 'Woman, heterosexual, middle-aged', 'Frau, heterosexuell, mittleren Alters'),
    description: L(
      'Розважлива й стресостійка, але дітей вже не матиме.',
      'Level-headed and stress-resistant, but will no longer have children.',
      'Besonnen und stressresistent, bekommt aber keine Kinder mehr.'
    ),
    rarity: 'common', weight: 8, gender: 'female', age_min: 46, age_max: 60, orientation: 'heterosexual',
  },
  {
    code: 'female_hetero_senior',
    name: L('Жінка, гетеросексуальна, літня', 'Woman, heterosexual, elderly', 'Frau, heterosexuell, älter'),
    description: L(
      'Пам\'ятає старі рецепти й способи виживання, але слабка здоров\'ям.',
      'Remembers old recipes and survival tricks but has frail health.',
      'Kennt alte Rezepte und Überlebenstricks, ist aber gesundheitlich schwach.'
    ),
    rarity: 'uncommon', weight: 5, gender: 'female', age_min: 61, age_max: 80, orientation: 'heterosexual',
  },
  {
    code: 'male_teen',
    name: L('Хлопець-підліток, гетеросексуальний', 'Teenage boy, heterosexual', 'Jugendlicher, heterosexuell'),
    description: L(
      'Неповнолітній: багато енергії, мало досвіду, потребує опіки.',
      'A minor: lots of energy, little experience, needs supervision.',
      'Minderjährig: viel Energie, wenig Erfahrung, braucht Aufsicht.'
    ),
    rarity: 'rare', weight: 3, gender: 'male', age_min: 16, age_max: 17, orientation: 'heterosexual',
  },
  {
    code: 'female_teen',
    name: L('Дівчина-підліток, гетеросексуальна', 'Teenage girl, heterosexual', 'Jugendliche, heterosexuell'),
    description: L(
      'Неповнолітня: швидко вчиться, але потребує опіки.',
      'A minor: learns fast but needs supervision.',
      'Minderjährig: lernt schnell, braucht aber Aufsicht.'
    ),
    rarity: 'rare', weight: 3, gender: 'female', age_min: 16, age_max: 17, orientation: 'heterosexual',
  },
  {
    code: 'male_homo_young',
    name: L('Чоловік, гомосексуальний, молодий', 'Man, homosexual, young', 'Mann, homosexuell, jung'),
    description: L(
      'Молодий і активний; природним шляхом дітей у парі не буде.',
      'Young and active; no natural children within a couple.',
      'Jung und aktiv; in der Partnerschaft keine natürlichen Kinder.'
    ),
    rarity: 'common', weight: 6, gender: 'male', age_min: 18, age_max: 35, orientation: 'homosexual',
  },
  {
    code: 'male_homo_adult',
    name: L('Чоловік, гомосексуальний, зрілий', 'Man, homosexual, adult', 'Mann, homosexuell, erwachsen'),
    description: L(
      'Зрілий і врівноважений, вміє підтримати інших.',
      'Mature and balanced, good at supporting others.',
      'Reif und ausgeglichen, kann andere gut unterstützen.'
    ),
    rarity: 'common', weight: 6, gender: 'male', age_min: 36, age_max: 55, orientation: 'homosexual',
  },
  {
    code: 'female_homo_young',
    name: L('Жінка, гомосексуальна, молода', 'Woman, homosexual, young', 'Frau, homosexuell, jung'),
    description: L(
      'Молода й сильна; фізично може мати дітей.',
      'Young and strong; physically able to have children.',
      'Jung und stark; körperlich in der Lage, Kinder zu bekommen.'
    ),
    rarity: 'common', weight: 6, gender: 'female', age_min: 18, age_max: 35, orientation: 'homosexual',
  },
  {
    code: 'female_homo_adult',
    name: L('Жінка, гомосексуальна, зріла', 'Woman, homosexual, adult', 'Frau, homosexuell, erwachsen'),
    description: L(
      'Зріла й самостійна, звикла покладатися на себе.',
      'Mature and independent, used to relying on herself.',
      'Reif und selbstständig, gewohnt, sich auf sich selbst zu verlassen.'
    ),
    rarity: 'common', weight: 6, gender: 'female', age_min: 36, age_max: 55, orientation: 'homosexual',
  },
  {
    code: 'male_bi_adult',
    name: L('Чоловік, бісексуальний', 'Man, bisexual', 'Mann, bisexuell'),
    description: L(
      'Відкритий до людей, легко знаходить спільну мову.',
      'Open to people and easily finds common ground.',
      'Offen gegenüber Menschen und findet leicht eine gemeinsame Sprache.'
    ),
    rarity: 'common', weight: 6, gender: 'male', age_min: 20, age_max: 45, orientation: 'bisexual',
  },
  {
    code: 'female_bi_young',
    name: L('Жінка, бісексуальна', 'Woman, bisexual', 'Frau, bisexuell'),
    description: L(
      'Товариська й гнучка, здатна народити дітей.',
      'Sociable and flexible, able to bear children.',
      'Gesellig und flexibel, kann Kinder bekommen.'
    ),
    rarity: 'common', weight: 6, gender: 'female', age_min: 18, age_max: 40, orientation: 'bisexual',
  },
  {
    code: 'male_asexual',
    name: L('Чоловік, асексуальний', 'Man, asexual', 'Mann, asexuell'),
    description: L(
      'Не зацікавлений у стосунках — менше конфліктів, але й нащадків не буде.',
      'Not interested in relationships — fewer conflicts, but no offspring either.',
      'Kein Interesse an Beziehungen — weniger Konflikte, aber auch keine Nachkommen.'
    ),
    rarity: 'uncommon', weight: 4, gender: 'male', age_min: 25, age_max: 60, orientation: 'asexual',
  },
  {
    code: 'female_asexual',
    name: L('Жінка, асексуальна', 'Woman, asexual', 'Frau, asexuell'),
    description: L(
      'Зосереджена на справах, а не на стосунках.',
      'Focused on work rather than relationships.',
      'Konzentriert sich auf Aufgaben statt auf Beziehungen.'
    ),
    rarity: 'uncommon', weight: 4, gender: 'female', age_min: 25, age_max: 60, orientation: 'asexual',
  },
  {
    code: 'nonbinary_pan',
    name: L('Небінарна особа, пансексуальна', 'Non-binary person, pansexual', 'Nichtbinäre Person, pansexuell'),
    description: L(
      'Не відносить себе до жодної статі; цінує людей незалежно від статі.',
      'Identifies with neither gender; values people regardless of gender.',
      'Ordnet sich keinem Geschlecht zu; schätzt Menschen unabhängig vom Geschlecht.'
    ),
    rarity: 'uncommon', weight: 4, gender: 'nonbinary', age_min: 18, age_max: 40, orientation: 'pansexual',
  },
  {
    code: 'nonbinary_bi',
    name: L('Небінарна особа, бісексуальна', 'Non-binary person, bisexual', 'Nichtbinäre Person, bisexuell'),
    description: L(
      'Нестандартний погляд на речі часто допомагає знайти вихід.',
      'An unconventional outlook often helps find a way out.',
      'Ein unkonventioneller Blick hilft oft, einen Ausweg zu finden.'
    ),
    rarity: 'uncommon', weight: 4, gender: 'nonbinary', age_min: 20, age_max: 45, orientation: 'bisexual',
  },
];

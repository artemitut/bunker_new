'use strict';

const { L } = require('./localized');

module.exports = [
  {
    code: 'perfect_health',
    name: L('Ідеальне здоров\'я', 'Perfect health', 'Kerngesund'),
    description: L('Жодних хвороб, імунітет як у космонавта.', 'No illnesses at all, an astronaut\'s immune system.', 'Keinerlei Krankheiten, ein Immunsystem wie ein Astronaut.'),
    rarity: 'uncommon', weight: 6, severity: 'healthy', is_contagious: false,
  },
  {
    code: 'athletic',
    name: L('Спортивна форма', 'Athletic build', 'Sportlich fit'),
    description: L('Витривалий і сильний, швидко відновлюється.', 'Strong and resilient, recovers quickly.', 'Kräftig und ausdauernd, erholt sich schnell.'),
    rarity: 'uncommon', weight: 6, severity: 'healthy', is_contagious: false,
  },
  {
    code: 'asthma',
    name: L('Астма', 'Asthma', 'Asthma'),
    description: L('Напади задухи в пилу й стресі; потрібен інгалятор.', 'Breathing attacks in dust or stress; needs an inhaler.', 'Atemnotanfälle bei Staub oder Stress; braucht ein Inhalationsgerät.'),
    rarity: 'common', weight: 9, severity: 'moderate', is_contagious: false,
  },
  {
    code: 'type1_diabetes',
    name: L('Цукровий діабет 1 типу', 'Type 1 diabetes', 'Diabetes Typ 1'),
    description: L('Без інсуліну протягне лише кілька тижнів.', 'Will only last a few weeks without insulin.', 'Überlebt ohne Insulin nur wenige Wochen.'),
    rarity: 'common', weight: 7, severity: 'severe', is_contagious: false,
  },
  {
    code: 'hypertension',
    name: L('Гіпертонія', 'Hypertension', 'Bluthochdruck'),
    description: L('Підвищений тиск, головні болі при навантаженні.', 'High blood pressure, headaches under strain.', 'Erhöhter Blutdruck, Kopfschmerzen bei Belastung.'),
    rarity: 'common', weight: 9, severity: 'mild', is_contagious: false,
  },
  {
    code: 'severe_myopia',
    name: L('Сильна короткозорість', 'Severe short-sightedness', 'Starke Kurzsichtigkeit'),
    description: L('Без окулярів майже нічого не бачить.', 'Can barely see anything without glasses.', 'Sieht ohne Brille fast nichts.'),
    rarity: 'common', weight: 9, severity: 'mild', is_contagious: false,
  },
  {
    code: 'dust_allergy',
    name: L('Алергія на пил', 'Dust allergy', 'Hausstauballergie'),
    description: L('Постійний нежить і чхання в закритому приміщенні.', 'Constant runny nose and sneezing indoors.', 'Ständiger Schnupfen und Niesen in geschlossenen Räumen.'),
    rarity: 'common', weight: 9, severity: 'mild', is_contagious: false,
  },
  {
    code: 'tuberculosis',
    name: L('Туберкульоз (відкрита форма)', 'Tuberculosis (active)', 'Tuberkulose (offen)'),
    description: L('Небезпечно заразний для всіх у замкненому просторі.', 'Dangerously contagious for everyone in an enclosed space.', 'Gefährlich ansteckend für alle in einem geschlossenen Raum.'),
    rarity: 'rare', weight: 3, severity: 'severe', is_contagious: true,
  },
  {
    code: 'influenza',
    name: L('Грип', 'Influenza', 'Grippe'),
    description: L('Мине за тиждень, але може заразити інших.', 'Will pass in a week but may infect others.', 'Vergeht in einer Woche, kann aber andere anstecken.'),
    rarity: 'common', weight: 8, severity: 'mild', is_contagious: true,
  },
  {
    code: 'hiv',
    name: L('ВІЛ', 'HIV', 'HIV'),
    description: L('Під контролем, поки є терапія; передається через кров.', 'Under control while therapy lasts; transmitted through blood.', 'Unter Kontrolle, solange die Therapie reicht; über Blut übertragbar.'),
    rarity: 'uncommon', weight: 4, severity: 'moderate', is_contagious: true,
  },
  {
    code: 'early_cancer',
    name: L('Онкологія на ранній стадії', 'Early-stage cancer', 'Krebs im Frühstadium'),
    description: L('Без лікування стан поступово погіршуватиметься.', 'Without treatment the condition will gradually worsen.', 'Ohne Behandlung verschlechtert sich der Zustand allmählich.'),
    rarity: 'uncommon', weight: 4, severity: 'severe', is_contagious: false,
  },
  {
    code: 'heart_disease',
    name: L('Хвороба серця', 'Heart disease', 'Herzkrankheit'),
    description: L('Важке фізичне навантаження протипоказане.', 'Heavy physical work is not allowed.', 'Schwere körperliche Arbeit ist tabu.'),
    rarity: 'uncommon', weight: 5, severity: 'severe', is_contagious: false,
  },
  {
    code: 'epilepsy',
    name: L('Епілепсія', 'Epilepsy', 'Epilepsie'),
    description: L('Рідкісні напади, частішають через стрес і недосип.', 'Rare seizures that become more frequent with stress and lack of sleep.', 'Seltene Anfälle, die bei Stress und Schlafmangel häufiger werden.'),
    rarity: 'uncommon', weight: 5, severity: 'moderate', is_contagious: false,
  },
  {
    code: 'depression',
    name: L('Депресія', 'Depression', 'Depression'),
    description: L('Апатія й песимізм; ізоляція може погіршити стан.', 'Apathy and pessimism; isolation may make it worse.', 'Apathie und Pessimismus; Isolation kann es verschlimmern.'),
    rarity: 'common', weight: 8, severity: 'moderate', is_contagious: false,
  },
  {
    code: 'insomnia',
    name: L('Безсоння', 'Insomnia', 'Schlaflosigkeit'),
    description: L('Майже не спить — зате ідеальний нічний вартовий.', 'Barely sleeps — but makes a perfect night guard.', 'Schläft kaum — dafür ein perfekter Nachtwächter.'),
    rarity: 'common', weight: 8, severity: 'mild', is_contagious: false,
  },
  {
    code: 'broken_leg',
    name: L('Зламана нога', 'Broken leg', 'Gebrochenes Bein'),
    description: L('Ще місяць у гіпсі, пересувається на милицях.', 'Another month in a cast, walks on crutches.', 'Noch einen Monat im Gips, geht an Krücken.'),
    rarity: 'common', weight: 7, severity: 'moderate', is_contagious: false,
  },
  {
    code: 'partial_deafness',
    name: L('Часткова глухота', 'Partial deafness', 'Teilweise Taubheit'),
    description: L('Погано чує, особливо в шумі.', 'Hard of hearing, especially in noise.', 'Hört schlecht, besonders bei Lärm.'),
    rarity: 'common', weight: 7, severity: 'mild', is_contagious: false,
  },
  {
    code: 'infertility',
    name: L('Безпліддя', 'Infertility', 'Unfruchtbarkeit'),
    description: L('Фізично здоровий, але не може мати дітей.', 'Physically healthy but cannot have children.', 'Körperlich gesund, kann aber keine Kinder bekommen.'),
    rarity: 'uncommon', weight: 5, severity: 'mild', is_contagious: false,
  },
  {
    code: 'migraine',
    name: L('Хронічна мігрень', 'Chronic migraine', 'Chronische Migräne'),
    description: L('Кілька разів на місяць на день випадає з життя.', 'A few times a month is out of action for a day.', 'Fällt mehrmals im Monat für einen Tag aus.'),
    rarity: 'common', weight: 8, severity: 'mild', is_contagious: false,
  },
  {
    code: 'hepatitis_c',
    name: L('Гепатит C', 'Hepatitis C', 'Hepatitis C'),
    description: L('Уражена печінка; передається через кров і спільні речі.', 'Damaged liver; transmitted through blood and shared items.', 'Geschädigte Leber; übertragbar über Blut und gemeinsam genutzte Gegenstände.'),
    rarity: 'uncommon', weight: 4, severity: 'moderate', is_contagious: true,
  },
];

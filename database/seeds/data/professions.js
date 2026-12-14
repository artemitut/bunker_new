'use strict';

const { L } = require('./localized');

module.exports = [
  {
    code: 'general_practitioner',
    name: L('Лікар загальної практики', 'General practitioner', 'Allgemeinarzt'),
    description: L(
      'Діагностує й лікує більшість поширених хвороб, уміє організувати медпункт.',
      'Diagnoses and treats most common illnesses and can set up a sick bay.',
      'Diagnostiziert und behandelt die meisten häufigen Krankheiten und kann eine Krankenstation einrichten.'
    ),
    rarity: 'uncommon', weight: 8, usefulness_score: 9, category: 'medicine',
  },
  {
    code: 'surgeon',
    name: L('Хірург', 'Surgeon', 'Chirurg'),
    description: L(
      'Проводить операції навіть у польових умовах. Незамінний при травмах.',
      'Performs operations even in field conditions. Irreplaceable for injuries.',
      'Führt Operationen selbst unter Feldbedingungen durch. Unersetzlich bei Verletzungen.'
    ),
    rarity: 'rare', weight: 4, usefulness_score: 10, category: 'medicine',
  },
  {
    code: 'nurse',
    name: L('Медсестра / медбрат', 'Nurse', 'Pflegekraft'),
    description: L(
      'Доглядає за хворими, робить уколи й перев\'язки, знає основи фармакології.',
      'Cares for the sick, gives injections and dressings, knows basic pharmacology.',
      'Pflegt Kranke, gibt Spritzen, legt Verbände an und kennt Grundlagen der Pharmakologie.'
    ),
    rarity: 'common', weight: 10, usefulness_score: 8, category: 'medicine',
  },
  {
    code: 'pharmacist',
    name: L('Фармацевт', 'Pharmacist', 'Apotheker'),
    description: L(
      'Знає ліки, їхні дозування й замінники, може виготовити прості препарати.',
      'Knows drugs, dosages and substitutes and can prepare simple medicines.',
      'Kennt Medikamente, Dosierungen und Ersatzstoffe und kann einfache Arzneien herstellen.'
    ),
    rarity: 'common', weight: 8, usefulness_score: 7, category: 'medicine',
  },
  {
    code: 'psychologist',
    name: L('Психолог', 'Psychologist', 'Psychologe'),
    description: L(
      'Підтримує моральний дух, гасить конфлікти й допомагає пережити стрес ізоляції.',
      'Keeps morale up, defuses conflicts and helps people cope with the stress of isolation.',
      'Hält die Moral hoch, entschärft Konflikte und hilft, den Stress der Isolation zu bewältigen.'
    ),
    rarity: 'common', weight: 8, usefulness_score: 7, category: 'medicine',
  },
  {
    code: 'mechanical_engineer',
    name: L('Інженер-механік', 'Mechanical engineer', 'Maschinenbauingenieur'),
    description: L(
      'Ремонтує й обслуговує вентиляцію, насоси та генератори бункера.',
      'Repairs and maintains the bunker\'s ventilation, pumps and generators.',
      'Repariert und wartet Belüftung, Pumpen und Generatoren des Bunkers.'
    ),
    rarity: 'uncommon', weight: 7, usefulness_score: 9, category: 'engineering',
  },
  {
    code: 'electrician',
    name: L('Електрик', 'Electrician', 'Elektriker'),
    description: L(
      'Прокладає проводку, лагодить щитки й підтримує стабільне електроживлення.',
      'Lays wiring, fixes switchboards and keeps the power supply stable.',
      'Verlegt Leitungen, repariert Schaltschränke und sorgt für stabile Stromversorgung.'
    ),
    rarity: 'common', weight: 10, usefulness_score: 8, category: 'trades',
  },
  {
    code: 'plumber',
    name: L('Сантехнік', 'Plumber', 'Klempner'),
    description: L(
      'Відповідає за водопостачання, каналізацію та фільтри — без них бункер не протримається.',
      'In charge of water supply, sewage and filters — the bunker cannot last without them.',
      'Zuständig für Wasserversorgung, Abwasser und Filter — ohne sie hält der Bunker nicht durch.'
    ),
    rarity: 'common', weight: 10, usefulness_score: 7, category: 'trades',
  },
  {
    code: 'construction_worker',
    name: L('Будівельник', 'Construction worker', 'Bauarbeiter'),
    description: L(
      'Зміцнює стіни, будує перегородки й зможе відбудувати житло після виходу.',
      'Reinforces walls, builds partitions and can rebuild housing after leaving the bunker.',
      'Verstärkt Wände, baut Trennwände und kann nach dem Verlassen des Bunkers Häuser wieder aufbauen.'
    ),
    rarity: 'common', weight: 10, usefulness_score: 8, category: 'trades',
  },
  {
    code: 'farmer',
    name: L('Фермер', 'Farmer', 'Landwirt'),
    description: L(
      'Вирощує їжу за будь-яких умов і знає, як відродити поля після катастрофи.',
      'Grows food in any conditions and knows how to revive fields after the disaster.',
      'Baut unter allen Bedingungen Nahrung an und weiß, wie man Felder nach der Katastrophe wiederbelebt.'
    ),
    rarity: 'common', weight: 9, usefulness_score: 9, category: 'agriculture',
  },
  {
    code: 'chef',
    name: L('Кухар', 'Chef', 'Koch'),
    description: L(
      'Зробить смачну їжу з мінімуму продуктів і розподілить запаси без втрат.',
      'Makes tasty food out of minimal supplies and rations stock without waste.',
      'Zaubert aus wenigen Zutaten leckeres Essen und teilt Vorräte ohne Verluste ein.'
    ),
    rarity: 'common', weight: 10, usefulness_score: 6, category: 'service',
  },
  {
    code: 'teacher',
    name: L('Учитель', 'Teacher', 'Lehrer'),
    description: L(
      'Навчатиме дітей і дорослих, збереже знання для нового покоління.',
      'Will teach children and adults and preserve knowledge for the next generation.',
      'Unterrichtet Kinder und Erwachsene und bewahrt Wissen für die nächste Generation.'
    ),
    rarity: 'common', weight: 10, usefulness_score: 6, category: 'education',
  },
  {
    code: 'military_officer',
    name: L('Військовий офіцер', 'Military officer', 'Offizier'),
    description: L(
      'Вміє командувати, організувати оборону й поводитися зі зброєю.',
      'Can command people, organise defence and handle weapons.',
      'Kann Menschen führen, die Verteidigung organisieren und mit Waffen umgehen.'
    ),
    rarity: 'uncommon', weight: 7, usefulness_score: 7, category: 'security',
  },
  {
    code: 'police_officer',
    name: L('Поліцейський', 'Police officer', 'Polizist'),
    description: L(
      'Підтримує порядок, розслідує крадіжки запасів і вміє вгамувати бійку.',
      'Keeps order, investigates stolen supplies and knows how to stop a fight.',
      'Sorgt für Ordnung, ermittelt bei gestohlenen Vorräten und kann Schlägereien beenden.'
    ),
    rarity: 'common', weight: 9, usefulness_score: 6, category: 'security',
  },
  {
    code: 'chemist',
    name: L('Хімік', 'Chemist', 'Chemiker'),
    description: L(
      'Очищує воду, робить мило, добрива й дезінфектанти з підручних засобів.',
      'Purifies water and makes soap, fertiliser and disinfectants from scratch.',
      'Reinigt Wasser und stellt Seife, Dünger und Desinfektionsmittel aus einfachen Mitteln her.'
    ),
    rarity: 'uncommon', weight: 7, usefulness_score: 7, category: 'science',
  },
  {
    code: 'biologist',
    name: L('Біолог', 'Biologist', 'Biologe'),
    description: L(
      'Розуміє екосистеми, мутації та їстівні рослини — знадобиться на поверхні.',
      'Understands ecosystems, mutations and edible plants — useful on the surface.',
      'Versteht Ökosysteme, Mutationen und essbare Pflanzen — nützlich an der Oberfläche.'
    ),
    rarity: 'uncommon', weight: 7, usefulness_score: 7, category: 'science',
  },
  {
    code: 'software_developer',
    name: L('Програміст', 'Software developer', 'Softwareentwickler'),
    description: L(
      'Налаштує системи бункера, але без інтернету частина навичок марна.',
      'Can configure the bunker\'s systems, but without the internet some skills are useless.',
      'Kann die Bunkersysteme einrichten, doch ohne Internet sind manche Fähigkeiten nutzlos.'
    ),
    rarity: 'common', weight: 10, usefulness_score: 4, category: 'engineering',
  },
  {
    code: 'musician',
    name: L('Музикант', 'Musician', 'Musiker'),
    description: L(
      'Підніме настрій у найтемніші дні, але практичних навичок мало.',
      'Lifts spirits on the darkest days but has few practical skills.',
      'Hebt an den dunkelsten Tagen die Stimmung, hat aber wenig praktische Fähigkeiten.'
    ),
    rarity: 'common', weight: 9, usefulness_score: 3, category: 'arts',
  },
  {
    code: 'lawyer',
    name: L('Юрист', 'Lawyer', 'Rechtsanwalt'),
    description: L(
      'Складе правила бункера й розсудить суперечки, але руками працює рідко.',
      'Can draft bunker rules and settle disputes but rarely works with their hands.',
      'Kann Bunkerregeln entwerfen und Streit schlichten, arbeitet aber selten mit den Händen.'
    ),
    rarity: 'common', weight: 9, usefulness_score: 2, category: 'management',
  },
  {
    code: 'blogger',
    name: L('Блогер', 'Blogger', 'Blogger'),
    description: L(
      'Мільйон підписників більше нічого не означає. Зате вміє переконувати.',
      'A million followers mean nothing now. Still, very persuasive.',
      'Eine Million Follower bedeuten jetzt nichts mehr. Dafür sehr überzeugend.'
    ),
    rarity: 'uncommon', weight: 6, usefulness_score: 1, category: 'arts',
  },
];

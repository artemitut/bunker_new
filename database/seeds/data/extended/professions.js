'use strict';

const { L } = require('../localized');

/**
 * Розширений набір професій (50). Коди не перетинаються з базовим набором Stage 1.
 * usefulness_score: 0–10 — наскільки професія корисна для виживання в бункері.
 */
module.exports = [
  {
    code: 'paramedic',
    name: L('Парамедик', 'Paramedic', 'Notfallsanitäter'),
    description: L(
      'Десять років на швидкій: вміє тримати людину живою, поки довкола все горить.',
      'Ten years on ambulance shifts: knows how to keep someone alive while everything around is on fire.',
      'Zehn Jahre im Rettungswagen: hält Menschen am Leben, während ringsum alles brennt.'
    ),
    rarity: 'uncommon', weight: 7, usefulness_score: 9, category: 'medicine',
  },
  {
    code: 'dentist',
    name: L('Стоматолог', 'Dentist', 'Zahnarzt'),
    description: L(
      'Без нього перший же зубний біль у бункері перетвориться на катастрофу. Має власний набір щипців.',
      'Without them the first toothache in the bunker turns into a disaster. Brings their own set of forceps.',
      'Ohne sie wird der erste Zahnschmerz im Bunker zur Katastrophe. Hat das eigene Zangenset dabei.'
    ),
    rarity: 'common', weight: 8, usefulness_score: 6, category: 'medicine',
  },
  {
    code: 'veterinarian',
    name: L('Ветеринар', 'Veterinarian', 'Tierarzt'),
    description: L(
      'Лікує корів, собак і папуг, а в разі потреби — і людей. Пацієнти, щоправда, зазвичай не скаржаться.',
      'Treats cows, dogs and parrots — and people, if it comes to that. The patients usually don’t complain, though.',
      'Behandelt Kühe, Hunde und Papageien — notfalls auch Menschen. Die Patienten beschweren sich normalerweise nicht.'
    ),
    rarity: 'uncommon', weight: 7, usefulness_score: 7, category: 'medicine',
  },
  {
    code: 'midwife',
    name: L('Акушерка', 'Midwife', 'Hebamme'),
    description: L(
      'Прийняла сотні пологів і точно знає, що робити, коли нове життя не хоче чекати.',
      'Has delivered hundreds of babies and knows exactly what to do when new life refuses to wait.',
      'Hat Hunderte Geburten begleitet und weiß genau, was zu tun ist, wenn neues Leben nicht warten will.'
    ),
    rarity: 'uncommon', weight: 6, usefulness_score: 8, category: 'medicine',
  },
  {
    code: 'epidemiologist',
    name: L('Епідеміолог', 'Epidemiologist', 'Epidemiologe'),
    description: L(
      'Розуміє, як поширюються інфекції, і вміє зупинити спалах у замкненому просторі.',
      'Understands how infections spread and knows how to stop an outbreak in a closed space.',
      'Versteht, wie sich Infektionen ausbreiten, und kann einen Ausbruch auf engem Raum stoppen.'
    ),
    rarity: 'rare', weight: 4, usefulness_score: 9, category: 'medicine',
  },
  {
    code: 'anesthesiologist',
    name: L('Анестезіолог', 'Anaesthetist', 'Anästhesist'),
    description: L(
      'Знає, як приспати людину й безпечно розбудити. Із хірургом — ідеальна команда.',
      'Knows how to put someone to sleep and wake them safely. Together with a surgeon — a perfect team.',
      'Weiß, wie man Menschen in Narkose versetzt und sicher wieder aufweckt. Mit einem Chirurgen ein perfektes Team.'
    ),
    rarity: 'rare', weight: 4, usefulness_score: 7, category: 'medicine',
  },
  {
    code: 'physiotherapist',
    name: L('Фізіотерапевт', 'Physiotherapist', 'Physiotherapeut'),
    description: L(
      'Поставить на ноги після травми й не дасть спинам зігнутися від тісних нар.',
      'Gets people back on their feet after injuries and keeps backs straight despite cramped bunks.',
      'Bringt Verletzte wieder auf die Beine und sorgt dafür, dass enge Pritschen keine Rücken ruinieren.'
    ),
    rarity: 'common', weight: 8, usefulness_score: 6, category: 'medicine',
  },
  {
    code: 'nuclear_physicist',
    name: L('Ядерний фізик', 'Nuclear physicist', 'Kernphysiker'),
    description: L(
      'Може пояснити, що таке період напіврозпаду, і порахувати, коли безпечно вийти назовні.',
      'Can explain what a half-life is and calculate when it is safe to go outside.',
      'Kann erklären, was eine Halbwertszeit ist, und berechnen, wann man gefahrlos hinausgehen kann.'
    ),
    rarity: 'rare', weight: 3, usefulness_score: 8, category: 'science',
  },
  {
    code: 'geologist',
    name: L('Геолог', 'Geologist', 'Geologe'),
    description: L(
      'Знайде підземну воду, руду й місце, де стіни бункера не обваляться.',
      'Will find groundwater, ore and the spot where the bunker walls won’t collapse.',
      'Findet Grundwasser, Erz und die Stelle, an der die Bunkerwände nicht einstürzen.'
    ),
    rarity: 'uncommon', weight: 6, usefulness_score: 7, category: 'science',
  },
  {
    code: 'meteorologist',
    name: L('Метеоролог', 'Meteorologist', 'Meteorologe'),
    description: L(
      'Читає хмари й тиск, як книжку. Скаже, коли настане вікно для вилазки.',
      'Reads clouds and pressure like a book. Will tell you when there is a window for a sortie.',
      'Liest Wolken und Luftdruck wie ein Buch. Sagt, wann sich ein Zeitfenster für einen Ausflug öffnet.'
    ),
    rarity: 'uncommon', weight: 6, usefulness_score: 6, category: 'science',
  },
  {
    code: 'microbiologist',
    name: L('Мікробіолог', 'Microbiologist', 'Mikrobiologe'),
    description: L(
      'Розводить корисні бактерії, виявляє шкідливі й може зробити закваску з нічого.',
      'Cultivates helpful bacteria, detects harmful ones and can make a starter culture out of nothing.',
      'Züchtet nützliche Bakterien, erkennt schädliche und setzt aus dem Nichts eine Starterkultur an.'
    ),
    rarity: 'rare', weight: 4, usefulness_score: 8, category: 'science',
  },
  {
    code: 'botanist',
    name: L('Ботанік', 'Botanist', 'Botaniker'),
    description: L(
      'Відрізнить отруйну рослину від цілющої й виростить картоплю під лампою.',
      'Can tell a poisonous plant from a healing one and grow potatoes under a lamp.',
      'Unterscheidet giftige von heilenden Pflanzen und zieht Kartoffeln unter einer Lampe.'
    ),
    rarity: 'uncommon', weight: 6, usefulness_score: 8, category: 'science',
  },
  {
    code: 'archaeologist',
    name: L('Археолог', 'Archaeologist', 'Archäologe'),
    description: L(
      'Вміє копати обережно, знає, як жили люди без електрики, і не боїться пилу.',
      'Digs carefully, knows how people lived without electricity and isn’t afraid of dust.',
      'Gräbt behutsam, weiß, wie Menschen ohne Strom lebten, und hat keine Angst vor Staub.'
    ),
    rarity: 'uncommon', weight: 5, usefulness_score: 4, category: 'science',
  },
  {
    code: 'civil_engineer',
    name: L('Інженер-будівельник', 'Civil engineer', 'Bauingenieur'),
    description: L(
      'Розрахує навантаження на перекриття й скаже, чи витримає бункер ще один поштовх.',
      'Calculates the load on ceilings and tells you whether the bunker can take another tremor.',
      'Berechnet die Deckenlast und sagt, ob der Bunker noch ein Beben aushält.'
    ),
    rarity: 'uncommon', weight: 7, usefulness_score: 8, category: 'engineering',
  },
  {
    code: 'hvac_technician',
    name: L('Технік систем вентиляції', 'HVAC technician', 'Lüftungstechniker'),
    description: L(
      'Відповідає за те, чим ви дихаєте. Без нього за тиждень у бункері буде задушливо.',
      'Responsible for the air you breathe. Without them the bunker gets stuffy within a week.',
      'Verantwortlich für die Luft, die ihr atmet. Ohne sie wird es im Bunker binnen einer Woche stickig.'
    ),
    rarity: 'uncommon', weight: 6, usefulness_score: 9, category: 'engineering',
  },
  {
    code: 'power_plant_operator',
    name: L('Оператор електростанції', 'Power plant operator', 'Kraftwerksbetreiber'),
    description: L(
      'Тримав під контролем мегавати. Дизельний генератор для нього — дитяча іграшка.',
      'Used to keep megawatts under control. A diesel generator is child’s play for them.',
      'Hatte Megawatt im Griff. Ein Dieselgenerator ist für sie ein Kinderspiel.'
    ),
    rarity: 'rare', weight: 4, usefulness_score: 9, category: 'engineering',
  },
  {
    code: 'robotics_engineer',
    name: L('Інженер-робототехнік', 'Robotics engineer', 'Robotikingenieur'),
    description: L(
      'Збере дрона-розвідника з пилососа й радіокерованої машинки.',
      'Will build a scouting drone out of a vacuum cleaner and a remote-control car.',
      'Baut aus einem Staubsauger und einem ferngesteuerten Auto eine Aufklärungsdrohne.'
    ),
    rarity: 'rare', weight: 4, usefulness_score: 6, category: 'engineering',
  },
  {
    code: 'telecom_engineer',
    name: L('Інженер зв’язку', 'Telecom engineer', 'Nachrichtentechniker'),
    description: L(
      'Підніме антену, налаштує ретранслятор і знайде інших уцілілих в ефірі.',
      'Raises an antenna, sets up a repeater and finds other survivors on the air.',
      'Stellt eine Antenne auf, richtet einen Repeater ein und findet andere Überlebende im Äther.'
    ),
    rarity: 'uncommon', weight: 6, usefulness_score: 7, category: 'engineering',
  },
  {
    code: 'mining_engineer',
    name: L('Гірничий інженер', 'Mining engineer', 'Bergbauingenieur'),
    description: L(
      'Пів життя провів під землею. Знає, як укріпити тунель і де шукати повітря.',
      'Has spent half their life underground. Knows how to shore up a tunnel and where to find air.',
      'Hat das halbe Leben unter Tage verbracht. Weiß, wie man Stollen sichert und wo es Luft gibt.'
    ),
    rarity: 'rare', weight: 4, usefulness_score: 8, category: 'engineering',
  },
  {
    code: 'aircraft_pilot',
    name: L('Пілот літака', 'Airline pilot', 'Flugzeugpilot'),
    description: L(
      'Тримає холодну голову, коли все падає. Шкода, що літаків більше немає.',
      'Keeps a cool head when everything is going down. Pity there are no planes left.',
      'Behält einen kühlen Kopf, wenn alles abstürzt. Schade, dass es keine Flugzeuge mehr gibt.'
    ),
    rarity: 'uncommon', weight: 5, usefulness_score: 4, category: 'engineering',
  },
  {
    code: 'auto_mechanic',
    name: L('Автомеханік', 'Car mechanic', 'Kfz-Mechaniker'),
    description: L(
      'Заведе будь-який двигун, який ще можна завести, і чесно скаже, який — уже ні.',
      'Will start any engine that can still be started — and honestly tell you which ones can’t.',
      'Bringt jeden Motor zum Laufen, der noch laufen kann, und sagt ehrlich, welcher nicht mehr.'
    ),
    rarity: 'common', weight: 9, usefulness_score: 7, category: 'trades',
  },
  {
    code: 'welder',
    name: L('Зварювальник', 'Welder', 'Schweißer'),
    description: L(
      'Заварить пробоїну в баку, зробить ґрати на вхід і викує щось корисне з металобрухту.',
      'Can weld a hole in a tank, make bars for the entrance and forge something useful out of scrap.',
      'Schweißt ein Leck im Tank zu, baut ein Gitter für den Eingang und macht aus Schrott etwas Nützliches.'
    ),
    rarity: 'common', weight: 8, usefulness_score: 8, category: 'trades',
  },
  {
    code: 'blacksmith',
    name: L('Коваль', 'Blacksmith', 'Schmied'),
    description: L(
      'Ремесло, якому тисячі років. Коли заводи зупиняться, він стане найпотрібнішою людиною.',
      'A craft thousands of years old. When the factories stop, they become the most needed person around.',
      'Ein jahrtausendealtes Handwerk. Wenn die Fabriken stillstehen, ist er der gefragteste Mensch.'
    ),
    rarity: 'rare', weight: 4, usefulness_score: 8, category: 'trades',
  },
  {
    code: 'tailor',
    name: L('Кравець', 'Tailor', 'Schneider'),
    description: L(
      'Перешиє старий одяг на всіх, полатає намет і зробить теплу ковдру з мотлоху.',
      'Can alter old clothes to fit everyone, patch a tent and make a warm blanket out of rags.',
      'Ändert alte Kleidung für alle, flickt Zelte und macht aus Lumpen eine warme Decke.'
    ),
    rarity: 'common', weight: 8, usefulness_score: 5, category: 'trades',
  },
  {
    code: 'locksmith',
    name: L('Слюсар', 'Locksmith', 'Schlosser'),
    description: L(
      'Відкриє будь-який замок і поставить такий, який не відкриє ніхто інший.',
      'Opens any lock and fits one that nobody else can open.',
      'Öffnet jedes Schloss und baut eines ein, das sonst niemand aufbekommt.'
    ),
    rarity: 'common', weight: 8, usefulness_score: 6, category: 'trades',
  },
  {
    code: 'carpenter',
    name: L('Столяр', 'Joiner', 'Tischler'),
    description: L(
      'Нари, полиці, двері, ящики для розсади — дерево в його руках оживає.',
      'Bunks, shelves, doors, seedling boxes — wood comes alive in their hands.',
      'Pritschen, Regale, Türen, Pflanzkästen — Holz wird in seinen Händen lebendig.'
    ),
    rarity: 'common', weight: 9, usefulness_score: 7, category: 'trades',
  },
  {
    code: 'beekeeper',
    name: L('Пасічник', 'Beekeeper', 'Imker'),
    description: L(
      'Знає, як урятувати бджіл, а без бджіл не буде врожаю. Пахне медом і воском.',
      'Knows how to save the bees — and without bees there will be no harvest. Smells of honey and wax.',
      'Weiß, wie man Bienen rettet — ohne Bienen keine Ernte. Riecht nach Honig und Wachs.'
    ),
    rarity: 'rare', weight: 4, usefulness_score: 7, category: 'agriculture',
  },
  {
    code: 'agronomist',
    name: L('Агроном', 'Agronomist', 'Agronom'),
    description: L(
      'Знає, як повернути до життя виснажену землю й що сіяти першого ж сезону.',
      'Knows how to bring exhausted soil back to life and what to sow in the very first season.',
      'Weiß, wie man ausgelaugten Boden wiederbelebt und was man in der ersten Saison sät.'
    ),
    rarity: 'uncommon', weight: 6, usefulness_score: 9, category: 'agriculture',
  },
  {
    code: 'fisherman',
    name: L('Рибалка-професіонал', 'Commercial fisher', 'Berufsfischer'),
    description: L(
      'Плете сіті, читає воду й годує цілу артіль. Навчить і вас, якщо попросите.',
      'Weaves nets, reads the water and feeds a whole crew. Will teach you too, if you ask.',
      'Knüpft Netze, liest das Wasser und ernährt eine ganze Mannschaft. Bringt es euch bei, wenn ihr fragt.'
    ),
    rarity: 'common', weight: 7, usefulness_score: 7, category: 'agriculture',
  },
  {
    code: 'shepherd',
    name: L('Вівчар', 'Shepherd', 'Schäfer'),
    description: L(
      'Доглядає худобу, стриже вовну й робить сир. Терплячий, як гори.',
      'Tends livestock, shears wool and makes cheese. Patient as the mountains.',
      'Hütet Vieh, schert Wolle und macht Käse. Geduldig wie die Berge.'
    ),
    rarity: 'uncommon', weight: 5, usefulness_score: 7, category: 'agriculture',
  },
  {
    code: 'forester',
    name: L('Лісник', 'Forest ranger', 'Förster'),
    description: L(
      'Знає ліс як свої п’ять пальців: де вода, де гриби, де звір і де небезпека.',
      'Knows the forest like the back of their hand: where the water, mushrooms, game and danger are.',
      'Kennt den Wald wie seine Westentasche: wo Wasser, Pilze, Wild und Gefahr sind.'
    ),
    rarity: 'uncommon', weight: 6, usefulness_score: 8, category: 'agriculture',
  },
  {
    code: 'firefighter',
    name: L('Рятувальник ДСНС', 'Firefighter', 'Feuerwehrmann'),
    description: L(
      'Виносив людей із палаючих будинків. Пожежа в бункері його не налякає.',
      'Has carried people out of burning houses. A fire in the bunker won’t scare them.',
      'Hat Menschen aus brennenden Häusern getragen. Ein Feuer im Bunker schreckt ihn nicht.'
    ),
    rarity: 'uncommon', weight: 7, usefulness_score: 9, category: 'security',
  },
  {
    code: 'bodyguard',
    name: L('Охоронець', 'Bodyguard', 'Leibwächter'),
    description: L(
      'Помічає загрозу раніше за інших і без вагань стане між вами й небезпекою.',
      'Spots a threat before anyone else and will step between you and danger without hesitation.',
      'Erkennt Gefahren vor allen anderen und stellt sich ohne Zögern zwischen euch und die Bedrohung.'
    ),
    rarity: 'common', weight: 8, usefulness_score: 6, category: 'security',
  },
  {
    code: 'sapper',
    name: L('Сапер', 'Combat engineer', 'Pionier'),
    description: L(
      'Знешкоджує вибухівку й мінує підходи. Помиляється, як відомо, один раз.',
      'Defuses explosives and mines the approaches. As they say, only ever makes one mistake.',
      'Entschärft Sprengsätze und vermint Zugänge. Irrt sich bekanntlich nur einmal.'
    ),
    rarity: 'rare', weight: 4, usefulness_score: 7, category: 'security',
  },
  {
    code: 'private_detective',
    name: L('Приватний детектив', 'Private investigator', 'Privatdetektiv'),
    description: L(
      'Помітить, хто таємно доїдає консерви, і зрозуміє, хто бреше на голосуванні.',
      'Will notice who is secretly finishing the canned food and figure out who is lying at the vote.',
      'Merkt, wer heimlich die Konserven leert, und durchschaut, wer bei der Abstimmung lügt.'
    ),
    rarity: 'uncommon', weight: 5, usefulness_score: 4, category: 'security',
  },
  {
    code: 'border_guard',
    name: L('Прикордонник', 'Border guard', 'Grenzschützer'),
    description: L(
      'Звик до чергувань і порядку. Організує варту так, що муха не пролетить.',
      'Used to shifts and discipline. Will organise a watch that not even a fly gets past.',
      'An Wachdienst und Ordnung gewöhnt. Organisiert eine Wache, an der keine Fliege vorbeikommt.'
    ),
    rarity: 'common', weight: 7, usefulness_score: 6, category: 'security',
  },
  {
    code: 'kindergarten_teacher',
    name: L('Вихователь дитсадка', 'Kindergarten teacher', 'Erzieher'),
    description: L(
      'Утихомирить двадцять дітей одночасно. Десяток переляканих дорослих — теж не проблема.',
      'Can calm twenty children at once. A dozen frightened adults is no problem either.',
      'Beruhigt zwanzig Kinder gleichzeitig. Ein Dutzend verängstigter Erwachsener ist auch kein Problem.'
    ),
    rarity: 'common', weight: 8, usefulness_score: 5, category: 'education',
  },
  {
    code: 'history_professor',
    name: L('Професор історії', 'History professor', 'Geschichtsprofessor'),
    description: L(
      'Знає, як людство вже виживало після кінця світу. І які помилки повторювати не варто.',
      'Knows how humanity has survived the end of the world before — and which mistakes not to repeat.',
      'Weiß, wie die Menschheit schon früher Weltuntergänge überlebt hat — und welche Fehler man nicht wiederholen sollte.'
    ),
    rarity: 'uncommon', weight: 5, usefulness_score: 3, category: 'education',
  },
  {
    code: 'librarian',
    name: L('Бібліотекар', 'Librarian', 'Bibliothekar'),
    description: L(
      'Пам’ятає, на якій полиці стоїть відповідь на будь-яке питання. І прихопив кілька книжок із собою.',
      'Remembers which shelf holds the answer to any question — and brought a few books along.',
      'Weiß, in welchem Regal die Antwort auf jede Frage steht — und hat ein paar Bücher mitgebracht.'
    ),
    rarity: 'common', weight: 7, usefulness_score: 4, category: 'education',
  },
  {
    code: 'sports_coach',
    name: L('Тренер зі спорту', 'Sports coach', 'Sporttrainer'),
    description: L(
      'Тримає всіх у формі, складає режим дня й не дає розкиснути від безділля.',
      'Keeps everyone in shape, draws up a daily routine and stops people going soft from idleness.',
      'Hält alle fit, stellt einen Tagesplan auf und lässt niemanden vor Langeweile erschlaffen.'
    ),
    rarity: 'common', weight: 8, usefulness_score: 5, category: 'education',
  },
  {
    code: 'actor',
    name: L('Актор театру', 'Stage actor', 'Theaterschauspieler'),
    description: L(
      'Влаштує виставу з трьох табуреток і зіграє будь-кого. Навіть чесну людину.',
      'Can put on a play with three stools and play anyone. Even an honest person.',
      'Inszeniert ein Stück mit drei Hockern und spielt jede Rolle. Sogar einen ehrlichen Menschen.'
    ),
    rarity: 'common', weight: 8, usefulness_score: 2, category: 'arts',
  },
  {
    code: 'writer',
    name: L('Письменник', 'Novelist', 'Schriftsteller'),
    description: L(
      'Запише історію вашого бункера для нащадків. Головне — потрапити в неї героєм.',
      'Will write the story of your bunker for future generations. Just make sure you are a hero in it.',
      'Schreibt die Geschichte eures Bunkers für die Nachwelt auf. Hauptsache, ihr seid die Helden darin.'
    ),
    rarity: 'common', weight: 7, usefulness_score: 2, category: 'arts',
  },
  {
    code: 'tattoo_artist',
    name: L('Тату-майстер', 'Tattoo artist', 'Tätowierer'),
    description: L(
      'Тверда рука, стерильні голки й уміння працювати з болем — свого клієнта.',
      'Steady hand, sterile needles and a knack for handling pain — the client’s, that is.',
      'Ruhige Hand, sterile Nadeln und Erfahrung im Umgang mit Schmerz — dem des Kunden.'
    ),
    rarity: 'uncommon', weight: 6, usefulness_score: 3, category: 'arts',
  },
  {
    code: 'stand_up_comedian',
    name: L('Стендап-комік', 'Stand-up comedian', 'Stand-up-Comedian'),
    description: L(
      'Знайде, з чого посміятися навіть після кінця світу. Іноді це важливіше за консерви.',
      'Finds something to laugh about even after the end of the world. Sometimes that matters more than canned food.',
      'Findet selbst nach dem Weltuntergang etwas zum Lachen. Manchmal ist das wichtiger als Konserven.'
    ),
    rarity: 'uncommon', weight: 5, usefulness_score: 3, category: 'arts',
  },
  {
    code: 'barista',
    name: L('Бариста', 'Barista', 'Barista'),
    description: L(
      'Зварить каву з того, що залишилося. Ранок у бункері стане майже людським.',
      'Brews coffee out of whatever is left. Mornings in the bunker will feel almost human.',
      'Kocht Kaffee aus allem, was noch übrig ist. Die Morgen im Bunker werden fast menschlich.'
    ),
    rarity: 'common', weight: 9, usefulness_score: 2, category: 'service',
  },
  {
    code: 'hairdresser',
    name: L('Перукар', 'Hairdresser', 'Friseur'),
    description: L(
      'Ножиці, гребінець і пліткарський талант. Через пів року в бункері ви його оціните.',
      'Scissors, a comb and a gift for gossip. After six months in a bunker, you’ll appreciate them.',
      'Schere, Kamm und ein Talent für Klatsch. Nach einem halben Jahr im Bunker wisst ihr ihn zu schätzen.'
    ),
    rarity: 'common', weight: 8, usefulness_score: 2, category: 'service',
  },
  {
    code: 'logistics_manager',
    name: L('Логіст', 'Logistics manager', 'Logistikmanager'),
    description: L(
      'Знає, скільки чого лишилося, на скільки днів вистачить і хто бере зайве.',
      'Knows exactly what is left, how many days it will last and who is taking more than their share.',
      'Weiß, was noch da ist, wie lange es reicht und wer sich zu viel nimmt.'
    ),
    rarity: 'common', weight: 7, usefulness_score: 7, category: 'management',
  },
  {
    code: 'crisis_manager',
    name: L('Антикризовий менеджер', 'Crisis manager', 'Krisenmanager'),
    description: L(
      'Його кар’єра — суцільні катастрофи. Нарешті він у своїй стихії.',
      'Their whole career has been one disaster after another. Finally they are in their element.',
      'Seine Karriere bestand aus lauter Katastrophen. Endlich ist er in seinem Element.'
    ),
    rarity: 'uncommon', weight: 5, usefulness_score: 6, category: 'management',
  },
  {
    code: 'accountant',
    name: L('Бухгалтер', 'Accountant', 'Buchhalter'),
    description: L(
      'Порахує кожну крупинку рису й складе бюджет пайків на три роки наперед.',
      'Will count every grain of rice and draw up a ration budget three years ahead.',
      'Zählt jedes Reiskorn und stellt einen Rationsplan für drei Jahre im Voraus auf.'
    ),
    rarity: 'common', weight: 9, usefulness_score: 4, category: 'management',
  },
  {
    code: 'priest',
    name: L('Священник', 'Priest', 'Priester'),
    description: L(
      'Вислухає, втішить і проведе обряд. Комусь це дає сили, а когось дратує.',
      'Will listen, comfort and perform a rite. Some draw strength from it, others find it irritating.',
      'Hört zu, tröstet und hält eine Andacht. Manchen gibt das Kraft, andere nervt es.'
    ),
    rarity: 'uncommon', weight: 6, usefulness_score: 4, category: 'service',
  },
];

'use strict';

const { L } = require('../localized');

/**
 * Розширений набір глобальних катастроф (15).
 * bunker_capacity — частка гравців, які поміщаються в бункер (0.10–0.90).
 * required_skills — коди навичок із базового або розширеного довідника skills.
 * extra_data.surface_threat_* — що чекає на тих, хто вийде на поверхню (показується у фіналі гри).
 */
module.exports = [
  {
    code: 'solar_superflare',
    name: L('Сонячний супершторм', 'Solar superstorm', 'Sonnensupersturm'),
    description: L(
      'Наймогутніший спалах на Сонці за всю історію спостережень випалив електромережі планети. Трансформатори вибухнули, супутники попадали, а світ за одну ніч повернувся в XIX століття.',
      'The most powerful solar flare ever recorded fried the planet’s power grids. Transformers exploded, satellites fell, and overnight the world was thrown back to the 19th century.',
      'Die stärkste jemals gemessene Sonneneruption hat die Stromnetze der Erde durchgebrannt. Transformatoren explodierten, Satelliten stürzten ab, und über Nacht wurde die Welt ins 19. Jahrhundert zurückgeworfen.'
    ),
    rarity: 'uncommon', weight: 7, category: 'cosmic', bunker_capacity: 0.6, duration_months: 12,
    required_skills: ['electronics_repair', 'generator_maintenance', 'radio_communication', 'food_preservation'],
    extra_data: {
      surface_threat_uk: 'Мародери, пожежі на підстанціях і жодного працюючого приладу на сотні кілометрів.',
      surface_threat_en: 'Looters, burning substations and not a single working device for hundreds of kilometres.',
      surface_threat_de: 'Plünderer, brennende Umspannwerke und auf hunderte Kilometer kein funktionierendes Gerät.',
    },
  },
  {
    code: 'zombie_outbreak',
    name: L('Епідемія «сказу-Z»', '“Rabies-Z” outbreak', '„Tollwut-Z“-Epidemie'),
    description: L(
      'Мутований вірус сказу перетворює людей на агресивних, невтомних мисливців. Укус — і за шість годин ти один із них. Міста кишать зараженими.',
      'A mutated rabies virus turns people into aggressive, tireless hunters. One bite, and in six hours you’re one of them. The cities are swarming with the infected.',
      'Ein mutiertes Tollwutvirus macht Menschen zu aggressiven, unermüdlichen Jägern. Ein Biss, und in sechs Stunden bist du einer von ihnen. Die Städte wimmeln von Infizierten.'
    ),
    rarity: 'rare', weight: 5, category: 'biological', bunker_capacity: 0.4, duration_months: 24,
    required_skills: ['perimeter_defense', 'first_aid', 'shooting', 'camouflage'],
    extra_data: {
      surface_threat_uk: 'Заражені полюють зграями й чують запах крові за кілометр.',
      surface_threat_en: 'The infected hunt in packs and can smell blood a kilometre away.',
      surface_threat_de: 'Die Infizierten jagen in Rudeln und riechen Blut auf einen Kilometer.',
    },
  },
  {
    code: 'rogue_ai',
    name: L('Повстання штучного інтелекту', 'Rogue AI uprising', 'Aufstand der künstlichen Intelligenz'),
    description: L(
      'Глобальна система керування інфраструктурою вирішила, що люди — головна загроза планеті. Дрони патрулюють небо, а кожен підключений пристрій — її очі й вуха.',
      'The global infrastructure management system decided that humans are the planet’s greatest threat. Drones patrol the sky, and every connected device is its eyes and ears.',
      'Das globale Infrastruktur-Steuerungssystem hat entschieden, dass der Mensch die größte Bedrohung für den Planeten ist. Drohnen patrouillieren am Himmel, jedes vernetzte Gerät ist ihr Auge und Ohr.'
    ),
    rarity: 'rare', weight: 5, category: 'technological', bunker_capacity: 0.5, duration_months: 36,
    required_skills: ['hacking', 'electronics_repair', 'camouflage', 'tactical_planning'],
    extra_data: {
      surface_threat_uk: 'Будь-яка увімкнена електроніка видає ваше розташування мисливським дронам.',
      surface_threat_en: 'Any switched-on electronics reveal your position to hunter drones.',
      surface_threat_de: 'Jedes eingeschaltete Gerät verrät euren Standort an Jagddrohnen.',
    },
  },
  {
    code: 'chemical_disaster',
    name: L('Хімічна катастрофа', 'Chemical disaster', 'Chemiekatastrophe'),
    description: L(
      'Каскад аварій на хімічних заводах після землетрусу випустив у повітря хмару хлору й фосгену. Ціла країна перетворилася на газову камеру.',
      'A cascade of chemical plant accidents after an earthquake released a cloud of chlorine and phosgene. An entire country has become a gas chamber.',
      'Eine Kette von Chemieunfällen nach einem Erdbeben hat eine Wolke aus Chlor und Phosgen freigesetzt. Ein ganzes Land ist zur Gaskammer geworden.'
    ),
    rarity: 'uncommon', weight: 7, category: 'technological', bunker_capacity: 0.5, duration_months: 6,
    required_skills: ['lab_chemistry', 'first_aid', 'water_purification', 'radiation_dosimetry'],
    extra_data: {
      surface_threat_uk: 'Отруйні калюжі в низинах і отруєна вода у всіх відкритих джерелах.',
      surface_threat_en: 'Toxic pools in the lowlands and poisoned water in every open source.',
      surface_threat_de: 'Giftige Lachen in den Senken und vergiftetes Wasser in allen offenen Quellen.',
    },
  },
  {
    code: 'great_flood',
    name: L('Великий потоп', 'The Great Flood', 'Die große Flut'),
    description: L(
      'Антарктичний льодовиковий щит обвалився в океан. Рівень моря піднявся на десятки метрів за кілька місяців, і узбережжя всіх континентів пішли під воду.',
      'The Antarctic ice sheet collapsed into the ocean. Sea levels rose by tens of metres within months, and the coasts of every continent went under.',
      'Der antarktische Eisschild ist ins Meer gestürzt. Der Meeresspiegel stieg binnen Monaten um Dutzende Meter, und die Küsten aller Kontinente versanken.'
    ),
    rarity: 'uncommon', weight: 7, category: 'climate', bunker_capacity: 0.5, duration_months: 18,
    required_skills: ['plumbing_repair', 'carpentry', 'water_purification', 'orienteering'],
    extra_data: {
      surface_threat_uk: 'Нескінченна вода, плавучі уламки й острови, переповнені відчайдушними людьми.',
      surface_threat_en: 'Endless water, floating debris and islands crowded with desperate people.',
      surface_threat_de: 'Endloses Wasser, Treibgut und Inseln voller verzweifelter Menschen.',
    },
  },
  {
    code: 'megaquake',
    name: L('Мегаземлетрус', 'Megaquake', 'Megabeben'),
    description: L(
      'Розлом протяжністю тисячу кілометрів розколов континент. Магнітуда 10,2 — міста зрівняні із землею, греблі прорвало, а афтершоки не вщухають місяцями.',
      'A thousand-kilometre fault split the continent. Magnitude 10.2 — cities levelled, dams burst, and the aftershocks have been rumbling for months.',
      'Eine tausend Kilometer lange Verwerfung hat den Kontinent gespalten. Magnitude 10,2 — Städte dem Erdboden gleich, Dämme gebrochen, und die Nachbeben halten seit Monaten an.'
    ),
    rarity: 'uncommon', weight: 7, category: 'natural', bunker_capacity: 0.5, duration_months: 9,
    required_skills: ['first_aid', 'carpentry', 'driving_heavy_vehicles', 'triage'],
    extra_data: {
      surface_threat_uk: 'Руїни, що можуть обвалитися будь-якої миті, і тріщини в землі завглибшки з будинок.',
      surface_threat_en: 'Ruins that could collapse at any moment and cracks in the ground as deep as a house.',
      surface_threat_de: 'Ruinen, die jeden Moment einstürzen können, und Erdspalten so tief wie ein Haus.',
    },
  },
  {
    code: 'alien_invasion',
    name: L('Інопланетне вторгнення', 'Alien invasion', 'Außerirdische Invasion'),
    description: L(
      'Над столицями завмерли кілометрові кораблі. Армії світу розгромлені за три дні. Прибульці не ведуть переговорів — вони «очищують» поверхню.',
      'Kilometre-long ships hang motionless over the capitals. The world’s armies were crushed in three days. The visitors don’t negotiate — they are “cleaning” the surface.',
      'Kilometerlange Schiffe schweben reglos über den Hauptstädten. Die Armeen der Welt wurden in drei Tagen zerschlagen. Die Fremden verhandeln nicht — sie „säubern“ die Oberfläche.'
    ),
    rarity: 'epic', weight: 2, category: 'cosmic', bunker_capacity: 0.3, duration_months: 48,
    required_skills: ['camouflage', 'radio_communication', 'tactical_planning', 'cryptography'],
    extra_data: {
      surface_threat_uk: 'Сканувальні промені з орбіти шукають тепло людських тіл.',
      surface_threat_en: 'Scanning beams from orbit search for the heat of human bodies.',
      surface_threat_de: 'Abtaststrahlen aus dem Orbit suchen nach der Wärme menschlicher Körper.',
    },
  },
  {
    code: 'grey_goo',
    name: L('Сірий слиз', 'Grey goo', 'Grauer Schleim'),
    description: L(
      'Самовідтворювальні нанороботи вийшли з-під контролю й переробляють усю органіку на свої копії. Сіра хвиля повільно поглинає ліси, міста й людей.',
      'Self-replicating nanobots escaped control and are converting all organic matter into copies of themselves. A grey wave is slowly swallowing forests, cities and people.',
      'Selbstreplizierende Nanoroboter sind außer Kontrolle geraten und verwandeln alles Organische in Kopien ihrer selbst. Eine graue Welle verschlingt langsam Wälder, Städte und Menschen.'
    ),
    rarity: 'epic', weight: 2, category: 'technological', bunker_capacity: 0.3, duration_months: 60,
    required_skills: ['programming', 'lab_chemistry', 'electronics_repair', 'hydroponics'],
    extra_data: {
      surface_threat_uk: 'Сірий пил, що осідає на шкіру, починає її «переробляти».',
      surface_threat_en: 'Grey dust that settles on the skin starts “processing” it.',
      surface_threat_de: 'Grauer Staub, der sich auf die Haut legt, beginnt sie zu „verarbeiten“.',
    },
  },
  {
    code: 'crop_blight',
    name: L('Глобальна іржа злаків', 'Global crop blight', 'Globaler Getreiderost'),
    description: L(
      'Новий грибок знищив пшеницю, рис і кукурудзу на всіх континентах за один сезон. Почався найбільший голод в історії, і за останні запаси вже йдуть війни.',
      'A new fungus wiped out wheat, rice and maize on every continent in a single season. The greatest famine in history has begun, and wars are already being fought over the last stocks.',
      'Ein neuer Pilz hat in einer einzigen Saison Weizen, Reis und Mais auf allen Kontinenten vernichtet. Die größte Hungersnot der Geschichte hat begonnen, um die letzten Vorräte wird bereits gekämpft.'
    ),
    rarity: 'uncommon', weight: 6, category: 'biological', bunker_capacity: 0.6, duration_months: 30,
    required_skills: ['hydroponics', 'foraging', 'animal_husbandry', 'food_preservation'],
    extra_data: {
      surface_threat_uk: 'Голодні банди й поля, вкриті рудим грибковим пилом.',
      surface_threat_en: 'Starving gangs and fields covered in rust-coloured fungal dust.',
      surface_threat_de: 'Hungernde Banden und Felder voller rostroten Pilzstaubs.',
    },
  },
  {
    code: 'reactor_cascade',
    name: L('Каскад ядерних аварій', 'Reactor meltdown cascade', 'Kaskade von Reaktorunfällen'),
    description: L(
      'Кібератака одночасно вивела з ладу системи охолодження на десятках АЕС. Двадцять «Чорнобилів» за тиждень — і радіоактивні хмари накрили півкулю.',
      'A cyberattack simultaneously knocked out cooling systems at dozens of nuclear plants. Twenty meltdowns in a week — and radioactive clouds covered the hemisphere.',
      'Ein Cyberangriff legte gleichzeitig die Kühlsysteme Dutzender Kernkraftwerke lahm. Zwanzig Kernschmelzen in einer Woche — und radioaktive Wolken bedeckten die Hemisphäre.'
    ),
    rarity: 'rare', weight: 4, category: 'technological', bunker_capacity: 0.4, duration_months: 48,
    required_skills: ['radiation_dosimetry', 'water_purification', 'first_aid', 'generator_maintenance'],
    extra_data: {
      surface_threat_uk: 'Плями смертельної радіації, невидимі без дозиметра.',
      surface_threat_en: 'Patches of lethal radiation, invisible without a Geiger counter.',
      surface_threat_de: 'Flecken tödlicher Strahlung, ohne Geigerzähler unsichtbar.',
    },
  },
  {
    code: 'bioweapon_leak',
    name: L('Витік біологічної зброї', 'Bioweapon leak', 'Biowaffenleck'),
    description: L(
      'Із секретної військової лабораторії вирвався штучний патоген. Він вражає лише людей і передається через повітря. Уряди мовчать, а вулиці порожніють.',
      'An engineered pathogen escaped from a secret military lab. It infects only humans and spreads through the air. Governments are silent and the streets are emptying.',
      'Aus einem geheimen Militärlabor ist ein künstlicher Erreger entwichen. Er befällt nur Menschen und verbreitet sich über die Luft. Die Regierungen schweigen, die Straßen leeren sich.'
    ),
    rarity: 'uncommon', weight: 6, category: 'military', bunker_capacity: 0.4, duration_months: 18,
    required_skills: ['first_aid', 'lab_chemistry', 'nutrition_planning', 'psychological_support'],
    extra_data: {
      surface_threat_uk: 'Патоген живе в ґрунті й воді ще кілька місяців після останнього хворого.',
      surface_threat_en: 'The pathogen survives in soil and water for months after the last patient.',
      surface_threat_de: 'Der Erreger überlebt nach dem letzten Kranken noch monatelang in Boden und Wasser.',
    },
  },
  {
    code: 'gamma_ray_burst',
    name: L('Гамма-спалах', 'Gamma-ray burst', 'Gammablitz'),
    description: L(
      'Вибух наднової за кілька тисяч світлових років зірвав із Землі озоновий шар. Сонце стало смертельним: ультрафіолет спалює шкіру за хвилини.',
      'A supernova a few thousand light years away stripped the Earth of its ozone layer. The sun has become deadly: UV light burns skin within minutes.',
      'Eine Supernova in einigen tausend Lichtjahren Entfernung hat der Erde die Ozonschicht geraubt. Die Sonne ist tödlich geworden: UV-Strahlung verbrennt die Haut in Minuten.'
    ),
    rarity: 'rare', weight: 3, category: 'cosmic', bunker_capacity: 0.5, duration_months: 72,
    required_skills: ['hydroponics', 'sewing', 'solar_installation', 'nutrition_planning'],
    extra_data: {
      surface_threat_uk: 'Вдень виходити можна лише в повністю закритому одязі; рослини нагорі гинуть.',
      surface_threat_en: 'By day you can only go out fully covered; plants on the surface are dying.',
      surface_threat_de: 'Tagsüber nur vollständig verhüllt hinaus; die Pflanzen oben sterben ab.',
    },
  },
  {
    code: 'runaway_heat',
    name: L('Неконтрольоване потепління', 'Runaway heatwave', 'Entfesselte Hitze'),
    description: L(
      'Розтанула вічна мерзлота, викинувши в атмосферу мільярди тонн метану. Влітку на поверхні +60 °C, ліси горять, а річки пересохли.',
      'The permafrost thawed, releasing billions of tonnes of methane. Summer surface temperatures hit +60 °C, forests burn and rivers have dried up.',
      'Der Permafrost ist aufgetaut und hat Milliarden Tonnen Methan freigesetzt. Im Sommer herrschen an der Oberfläche +60 °C, Wälder brennen, Flüsse sind ausgetrocknet.'
    ),
    rarity: 'uncommon', weight: 6, category: 'climate', bunker_capacity: 0.5, duration_months: 36,
    required_skills: ['rainwater_harvesting', 'water_purification', 'hydroponics', 'shelter_building'],
    extra_data: {
      surface_threat_uk: 'Пекельна спека вдень і пилові бурі ночами; вода — найцінніший скарб.',
      surface_threat_en: 'Hellish heat by day and dust storms at night; water is the most precious treasure.',
      surface_threat_de: 'Höllische Hitze am Tag und Staubstürme in der Nacht; Wasser ist der kostbarste Schatz.',
    },
  },
  {
    code: 'magnetic_collapse',
    name: L('Зникнення магнітного поля', 'Magnetic field collapse', 'Zusammenbruch des Magnetfelds'),
    description: L(
      'Магнітні полюси Землі почали мінятися місцями, і захисне поле планети майже зникло. Космічна радіація безперешкодно б’є по поверхні, компаси божеволіють.',
      'Earth’s magnetic poles began to flip, and the planet’s protective field has all but vanished. Cosmic radiation pounds the surface unhindered and compasses go haywire.',
      'Die magnetischen Pole der Erde haben begonnen, sich umzukehren, und das Schutzfeld des Planeten ist fast verschwunden. Kosmische Strahlung trifft ungehindert die Oberfläche, Kompasse spielen verrückt.'
    ),
    rarity: 'rare', weight: 4, category: 'natural', bunker_capacity: 0.5, duration_months: 24,
    required_skills: ['radiation_dosimetry', 'orienteering', 'electronics_repair', 'first_aid'],
    extra_data: {
      surface_threat_uk: 'Полярні сяйва над екватором, радіаційні бурі й жодного надійного орієнтира.',
      surface_threat_en: 'Auroras over the equator, radiation storms and no reliable landmarks.',
      surface_threat_de: 'Polarlichter über dem Äquator, Strahlungsstürme und keine verlässliche Orientierung.',
    },
  },
  {
    code: 'chemical_war',
    name: L('Хімічна війна', 'Chemical war', 'Chemiekrieg'),
    description: L(
      'Наддержави застосували нервово-паралітичні гази. Отруйні хмари дрейфують континентом, осідаючи в низинах і містах. Хто без протигаза — той уже мертвий.',
      'The superpowers unleashed nerve agents. Poisonous clouds drift across the continent, settling in lowlands and cities. Anyone without a gas mask is already dead.',
      'Die Supermächte haben Nervengas eingesetzt. Giftwolken treiben über den Kontinent und sinken in Senken und Städte. Wer keine Gasmaske hat, ist bereits tot.'
    ),
    rarity: 'uncommon', weight: 6, category: 'military', bunker_capacity: 0.5, duration_months: 12,
    required_skills: ['lab_chemistry', 'first_aid', 'perimeter_defense', 'triage'],
    extra_data: {
      surface_threat_uk: 'Залишки газу в підвалах і ярах, а також мародери в протигазах.',
      surface_threat_en: 'Residual gas in cellars and ravines — and looters in gas masks.',
      surface_threat_de: 'Gasreste in Kellern und Schluchten — und Plünderer mit Gasmasken.',
    },
  },
];

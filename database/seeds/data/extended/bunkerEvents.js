'use strict';

const { L } = require('../localized');

/**
 * Розширений набір подій бункера (15).
 * trigger: round_start | round_end | vote_start | vote_end | random
 * effect_data.chance — імовірність спрацювання при тригері (0..1);
 * profession_codes / skill_codes — коди з довідників professions / skills (базових або розширених);
 * будь-який текст для гравців усередині effect_data має варіанти *_uk / *_en / *_de.
 */
module.exports = [
  {
    code: 'water_leak',
    name: L('Прорив труби', 'Burst pipe', 'Rohrbruch'),
    description: L(
      'Головна труба тріснула, і вода заливає нижній ярус. Сантехніки й інженери-будівельники отримують імунітет у цьому раунді — тільки вони можуть зупинити потоп.',
      'The main pipe has cracked and water is flooding the lower level. Plumbers and civil engineers get immunity this round — only they can stop the flood.',
      'Die Hauptleitung ist geplatzt, Wasser flutet die untere Ebene. Klempner und Bauingenieure sind in dieser Runde immun — nur sie können die Flut stoppen.'
    ),
    rarity: 'uncommon', weight: 7, trigger: 'round_start', effect_type: 'profession_bonus',
    effect_data: { chance: 0.3, profession_codes: ['plumber', 'civil_engineer', 'construction_worker'], bonus: 'immunity', duration_rounds: 1, max_times_per_game: 1 },
  },
  {
    code: 'ventilation_failure',
    name: L('Зупинка вентиляції', 'Ventilation failure', 'Lüftungsausfall'),
    description: L(
      'Вентилятори стали, і повітря важчає з кожною хвилиною. Техніки вентиляції, інженери-механіки й електрики отримують імунітет у цьому раунді.',
      'The fans have stopped and the air gets heavier by the minute. HVAC technicians, mechanical engineers and electricians get immunity this round.',
      'Die Ventilatoren stehen still, die Luft wird mit jeder Minute schwerer. Lüftungstechniker, Maschinenbauingenieure und Elektriker sind in dieser Runde immun.'
    ),
    rarity: 'uncommon', weight: 7, trigger: 'round_start', effect_type: 'profession_bonus',
    effect_data: { chance: 0.3, profession_codes: ['hvac_technician', 'mechanical_engineer', 'electrician'], bonus: 'immunity', duration_rounds: 1, max_times_per_game: 1 },
  },
  {
    code: 'medical_emergency',
    name: L('Невідкладний випадок', 'Medical emergency', 'Medizinischer Notfall'),
    description: L(
      'Хтось упав зі сходів і стікає кров’ю. Усі, хто володіє першою допомогою, накладанням швів чи медичним сортуванням, отримують імунітет у цьому раунді.',
      'Someone fell down the stairs and is bleeding badly. Everyone with first aid, suturing or triage skills gets immunity this round.',
      'Jemand ist die Treppe hinuntergestürzt und blutet stark. Alle mit Erster Hilfe, Wundnaht oder Triage sind in dieser Runde immun.'
    ),
    rarity: 'uncommon', weight: 7, trigger: 'round_start', effect_type: 'skill_bonus',
    effect_data: { chance: 0.25, skill_codes: ['first_aid', 'suturing', 'triage'], bonus: 'immunity', duration_rounds: 1, max_times_per_game: 1 },
  },
  {
    code: 'kitchen_fire',
    name: L('Пожежа на кухні', 'Kitchen fire', 'Küchenbrand'),
    description: L(
      'Олія спалахнула, дим заповнює коридори. Рятувальники й кухарі, які миттю загасили вогонь, отримують імунітет у цьому раунді.',
      'Oil caught fire and smoke is filling the corridors. Firefighters and chefs who put out the blaze in a flash get immunity this round.',
      'Öl hat Feuer gefangen, Rauch füllt die Gänge. Feuerwehrleute und Köche, die den Brand im Nu gelöscht haben, sind in dieser Runde immun.'
    ),
    rarity: 'uncommon', weight: 6, trigger: 'round_start', effect_type: 'profession_bonus',
    effect_data: { chance: 0.2, profession_codes: ['firefighter', 'chef'], bonus: 'immunity', duration_rounds: 1, max_times_per_game: 1 },
  },
  {
    code: 'rat_infestation',
    name: L('Навала щурів', 'Rat infestation', 'Rattenplage'),
    description: L(
      'Щури прогризли мішки з крупою й покусали сплячого. Стан здоров’я випадкового гравця погіршується.',
      'Rats chewed through the grain sacks and bit someone in their sleep. A random player’s health gets worse.',
      'Ratten haben die Getreidesäcke angenagt und einen Schlafenden gebissen. Der Gesundheitszustand eines zufälligen Spielers verschlechtert sich.'
    ),
    rarity: 'common', weight: 8, trigger: 'round_end', effect_type: 'health_change',
    effect_data: {
      chance: 0.25, target: 'random_active_player', change: 'worsen', steps: 1, max_times_per_game: 2,
      announcement_uk: 'Вас укусив щур. Рана запалилася.',
      announcement_en: 'You were bitten by a rat. The wound is inflamed.',
      announcement_de: 'Eine Ratte hat dich gebissen. Die Wunde hat sich entzündet.',
    },
  },
  {
    code: 'power_outage',
    name: L('Знеструмлення', 'Power outage', 'Stromausfall'),
    description: L(
      'Світло згасло прямо перед голосуванням. На роздуми — удвічі менше часу, голосувати доведеться при ліхтариках.',
      'The lights went out right before the vote. Half the usual time to think — you’ll be voting by torchlight.',
      'Das Licht ist kurz vor der Abstimmung ausgefallen. Nur die halbe Bedenkzeit — abgestimmt wird im Taschenlampenschein.'
    ),
    rarity: 'common', weight: 8, trigger: 'vote_start', effect_type: 'timer_modifier',
    effect_data: { chance: 0.2, phase: 'voting', multiplier: 0.5, min_seconds: 15, duration_votes: 1 },
  },
  {
    code: 'generator_overload',
    name: L('Перевантаження генератора', 'Generator overload', 'Generatorüberlastung'),
    description: L(
      'Генератор працює на межі, лампи блимають, кожну розмову доводиться скорочувати. Час обговорення в цьому раунді зменшено на третину.',
      'The generator is running at its limit, lamps flicker and every conversation has to be cut short. Discussion time this round is reduced by a third.',
      'Der Generator läuft am Limit, die Lampen flackern, jedes Gespräch muss kürzer werden. Die Diskussionszeit dieser Runde wird um ein Drittel verkürzt.'
    ),
    rarity: 'common', weight: 7, trigger: 'round_start', effect_type: 'timer_modifier',
    effect_data: { chance: 0.25, phase: 'discussion', multiplier: 0.67, min_seconds: 30, duration_rounds: 1 },
  },
  {
    code: 'greenhouse_harvest',
    name: L('Урожай у теплиці', 'Greenhouse harvest', 'Gewächshausernte'),
    description: L(
      'Гідропонна теплиця нарешті дала перший щедрий урожай. Їжі вистачить ще на одну людину — у бункері з’являється додаткове місце.',
      'The hydroponic greenhouse finally produced its first generous harvest. There’s food for one more person — the bunker gains an extra place.',
      'Das Hydrokultur-Gewächshaus hat endlich eine erste reiche Ernte gebracht. Es reicht für eine weitere Person — der Bunker bekommt einen zusätzlichen Platz.'
    ),
    rarity: 'rare', weight: 4, trigger: 'round_end', effect_type: 'capacity_change',
    effect_data: { chance: 0.12, delta: 1, max_times_per_game: 1 },
  },
  {
    code: 'airlock_breach',
    name: L('Розгерметизація шлюзу', 'Airlock breach', 'Schleusenleck'),
    description: L(
      'Ущільнювач шлюзу тріснув, і одна із секцій бункера стала непридатною для життя. Місць стало на одне менше.',
      'The airlock seal cracked and one section of the bunker is no longer habitable. There is now one place fewer.',
      'Die Schleusendichtung ist gerissen, ein Abschnitt des Bunkers ist unbewohnbar. Es gibt jetzt einen Platz weniger.'
    ),
    rarity: 'rare', weight: 4, trigger: 'random', effect_type: 'capacity_change',
    effect_data: { chance: 0.1, delta: -1, min_capacity: 2, max_times_per_game: 1 },
  },
  {
    code: 'stranger_at_the_door',
    name: L('Незнайомець біля дверей', 'Stranger at the door', 'Fremder vor der Tür'),
    description: L(
      'Хтось стукає в гермодвері. Незнайомець не проситься всередину — лише залишає пакунок і зникає. Випадковий гравець отримує нову картку дій.',
      'Someone is knocking on the blast door. The stranger doesn’t ask to come in — just leaves a package and vanishes. A random player receives a new action card.',
      'Jemand klopft an die Schleusentür. Der Fremde will nicht herein — er lässt nur ein Paket da und verschwindet. Ein zufälliger Spieler erhält eine neue Aktionskarte.'
    ),
    rarity: 'uncommon', weight: 6, trigger: 'round_start', effect_type: 'grant_action_card',
    effect_data: { chance: 0.2, count: 1, recipient: 'random_active_player', max_times_per_game: 2 },
  },
  {
    code: 'recount_demand',
    name: L('Вимога перерахунку', 'Recount demand', 'Forderung nach Neuauszählung'),
    description: L(
      'Хтось помітив, що бюлетенів більше, ніж мешканців. Голосування анульовано — проголосуйте ще раз.',
      'Someone noticed there are more ballots than residents. The vote is void — vote again.',
      'Jemand hat bemerkt, dass es mehr Stimmzettel als Bewohner gibt. Die Abstimmung ist ungültig — stimmt erneut ab.'
    ),
    rarity: 'rare', weight: 4, trigger: 'vote_end', effect_type: 'revote',
    effect_data: { chance: 0.08, keep_action_effects: true, max_times_per_game: 1 },
  },
  {
    code: 'night_alarm',
    name: L('Нічна тривога', 'Night alarm', 'Nächtlicher Alarm'),
    description: L(
      'О третій ночі завила сирена. У паніці кожен показав, чого боїться насправді: усі гравці відкривають свої фобії.',
      'At three in the morning the siren went off. In the panic everyone showed what they truly fear: all players reveal their phobias.',
      'Um drei Uhr nachts heulte die Sirene. In der Panik zeigte jeder, wovor er wirklich Angst hat: Alle Spieler decken ihre Phobien auf.'
    ),
    rarity: 'uncommon', weight: 5, trigger: 'random', effect_type: 'reveal_attribute_all',
    effect_data: { chance: 0.12, attribute: 'phobia', max_times_per_game: 1 },
  },
  {
    code: 'quarantine_order',
    name: L('Карантинний наказ', 'Quarantine order', 'Quarantäneanordnung'),
    description: L(
      'У бункері кашель і жар. Поки медики розбираються, їхнє слово важить більше: лікарі, медсестри й епідеміологи отримують додатковий голос.',
      'There’s coughing and fever in the bunker. While the medics sort it out, their word carries more weight: doctors, nurses and epidemiologists get an extra vote.',
      'Im Bunker wird gehustet und gefiebert. Solange die Mediziner sich darum kümmern, zählt ihr Wort mehr: Ärzte, Pflegekräfte und Epidemiologen erhalten eine zusätzliche Stimme.'
    ),
    rarity: 'uncommon', weight: 5, trigger: 'vote_start', effect_type: 'extra_vote',
    effect_data: { chance: 0.15, selection: 'profession', profession_codes: ['general_practitioner', 'nurse', 'epidemiologist', 'paramedic'], extra_weight: 1, duration_votes: 1, max_times_per_game: 1 },
  },
  {
    code: 'tremor_mixup',
    name: L('Підземний поштовх', 'Underground tremor', 'Erdstoß'),
    description: L(
      'Бункер трусонуло, полиці попадали, речі перемішалися. Двоє випадкових гравців обмінюються особистими речами.',
      'The bunker shook, shelves toppled and belongings got mixed up. Two random players swap personal items.',
      'Der Bunker hat gebebt, Regale sind umgekippt, die Sachen durcheinandergeraten. Zwei zufällige Spieler tauschen ihre persönlichen Gegenstände.'
    ),
    rarity: 'common', weight: 7, trigger: 'random', effect_type: 'shuffle_attribute',
    effect_data: { chance: 0.15, attribute: 'personal_item', players: 2, mode: 'swap', max_times_per_game: 2 },
  },
  {
    code: 'youth_council',
    name: L('Голос молоді', 'Voice of the youth', 'Stimme der Jugend'),
    description: L(
      'Мешканці вирішили, що майбутнє — за молодими. Наймолодший активний гравець отримує додатковий голос у цьому голосуванні.',
      'The residents decided the future belongs to the young. The youngest active player gets an extra vote in this vote.',
      'Die Bewohner haben beschlossen, dass die Zukunft der Jugend gehört. Der jüngste aktive Spieler erhält in dieser Abstimmung eine zusätzliche Stimme.'
    ),
    rarity: 'uncommon', weight: 6, trigger: 'vote_start', effect_type: 'extra_vote',
    effect_data: { chance: 0.2, selection: 'youngest_active', extra_weight: 1, duration_votes: 1, max_times_per_game: 1 },
  },
];

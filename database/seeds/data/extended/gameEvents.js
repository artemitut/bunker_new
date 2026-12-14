'use strict';

const { L } = require('../localized');

/**
 * Розширений набір випадкових подій між раундами та особливих сценаріїв (15).
 * event_type: between_rounds | special_scenario | crisis | opportunity
 * Будь-який текст для гравців усередині effect_data має варіанти *_uk / *_en / *_de.
 */
module.exports = [
  {
    code: 'confession_night',
    name: L('Ніч відвертості', 'Night of confessions', 'Nacht der Geständnisse'),
    description: L(
      'Свічка, тиша й чесні розмови до світанку. Усі гравці відкривають свою рису характеру.',
      'A candle, silence and honest talk until dawn. All players reveal their character trait.',
      'Eine Kerze, Stille und ehrliche Gespräche bis zum Morgengrauen. Alle Spieler decken ihren Charakterzug auf.'
    ),
    rarity: 'common', weight: 8, event_type: 'between_rounds', effect_type: 'reveal_attribute_all',
    effect_data: { attribute: 'trait' },
  },
  {
    code: 'inventory_check',
    name: L('Інвентаризація', 'Inventory check', 'Inventur'),
    description: L(
      'Хтось украв пайок, і всі речі перевіряють. Кожен гравець відкриває свою особисту річ.',
      'A ration has been stolen, so everyone’s belongings are checked. Every player reveals their personal item.',
      'Eine Ration wurde gestohlen, also werden alle Sachen kontrolliert. Jeder Spieler deckt seinen persönlichen Gegenstand auf.'
    ),
    rarity: 'common', weight: 8, event_type: 'between_rounds', effect_type: 'reveal_attribute_all',
    effect_data: { attribute: 'personal_item' },
  },
  {
    code: 'skill_mixup',
    name: L('Переплутані посвідчення', 'Mixed-up certificates', 'Vertauschte Zeugnisse'),
    description: L(
      'Сертифікати з особових справ випали з теки й повернулися не туди. Двоє випадкових гравців обмінюються навичками.',
      'Certificates fell out of the personnel folder and went back in the wrong place. Two random players swap skills.',
      'Zeugnisse sind aus der Personalmappe gefallen und falsch einsortiert worden. Zwei zufällige Spieler tauschen ihre Fähigkeiten.'
    ),
    rarity: 'uncommon', weight: 6, event_type: 'between_rounds', effect_type: 'shuffle_attribute',
    effect_data: { attribute: 'skill', players: 2, mode: 'swap' },
  },
  {
    code: 'storyteller_night',
    name: L('Вечір історій', 'Storytelling night', 'Geschichtenabend'),
    description: L(
      'Замість сварок — історії біля «вогнища» з настільної лампи. Обговорення наступного раунду триває на хвилину довше.',
      'Instead of quarrels — stories around a “campfire” made from a desk lamp. Next round’s discussion lasts a minute longer.',
      'Statt Streit gibt es Geschichten am „Lagerfeuer“ aus einer Schreibtischlampe. Die Diskussion der nächsten Runde dauert eine Minute länger.'
    ),
    rarity: 'common', weight: 7, event_type: 'between_rounds', effect_type: 'timer_modifier',
    effect_data: { phase: 'discussion', add_seconds: 60, duration_rounds: 1 },
  },
  {
    code: 'rumor_mill',
    name: L('Плітки в коридорі', 'Corridor rumours', 'Flurgeflüster'),
    description: L(
      'Хтось шепоче, що один із вас приховує щось важливе про своє здоров’я. Правда це чи ні — вирішувати вам.',
      'Someone is whispering that one of you is hiding something important about their health. Whether it’s true is up to you to decide.',
      'Jemand flüstert, dass einer von euch etwas Wichtiges über seine Gesundheit verschweigt. Ob das stimmt, müsst ihr selbst herausfinden.'
    ),
    rarity: 'common', weight: 7, event_type: 'between_rounds', effect_type: 'announcement',
    effect_data: {
      hint_source: 'random_hidden_attribute',
      attribute: 'health',
      message_uk: 'Чутки кажуть: хтось серед вас бреше про своє здоров’я.',
      message_en: 'Rumour has it: someone among you is lying about their health.',
      message_de: 'Gerüchten zufolge lügt jemand unter euch über seine Gesundheit.',
    },
  },
  {
    code: 'lightning_round',
    name: L('Блискавичний раунд', 'Lightning round', 'Blitzrunde'),
    description: L(
      'Запаси повітря обмежені, тож говорити треба коротко. Час обговорення й голосування в наступному раунді скорочено вдвічі.',
      'Air supplies are limited, so talk must be brief. Discussion and voting time in the next round are cut in half.',
      'Die Luftvorräte sind knapp, also fasst euch kurz. Diskussions- und Abstimmungszeit der nächsten Runde werden halbiert.'
    ),
    rarity: 'uncommon', weight: 6, event_type: 'special_scenario', effect_type: 'timer_modifier',
    effect_data: { phase: 'all', multiplier: 0.5, min_seconds: 15, duration_rounds: 1 },
  },
  {
    code: 'lost_ballots',
    name: L('Зниклі бюлетені', 'Lost ballots', 'Verschwundene Stimmzettel'),
    description: L(
      'Скриньку з голосами хтось перекинув у темряві. Результат голосування скасовано — переголосування за новими правилами: картки дій минулого голосування не діють.',
      'Someone knocked over the ballot box in the dark. The result is cancelled — a revote is held, and action cards from the previous vote no longer apply.',
      'Jemand hat im Dunkeln die Wahlurne umgestoßen. Das Ergebnis ist ungültig — es wird neu abgestimmt, Aktionskarten der vorigen Abstimmung gelten nicht mehr.'
    ),
    rarity: 'rare', weight: 4, event_type: 'special_scenario', effect_type: 'revote',
    effect_data: { keep_action_effects: false, applies_to: 'next_vote' },
  },
  {
    code: 'heroic_sacrifice',
    name: L('Героїчна жертва', 'Heroic sacrifice', 'Heldenhaftes Opfer'),
    description: L(
      'Назовні треба полагодити антену, і повернутися звідти не вийде. Хто зголоситься, покине бункер, але обере одного гравця, який отримає імунітет у наступному голосуванні.',
      'The antenna outside must be repaired, and there’s no coming back. Whoever volunteers leaves the bunker but chooses one player to receive immunity in the next vote.',
      'Draußen muss die Antenne repariert werden, und zurück kommt man nicht. Wer sich meldet, verlässt den Bunker, wählt aber einen Spieler, der bei der nächsten Abstimmung immun ist.'
    ),
    rarity: 'rare', weight: 3, event_type: 'special_scenario', effect_type: 'voluntary_exit',
    effect_data: {
      decision_seconds: 30,
      reward: 'grant_immunity_to_chosen',
      reward_duration_votes: 1,
      prompt_uk: 'Вийти назовні й полагодити антену заради інших?',
      prompt_en: 'Go outside and repair the antenna for the sake of the others?',
      prompt_de: 'Hinausgehen und die Antenne für die anderen reparieren?',
    },
  },
  {
    code: 'skill_exam',
    name: L('Іспит на виживання', 'Survival exam', 'Überlebensprüfung'),
    description: L(
      'Катастрофа диктує свої правила. Гравці, чиї навички потрібні саме під час цієї катастрофи, отримують імунітет у наступному голосуванні.',
      'The disaster sets its own rules. Players whose skills are needed for this particular disaster get immunity in the next vote.',
      'Die Katastrophe macht ihre eigenen Regeln. Spieler, deren Fähigkeiten genau bei dieser Katastrophe gebraucht werden, sind bei der nächsten Abstimmung immun.'
    ),
    rarity: 'uncommon', weight: 5, event_type: 'special_scenario', effect_type: 'skill_bonus',
    effect_data: { skill_source: 'disaster_required_skills', bonus: 'immunity', duration_votes: 1, revealed_only: true },
  },
  {
    code: 'food_poisoning',
    name: L('Харчове отруєння', 'Food poisoning', 'Lebensmittelvergiftung'),
    description: L(
      'Банка тушонки виявилася здутою, але двоє все одно її з’їли. Стан здоров’я двох випадкових гравців погіршується.',
      'A tin of stew was bulging, but two people ate it anyway. The health of two random players gets worse.',
      'Eine Fleischdose war aufgebläht, doch zwei haben sie trotzdem gegessen. Der Gesundheitszustand zweier zufälliger Spieler verschlechtert sich.'
    ),
    rarity: 'uncommon', weight: 6, event_type: 'crisis', effect_type: 'health_change',
    effect_data: {
      target: 'random_active_player', count: 2, change: 'worsen', steps: 1,
      announcement_uk: 'Вас нудить, крутить живіт. Здається, це була погана ідея.',
      announcement_en: 'You feel sick and your stomach is churning. That was a bad idea, it seems.',
      announcement_de: 'Dir ist übel, der Magen rebelliert. Das war wohl keine gute Idee.',
    },
  },
  {
    code: 'contagion_spread',
    name: L('Спалах інфекції', 'Contagion spreads', 'Ansteckung breitet sich aus'),
    description: L(
      'Якщо в бункері є хтось із заразною хворобою, вона перекидається на ще одного випадкового гравця. Час з’ясувати, хто приніс інфекцію.',
      'If anyone in the bunker has a contagious disease, it spreads to one more random player. Time to find out who brought the infection in.',
      'Hat jemand im Bunker eine ansteckende Krankheit, überträgt sie sich auf einen weiteren zufälligen Spieler. Zeit herauszufinden, wer die Infektion eingeschleppt hat.'
    ),
    rarity: 'uncommon', weight: 5, event_type: 'crisis', effect_type: 'health_change',
    effect_data: {
      target: 'random_active_player', count: 1, change: 'infect', requires_contagious_carrier: true,
      announcement_uk: 'У вас піднялася температура. Схоже, ви заразилися від когось у бункері.',
      announcement_en: 'You’re running a fever. It looks like you caught something from someone in the bunker.',
      announcement_de: 'Du hast Fieber bekommen. Offenbar hast du dich bei jemandem im Bunker angesteckt.',
    },
  },
  {
    code: 'oxygen_shortage',
    name: L('Нестача кисню', 'Oxygen shortage', 'Sauerstoffmangel'),
    description: L(
      'Регенератори кисню не справляються. Цього разу бункер покинуть двоє — інакше задихнуться всі.',
      'The oxygen regenerators can’t keep up. This time two people must leave the bunker — or everyone suffocates.',
      'Die Sauerstoffregeneratoren schaffen es nicht mehr. Diesmal müssen zwei den Bunker verlassen — sonst ersticken alle.'
    ),
    rarity: 'rare', weight: 3, event_type: 'crisis', effect_type: 'double_elimination',
    effect_data: { eliminations: 2, applies_to: 'next_vote', min_remaining_rounds: 2 },
  },
  {
    code: 'miracle_cure',
    name: L('Диво-ліки', 'Miracle cure', 'Wundermittel'),
    description: L(
      'У старій аптечці знайшли ампули з рідкісним препаратом. Гравець із найважчим відкритим станом здоров’я стає здоровим.',
      'Vials of a rare drug were found in an old medical kit. The player with the most serious revealed health condition becomes healthy.',
      'In einem alten Medizinkasten wurden Ampullen eines seltenen Medikaments gefunden. Der Spieler mit dem schwersten aufgedeckten Gesundheitszustand wird gesund.'
    ),
    rarity: 'rare', weight: 4, event_type: 'opportunity', effect_type: 'health_change',
    effect_data: {
      target: 'most_severe_revealed', count: 1, change: 'heal', set_severity: 'healthy',
      announcement_uk: 'Ліки подіяли! Ви почуваєтеся краще, ніж будь-коли.',
      announcement_en: 'The medicine worked! You feel better than ever.',
      announcement_de: 'Das Medikament wirkt! Du fühlst dich besser als je zuvor.',
    },
  },
  {
    code: 'trader_caravan',
    name: L('Караван торговців', 'Trader caravan', 'Händlerkarawane'),
    description: L(
      'До входу підійшли мандрівні торговці й виміняли кілька дрібниць на консерви. Кожен активний гравець отримує нову картку дій.',
      'Travelling traders came to the entrance and swapped a few trinkets for canned food. Every active player receives a new action card.',
      'Fahrende Händler kamen an den Eingang und tauschten ein paar Kleinigkeiten gegen Konserven. Jeder aktive Spieler erhält eine neue Aktionskarte.'
    ),
    rarity: 'epic', weight: 2, event_type: 'opportunity', effect_type: 'grant_action_card',
    effect_data: { count: 1, recipient: 'all_active_players' },
  },
  {
    code: 'amnesty',
    name: L('Амністія', 'Amnesty', 'Amnestie'),
    description: L(
      'Мешканці втомилися виганяти своїх. Наступне голосування відбудеться, але ніхто не покине бункер — проте й місць не додасться.',
      'The residents are tired of casting out their own. The next vote takes place, but nobody leaves the bunker — and no places are added either.',
      'Die Bewohner sind es leid, ihre eigenen Leute hinauszuwerfen. Die nächste Abstimmung findet statt, doch niemand verlässt den Bunker — es kommen aber auch keine Plätze hinzu.'
    ),
    rarity: 'rare', weight: 3, event_type: 'opportunity', effect_type: 'cancel_elimination',
    effect_data: { applies_to: 'next_vote', max_times_per_game: 1 },
  },
];

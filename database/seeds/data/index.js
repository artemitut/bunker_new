'use strict';

const extended = require('./extended');

/**
 * Реєстр початкових даних: модель → записи.
 * Кожен довідник = базовий набір Stage 1 + розширений пакет extended-seeds (./extended).
 * Коди двох наборів не перетинаються; сидер вставляє лише відсутні за `code` записи.
 * minCount — мінімальна очікувана кількість записів (перевіряє `npm run check:seeds`).
 */
module.exports = {
  dictionaries: [
    { model: 'Profession', label: 'professions', minCount: 70, records: [...require('./professions'), ...extended.professions] },
    { model: 'Biology', label: 'biologies', minCount: 70, records: [...require('./biologies'), ...extended.biologies] },
    { model: 'HealthCondition', label: 'health_conditions', minCount: 70, records: [...require('./healthConditions'), ...extended.healthConditions] },
    { model: 'Hobby', label: 'hobbies', minCount: 70, records: [...require('./hobbies'), ...extended.hobbies] },
    { model: 'Skill', label: 'skills', minCount: 70, records: [...require('./skills'), ...extended.skills] },
    { model: 'Trait', label: 'traits', minCount: 70, records: [...require('./traits'), ...extended.traits] },
    { model: 'Phobia', label: 'phobias', minCount: 70, records: [...require('./phobias'), ...extended.phobias] },
    { model: 'PersonalItem', label: 'personal_items', minCount: 70, records: [...require('./personalItems'), ...extended.personalItems] },
    { model: 'ActionCard', label: 'action_cards', minCount: 27, records: [...require('./actionCards'), ...extended.actionCards] },
    { model: 'Disaster', label: 'disasters', minCount: 20, records: [...require('./disasters'), ...extended.disasters] },
    { model: 'BunkerEvent', label: 'bunker_events', minCount: 20, records: [...require('./bunkerEvents'), ...extended.bunkerEvents] },
    { model: 'GameEvent', label: 'game_events', minCount: 19, records: [...require('./gameEvents'), ...extended.gameEvents] },
  ],
  settings: require('./gameSettings'),
};

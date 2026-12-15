'use strict';

/**
 * Аудит подій (v5).
 *
 * Ігрова подія «Нестача кисню» (oxygen_shortage) повністю дублювала «Ресурсну кризу» (resource_crisis):
 * той самий effect_type double_elimination з тими самими параметрами. Її прибрано із сідів і видаляємо
 * з наявних БД. Посилання game_rounds.event_id на неї стають NULL (ON DELETE SET NULL), а знімок події
 * лишається в game_rounds.event_snapshot, тож історія зіграних партій не втрачається.
 *
 * Решта подій лишаються: усі їхні effect_type мають робочі обробники, а дані (коди професій і навичок)
 * звірено з довідниками. У новій БД міграція виконується до сидера й нічого не змінює.
 */

const REMOVED = {
  code: 'oxygen_shortage',
  name_uk: 'Нестача кисню',
  name_en: 'Oxygen shortage',
  name_de: 'Sauerstoffmangel',
  description_uk: 'Регенератори кисню не справляються. Цього разу бункер покинуть двоє — інакше задихнуться всі.',
  description_en: 'The oxygen regenerators can’t keep up. This time two people must leave the bunker — or everyone suffocates.',
  description_de: 'Die Sauerstoffregeneratoren schaffen es nicht mehr. Diesmal müssen zwei den Bunker verlassen — sonst ersticken alle.',
  rarity: 'rare',
  weight: 3,
  event_type: 'crisis',
  effect_type: 'double_elimination',
  effect_data: { eliminations: 2, applies_to: 'next_vote', min_remaining_rounds: 2 },
};

module.exports = {
  REMOVED_GAME_EVENT_CODES: [REMOVED.code],

  async up({ context: { queryInterface } }) {
    await queryInterface.sequelize.query('DELETE FROM game_events WHERE code = :code', {
      replacements: { code: REMOVED.code },
    });
  },

  async down({ context: { queryInterface } }) {
    await queryInterface.sequelize.query(
      `INSERT INTO game_events
         (code, name_uk, name_en, name_de, description_uk, description_en, description_de,
          rarity, weight, is_active, extra_data, event_type, effect_type, effect_data, created_at, updated_at)
       SELECT :code, :name_uk, :name_en, :name_de, :description_uk, :description_en, :description_de,
              :rarity, :weight, TRUE, '{}'::jsonb, :event_type, :effect_type, CAST(:effect_data AS jsonb),
              CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        WHERE NOT EXISTS (SELECT 1 FROM game_events WHERE code = :code)`,
      { replacements: { ...REMOVED, effect_data: JSON.stringify(REMOVED.effect_data) } }
    );
  },
};

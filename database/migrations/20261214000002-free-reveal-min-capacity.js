'use strict';

/**
 * Правила, що змінилися разом із вільним порядком розкриття та новою місткістю бункера.
 *
 * 1. Мінімальна місткість бункера — 2 місця.
 * Події capacity_change у вже заповнених БД могли мати effect_data.min_capacity = 1 (сидер не перезаписує
 * наявні записи, щоб зберегти правки адміністратора), тож піднімаємо мінімум до 2.
 * 2. Опис налаштування attribute_reveal_order: порядок тепер лише підказка (професія більше не обов'язково перша).
 *    Опис оновлюється, лише якщо він досі стандартний, тобто адміністратор його не змінював.
 * У новій БД міграція виконується до сидера й нічого не змінює.
 */

const OLD_ORDER_DESCRIPTION = {
  uk: 'Порядок розкриття характеристик по раундах. Першою завжди йде професія.',
  en: 'Order in which attributes are revealed across rounds. Profession always comes first.',
  de: 'Reihenfolge, in der Eigenschaften über die Runden aufgedeckt werden. Der Beruf kommt immer zuerst.',
};
const NEW_ORDER_DESCRIPTION = {
  uk: 'Рекомендований порядок характеристик: підказка в інтерфейсі й порядок автоматичного розкриття, якщо гравець не встиг. Гравці можуть відкривати будь-яку закриту характеристику.',
  en: 'Suggested attribute order: a hint in the interface and the order of automatic reveals when a player runs out of time. Players may reveal any hidden attribute.',
  de: 'Empfohlene Reihenfolge der Eigenschaften: Hinweis in der Oberfläche und Reihenfolge der automatischen Aufdeckung, wenn die Zeit abläuft. Du kannst jede verdeckte Eigenschaft aufdecken.',
};

async function replaceOrderDescription(queryInterface, from, to) {
  for (const locale of ['uk', 'en', 'de']) {
    await queryInterface.sequelize.query(
      `UPDATE game_settings SET description_${locale} = :to, updated_at = CURRENT_TIMESTAMP
        WHERE key = 'attribute_reveal_order' AND description_${locale} = :from`,
      { replacements: { from: from[locale], to: to[locale] } }
    );
  }
}

const TABLE = 'bunker_events';

module.exports = {
  async up({ context: { queryInterface } }) {
    await queryInterface.sequelize.query(
      `UPDATE ${TABLE}
          SET effect_data = jsonb_set(effect_data::jsonb, '{min_capacity}', '2'::jsonb),
              updated_at = CURRENT_TIMESTAMP
        WHERE effect_type = 'capacity_change'
          AND effect_data::jsonb ->> 'min_capacity' IS NOT NULL
          AND (effect_data::jsonb ->> 'min_capacity')::numeric < 2`
    );
    await replaceOrderDescription(queryInterface, OLD_ORDER_DESCRIPTION, NEW_ORDER_DESCRIPTION);
  },

  async down({ context: { queryInterface } }) {
    await queryInterface.sequelize.query(
      `UPDATE ${TABLE}
          SET effect_data = jsonb_set(effect_data::jsonb, '{min_capacity}', '1'::jsonb),
              updated_at = CURRENT_TIMESTAMP
        WHERE effect_type = 'capacity_change'
          AND effect_data::jsonb ->> 'min_capacity' IS NOT NULL
          AND (effect_data::jsonb ->> 'min_capacity')::numeric = 2`
    );
    await replaceOrderDescription(queryInterface, NEW_ORDER_DESCRIPTION, OLD_ORDER_DESCRIPTION);
  },
};

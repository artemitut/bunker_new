'use strict';

const { L } = require('./localized');

/**
 * bunker_capacity — частка гравців, які поміщаються в бункер (0.10–0.90).
 * required_skills — коди навичок із довідника skills, особливо цінні під час цієї катастрофи.
 */
module.exports = [
  {
    code: 'nuclear_war',
    name: L('Ядерна війна', 'Nuclear war', 'Atomkrieg'),
    description: L(
      'Світові держави обмінялися ядерними ударами. Поверхня заражена радіацією, міста зруйновані, на небі — ядерна зима.',
      'World powers have exchanged nuclear strikes. The surface is contaminated with radiation, cities lie in ruins and a nuclear winter darkens the sky.',
      'Die Weltmächte haben Atomschläge ausgetauscht. Die Oberfläche ist verstrahlt, die Städte liegen in Trümmern, ein nuklearer Winter verdunkelt den Himmel.'
    ),
    rarity: 'common', weight: 10, category: 'military', bunker_capacity: 0.5, duration_months: 36,
    required_skills: ['first_aid', 'water_purification', 'radio_communication', 'machinery_repair'],
  },
  {
    code: 'global_pandemic',
    name: L('Глобальна пандемія', 'Global pandemic', 'Globale Pandemie'),
    description: L(
      'Невідомий вірус із високою смертністю поширився планетою за кілька тижнів. Вакцини немає, лікарні не працюють.',
      'An unknown virus with high mortality spread across the planet within weeks. There is no vaccine and hospitals have collapsed.',
      'Ein unbekanntes Virus mit hoher Sterblichkeit hat sich binnen Wochen über den Planeten verbreitet. Es gibt keinen Impfstoff, die Krankenhäuser sind zusammengebrochen.'
    ),
    rarity: 'common', weight: 10, category: 'biological', bunker_capacity: 0.5, duration_months: 18,
    required_skills: ['first_aid', 'lab_chemistry', 'psychological_support', 'food_preservation'],
  },
  {
    code: 'asteroid_impact',
    name: L('Падіння астероїда', 'Asteroid impact', 'Asteroideneinschlag'),
    description: L(
      'Астероїд діаметром кілька кілометрів упав в океан. Цунамі, пожежі й пил у атмосфері на роки закрили сонце.',
      'An asteroid several kilometres wide struck the ocean. Tsunamis, wildfires and dust in the atmosphere have blocked the sun for years.',
      'Ein mehrere Kilometer großer Asteroid ist in den Ozean gestürzt. Tsunamis, Brände und Staub in der Atmosphäre verdecken die Sonne auf Jahre.'
    ),
    rarity: 'uncommon', weight: 7, category: 'cosmic', bunker_capacity: 0.4, duration_months: 60,
    required_skills: ['food_preservation', 'machinery_repair', 'electronics_repair', 'leadership'],
  },
  {
    code: 'supervolcano_eruption',
    name: L('Виверження супервулкана', 'Supervolcano eruption', 'Supervulkanausbruch'),
    description: L(
      'Прокинувся супервулкан. Попіл накрив континент, урожаї загинули, повітря отруєне сірчаними газами.',
      'A supervolcano has awakened. Ash covers the continent, harvests have died and the air is poisoned with sulphur gases.',
      'Ein Supervulkan ist erwacht. Asche bedeckt den Kontinent, die Ernten sind vernichtet und die Luft ist mit Schwefelgasen vergiftet.'
    ),
    rarity: 'uncommon', weight: 8, category: 'natural', bunker_capacity: 0.5, duration_months: 24,
    required_skills: ['water_purification', 'foraging', 'carpentry', 'first_aid'],
  },
  {
    code: 'new_ice_age',
    name: L('Новий льодовиковий період', 'New ice age', 'Neue Eiszeit'),
    description: L(
      'Зупинка океанічних течій спричинила різке похолодання. Температура на поверхні опускається до −60 °C.',
      'The collapse of ocean currents triggered a sudden cooling. Surface temperatures drop to −60 °C.',
      'Der Zusammenbruch der Meeresströmungen hat eine plötzliche Abkühlung ausgelöst. Die Temperaturen an der Oberfläche fallen auf −60 °C.'
    ),
    rarity: 'rare', weight: 5, category: 'climate', bunker_capacity: 0.4, duration_months: 120,
    required_skills: ['machinery_repair', 'sewing', 'tracking', 'cooking_from_scratch'],
  },
];

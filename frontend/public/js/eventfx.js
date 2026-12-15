/* global window, document */
/**
 * Візуальна реакція на ігрові події (window.eventFx).
 *
 * kindOf(entry) зводить подію (game:event) до одного з видів ефекту, а 3D-сцена (js/scene3d.js) і 2D-режим
 * відтворюють його по-своєму:
 *   blackout — мерехтіння й провали світла (генератор, знеструмлення);
 *   alarm    — червона тривога (розгерметизація, криза, нічна сирена);
 *   water    — бризки води (прорив труби);
 *   fire     — дим і помаранчеві відблиски (пожежа);
 *   steam    — сірий туман (зупинка вентиляції);
 *   sick     — зеленуватий отруйний туман (хвороби, медогляд, карантин);
 *   quake    — струс і пил зі стелі (поштовх);
 *   good     — тепле світло з тунелю (знахідки, припаси, амністія);
 *   radio    — синє мерехтіння індикаторів (сигнали, голосування).
 * 2D-ефект (play2d) показується, коли 3D-фон вимкнено або не підтримується.
 */
(function attachEventFx(global) {
  'use strict';

  const KINDS = ['blackout', 'alarm', 'water', 'fire', 'steam', 'sick', 'quake', 'good', 'radio'];

  const BY_CODE = Object.freeze({
    generator_failure: 'blackout',
    power_outage: 'blackout',
    generator_overload: 'blackout',
    ventilation_failure: 'steam',
    water_leak: 'water',
    kitchen_fire: 'fire',
    airlock_breach: 'alarm',
    night_alarm: 'alarm',
    spoiled_supplies: 'alarm',
    resource_crisis: 'alarm',
    lightning_round: 'blackout',
    tremor_mixup: 'quake',
    rat_infestation: 'sick',
    food_poisoning: 'sick',
    contagion_spread: 'sick',
    medical_checkup: 'sick',
    medical_emergency: 'sick',
    quarantine_order: 'sick',
    hidden_storage: 'good',
    greenhouse_harvest: 'good',
    supply_drop: 'good',
    trader_caravan: 'good',
    stranger_at_the_door: 'good',
    miracle_cure: 'good',
    amnesty: 'good',
    storyteller_night: 'good',
    radio_signal: 'radio',
    recount_demand: 'radio',
    lost_ballots: 'blackout',
    rumor_mill: 'radio',
    elder_council: 'radio',
    youth_council: 'radio',
  });

  const BY_EFFECT = Object.freeze({
    health_change: 'sick',
    reveal_attribute_all: 'alarm',
    timer_modifier: 'blackout',
    grant_action_card: 'good',
    double_elimination: 'alarm',
    cancel_elimination: 'good',
    extra_vote: 'radio',
    revote: 'radio',
    shuffle_attribute: 'quake',
    voluntary_exit: 'alarm',
    announcement: 'radio',
    profession_bonus: 'good',
    skill_bonus: 'good',
  });

  /** Вид ефекту для запису події з game:event ({ event: { code, effect_type }, outcome }). */
  function kindOf(entry) {
    const event = (entry && (entry.event || entry)) || {};
    if (BY_CODE[event.code]) return BY_CODE[event.code];
    if (event.effect_type === 'capacity_change') {
      const outcome = (entry && entry.outcome) || {};
      const previous = Number(outcome.previous);
      const next = Number(outcome.capacity);
      if (Number.isFinite(previous) && Number.isFinite(next)) return next >= previous ? 'good' : 'alarm';
      return Number((event.effect_data || {}).delta) > 0 ? 'good' : 'alarm';
    }
    return BY_EFFECT[event.effect_type] || 'radio';
  }

  const DURATION_MS = { blackout: 1700, alarm: 2800, water: 2500, fire: 3100, steam: 3100, sick: 2700, quake: 900, good: 2300, radio: 2300 };

  /** Короткий ефект поверх інтерфейсу (без WebGL). */
  function play2d(kind) {
    if (!KINDS.includes(kind) || !document.body) return;
    const cssKind = kind === 'steam' ? 'smoke' : kind === 'fire' ? 'smoke' : kind === 'radio' ? 'good' : kind === 'quake' ? 'shake' : kind;
    const layer = document.createElement('div');
    layer.className = `event-fx event-fx--${cssKind}`;
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
    if (kind === 'quake' || kind === 'alarm') {
      document.body.classList.add('is-event-shake');
      global.setTimeout(() => document.body.classList.remove('is-event-shake'), 700);
    }
    global.setTimeout(() => layer.remove(), DURATION_MS[kind] || 2500);
  }

  global.eventFx = Object.freeze({ KINDS, kindOf, play2d });
}(window));

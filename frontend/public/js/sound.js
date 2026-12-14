'use strict';

/**
 * SoundFX — процедурний звук «Бункера» на чистому Web Audio API.
 * Жодних аудіофайлів: усі звуки синтезуються осциляторами, фільтрами, генераторами шуму
 * та згенерованим імпульсом реверберації.
 *
 * API (window.SoundFX):
 *   playCardFlip()      — перевертання / розкриття характеристики
 *   playActionCard()    — технологічний імпульс активації картки дії
 *   playAlarm()         — коротка тривожна сирена (старт голосування)
 *   playTick(urgent)    — цокання таймера; urgent=true — вищий тон і два удари за виклик (подвійний темп)
 *   playDoorHeavy()     — низький металевий удар гермодверей (старт і фінал гри)
 *   playEliminated()    — драматичний низький тон (виключення гравця)
 *   toggle() / isEnabled() / setEnabled(bool) — стан зберігається в localStorage ('bunker.sound')
 *   setVolume(0..1) / getVolume() — гучність зберігається в localStorage ('bunker.sound.volume')
 *   isSupported() / unlock()
 *
 * AudioContext створюється лише після першого жесту користувача (pointerdown / keydown / touchend),
 * як того вимагає autoplay-політика браузерів. Виклики play*() до цього моменту тихо ігноруються.
 *
 * Кнопки з атрибутом data-sound-toggle вмикають/вимикають звук: модуль сам ставить їм aria-pressed,
 * title та aria-label трьома мовами (uk / en / de — за html[lang], оновлюється при 'i18n:change'),
 * а у вкладений елемент [data-sound-icon] пише 🔊 / 🔇.
 *
 * Подія window 'sound:change' (detail: { enabled, volume }).
 */
(function initSoundFX(global) {
  const STORAGE_KEY = 'bunker.sound';
  const VOLUME_KEY = 'bunker.sound.volume';
  const DEFAULT_VOLUME = 0.6;
  const MASTER_SCALE = 0.9;
  const SILENT = 0.0001;

  const LABELS = Object.freeze({
    uk: { enable: 'Увімкнути звук', disable: 'Вимкнути звук', unsupported: 'Звук не підтримується цим браузером' },
    en: { enable: 'Turn sound on', disable: 'Turn sound off', unsupported: 'Sound is not supported in this browser' },
    de: { enable: 'Ton einschalten', disable: 'Ton ausschalten', unsupported: 'Ton wird von diesem Browser nicht unterstützt' },
  });

  /** Мінімальний інтервал між однаковими звуками (мс), щоб пачка подій не зливалася в шум. */
  const THROTTLE_MS = Object.freeze({
    flip: 70,
    action: 160,
    alarm: 1200,
    tick: 120,
    door: 900,
    eliminated: 700,
  });

  const AudioCtor = global.AudioContext || global.webkitAudioContext || null;
  const doc = global.document;

  let ctx = null;
  let master = null;
  let reverbIn = null;
  let noiseBuffer = null;
  let enabled = readEnabled();
  let volume = readVolume();
  let primed = false;
  const lastPlayed = new Map();

  // ---------------------------------------------------------------- налаштування

  function readEnabled() {
    try {
      return global.localStorage.getItem(STORAGE_KEY) !== '0';
    } catch (err) {
      return true;
    }
  }

  function readVolume() {
    try {
      const raw = global.localStorage.getItem(VOLUME_KEY);
      const value = raw === null ? NaN : Number(raw);
      return Number.isFinite(value) ? clamp(value, 0, 1) : DEFAULT_VOLUME;
    } catch (err) {
      return DEFAULT_VOLUME;
    }
  }

  function store(key, value) {
    try {
      global.localStorage.setItem(key, value);
    } catch (err) {
      /* приватний режим без localStorage — вибір діє до перезавантаження */
    }
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function lang() {
    const code = String((doc && doc.documentElement.getAttribute('lang')) || 'uk').slice(0, 2).toLowerCase();
    return LABELS[code] ? code : 'uk';
  }

  /** Спершу спільні переклади (locales/*.json, розділ effects), інакше — вбудовані тексти модуля. */
  function tr(key) {
    const i18nKey = `effects.sound_${key}`;
    const i18n = global.i18n;
    if (i18n && typeof i18n.has === 'function' && i18n.has(i18nKey)) return i18n.t(i18nKey);
    return LABELS[lang()][key];
  }

  // ---------------------------------------------------------------- AudioContext

  function createNoiseBuffer(context) {
    const seconds = 2;
    const buffer = context.createBuffer(1, Math.floor(context.sampleRate * seconds), context.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < channel.length; i += 1) channel[i] = Math.random() * 2 - 1;
    return buffer;
  }

  function createImpulse(context, seconds, decay) {
    const length = Math.floor(context.sampleRate * seconds);
    const impulse = context.createBuffer(2, length, context.sampleRate);
    for (let c = 0; c < 2; c += 1) {
      const channel = impulse.getChannelData(c);
      for (let i = 0; i < length; i += 1) {
        const k = i / length;
        // ранні відбиття від бетонних стін + довгий хвіст
        const early = i < context.sampleRate * 0.06 && Math.random() < 0.004 ? 0.8 : 0;
        channel[i] = ((Math.random() * 2 - 1) * Math.pow(1 - k, decay)) + early * (1 - k);
      }
    }
    return impulse;
  }

  function ensureContext() {
    if (!AudioCtor) return null;
    if (ctx) return ctx;
    try {
      ctx = new AudioCtor({ latencyHint: 'interactive' });
    } catch (err) {
      try {
        ctx = new AudioCtor();
      } catch (err2) {
        ctx = null;
        return null;
      }
    }

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 12;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.25;

    master = ctx.createGain();
    master.gain.value = enabled ? volume * MASTER_SCALE : 0;
    master.connect(compressor);
    compressor.connect(ctx.destination);

    // Спільна реверберація «бетонного бункера»
    const convolver = ctx.createConvolver();
    convolver.buffer = createImpulse(ctx, 2.6, 3.2);
    const reverbTone = ctx.createBiquadFilter();
    reverbTone.type = 'lowpass';
    reverbTone.frequency.value = 2600;
    const reverbOut = ctx.createGain();
    reverbOut.gain.value = 0.55;
    reverbIn = ctx.createGain();
    reverbIn.gain.value = 1;
    reverbIn.connect(convolver);
    convolver.connect(reverbTone);
    reverbTone.connect(reverbOut);
    reverbOut.connect(master);

    noiseBuffer = createNoiseBuffer(ctx);

    if (typeof ctx.addEventListener === 'function') ctx.addEventListener('statechange', updateToggles);
    return ctx;
  }

  /** Порожній буфер у межах жесту — потрібен iOS Safari, щоб «розблокувати» вихід. */
  function prime(context) {
    if (primed) return;
    primed = true;
    try {
      const source = context.createBufferSource();
      source.buffer = context.createBuffer(1, 1, context.sampleRate);
      source.connect(context.destination);
      source.start(0);
    } catch (err) {
      primed = false;
    }
  }

  /** Викликати з обробника жесту користувача. Повертає Promise<boolean> — чи працює звук. */
  function unlock() {
    if (!enabled) return Promise.resolve(false);
    const context = ensureContext();
    if (!context) return Promise.resolve(false);
    prime(context);
    if (context.state === 'running') return Promise.resolve(true);
    return context.resume().then(() => context.state === 'running').catch(() => false);
  }

  function onGesture() {
    unlock();
  }

  /** Контекст, готовий до відтворення, або null (звук вимкнено, ще не було жесту, вкладка прихована). */
  function live(name) {
    if (!enabled || !ctx) return null;
    if (ctx.state !== 'running') {
      ctx.resume().catch(() => {});
      return null;
    }
    if (doc && doc.hidden) return null;
    const nowMs = global.performance && typeof global.performance.now === 'function' ? global.performance.now() : Date.now();
    const last = lastPlayed.get(name) || -Infinity;
    if (nowMs - last < (THROTTLE_MS[name] || 0)) return null;
    lastPlayed.set(name, nowMs);
    return ctx;
  }

  // ---------------------------------------------------------------- примітиви синтезу

  /** Шина одного звуку: гучність, опціональний посил у реверберацію, автоматичне від'єднання. */
  function bus(gain, reverbSend) {
    const node = ctx.createGain();
    node.gain.value = gain;
    node.connect(master);
    let send = null;
    if (reverbSend > 0 && reverbIn) {
      send = ctx.createGain();
      send.gain.value = reverbSend;
      node.connect(send);
      send.connect(reverbIn);
    }
    return {
      node,
      releaseAt(time) {
        const ms = Math.max(0, (time - ctx.currentTime) * 1000) + 3200;
        global.setTimeout(() => {
          try {
            node.disconnect();
            if (send) send.disconnect();
          } catch (err) {
            /* вже від'єднано */
          }
        }, ms);
      },
    };
  }

  /** Атака / спад на AudioParam (експоненційний спад звучить природніше). */
  function envelope(param, start, attack, peak, decay) {
    param.cancelScheduledValues(start);
    param.setValueAtTime(SILENT, start);
    param.linearRampToValueAtTime(peak, start + attack);
    param.exponentialRampToValueAtTime(SILENT, start + attack + decay);
    return start + attack + decay;
  }

  function vca(destination) {
    const gain = ctx.createGain();
    gain.gain.value = SILENT;
    gain.connect(destination);
    return gain;
  }

  function filter(type, frequency, q, destination) {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    node.connect(destination);
    return node;
  }

  function oscillator(type, frequency, destination, start, stop) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    osc.connect(destination);
    osc.start(start);
    osc.stop(stop + 0.05);
    return osc;
  }

  function noise(destination, start, stop) {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    source.connect(destination);
    source.start(start, rand(0, noiseBuffer.duration - 0.1));
    source.stop(stop + 0.05);
    return source;
  }

  /** Короткий шумовий імпульс через смуговий фільтр — клацання, шурхіт, удар. */
  function noiseHit(destination, start, { type = 'bandpass', freq = 2000, freqEnd = null, q = 1, attack = 0.002, peak = 0.5, decay = 0.05 }) {
    const amp = vca(destination);
    const flt = filter(type, freq, q, amp);
    if (freqEnd) flt.frequency.exponentialRampToValueAtTime(freqEnd, start + attack + decay);
    const end = envelope(amp.gain, start, attack, peak, decay);
    noise(flt, start, end);
    return end;
  }

  /** Тональний імпульс із ковзанням висоти. */
  function tone(destination, start, { type = 'sine', freq = 440, freqEnd = null, attack = 0.005, peak = 0.3, decay = 0.2, detune = 0 }) {
    const amp = vca(destination);
    const end = envelope(amp.gain, start, attack, peak, decay);
    const osc = oscillator(type, freq, amp, start, end);
    if (detune) osc.detune.setValueAtTime(detune, start);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, start + attack + decay);
    return end;
  }

  // ---------------------------------------------------------------- звуки

  function playCardFlip() {
    if (!live('flip')) return;
    const t = ctx.currentTime + 0.005;
    const out = bus(0.8, 0.12);
    const shift = rand(0.92, 1.08);
    // шурхіт картону: смуга шуму, що ковзає вгору
    noiseHit(out.node, t, { freq: 1400 * shift, freqEnd: 5200 * shift, q: 1.4, attack: 0.012, peak: 0.42, decay: 0.08 });
    // м'який «хлоп» картки
    tone(out.node, t + 0.01, { freq: 240 * shift, freqEnd: 110, attack: 0.003, peak: 0.32, decay: 0.07 });
    // клацання краю, що лягає на стіл
    noiseHit(out.node, t + 0.075, { type: 'highpass', freq: 3500, q: 0.7, attack: 0.001, peak: 0.28, decay: 0.022 });
    const end = tone(out.node, t + 0.075, { type: 'triangle', freq: 2300 * shift, attack: 0.001, peak: 0.08, decay: 0.03 });
    out.releaseAt(end);
  }

  function playActionCard() {
    if (!live('action')) return;
    const t = ctx.currentTime + 0.005;
    const out = bus(0.7, 0.25);

    // наростаючий «заряд»: пилка через резонансний фільтр, що розкривається
    const chargeAmp = vca(out.node);
    const chargeFilter = filter('lowpass', 300, 9, chargeAmp);
    chargeFilter.frequency.setValueAtTime(300, t);
    chargeFilter.frequency.exponentialRampToValueAtTime(4200, t + 0.2);
    envelope(chargeAmp.gain, t, 0.15, 0.18, 0.12);
    const saw = oscillator('sawtooth', 160, chargeFilter, t, t + 0.3);
    saw.frequency.exponentialRampToValueAtTime(1100, t + 0.2);
    const saw2 = oscillator('sawtooth', 161.5, chargeFilter, t, t + 0.3);
    saw2.frequency.exponentialRampToValueAtTime(1112, t + 0.2);

    // розряд: глухий імпульс + цифровий «зап»
    const hit = t + 0.17;
    tone(out.node, hit, { freq: 140, freqEnd: 45, attack: 0.002, peak: 0.5, decay: 0.18 });
    noiseHit(out.node, hit, { type: 'highpass', freq: 2500, freqEnd: 9000, q: 0.8, attack: 0.001, peak: 0.22, decay: 0.06 });

    // FM-«блип» підтвердження: модулятор на 2.01× дає металевий цифровий тембр
    const blipAmp = vca(out.node);
    const blipEnd = envelope(blipAmp.gain, hit + 0.02, 0.004, 0.2, 0.42);
    const carrier = oscillator('sine', 1320, blipAmp, hit + 0.02, blipEnd);
    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(900, hit + 0.02);
    modGain.gain.exponentialRampToValueAtTime(5, blipEnd);
    modGain.connect(carrier.frequency);
    oscillator('sine', 1320 * 2.01, modGain, hit + 0.02, blipEnd);
    const end = tone(out.node, hit + 0.09, { type: 'square', freq: 1980, attack: 0.002, peak: 0.05, decay: 0.12 });
    out.releaseAt(Math.max(blipEnd, end));
  }

  function playAlarm() {
    if (!live('alarm')) return;
    const t = ctx.currentTime + 0.01;
    const duration = 1.5;
    const cycles = 2;
    const low = 560;
    const high = 920;
    const out = bus(0.85, 0.35);

    const amp = vca(out.node);
    amp.gain.setValueAtTime(SILENT, t);
    amp.gain.linearRampToValueAtTime(0.22, t + 0.05);
    amp.gain.setValueAtTime(0.22, t + duration - 0.25);
    amp.gain.exponentialRampToValueAtTime(SILENT, t + duration);

    // «рупор»: смуговий фільтр + легке перевантаження
    const horn = filter('bandpass', 1100, 1.2, amp);
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i += 1) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(2.4 * x);
    }
    shaper.curve = curve;
    shaper.connect(horn);

    const sweep = (osc, ratio) => {
      osc.frequency.setValueAtTime(low * ratio, t);
      const step = duration / cycles;
      for (let i = 0; i < cycles; i += 1) {
        osc.frequency.linearRampToValueAtTime(high * ratio, t + step * i + step * 0.55);
        osc.frequency.linearRampToValueAtTime(low * ratio, t + step * (i + 1));
      }
    };
    sweep(oscillator('sawtooth', low, shaper, t, t + duration), 1);
    sweep(oscillator('square', low, shaper, t, t + duration), 1.006);

    // тремоло, характерне для механічної сирени
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.06;
    lfoDepth.connect(amp.gain);
    oscillator('sine', 14, lfoDepth, t, t + duration);

    out.releaseAt(t + duration);
  }

  function playTick(urgent) {
    if (!live('tick')) return;
    const t = ctx.currentTime + 0.005;
    const out = bus(urgent ? 0.7 : 0.55, 0.05);
    const single = (at, freq, peak) => {
      // дерев'яний «цок»: дуже короткий синус + клацання шуму
      tone(out.node, at, { freq, freqEnd: freq * 0.82, attack: 0.001, peak, decay: 0.035 });
      return noiseHit(out.node, at, { freq: freq * 2.2, q: 3, attack: 0.0005, peak: peak * 0.7, decay: 0.012 });
    };
    let end;
    if (urgent) {
      // подвійний темп: «тік» одразу і «так» через 0.5 с (ui викликає раз на секунду)
      single(t, 2100, 0.34);
      end = single(t + 0.5, 1750, 0.3);
      tone(out.node, t, { type: 'triangle', freq: 4200, attack: 0.0005, peak: 0.05, decay: 0.02 });
    } else {
      end = single(t, 1500, 0.26);
    }
    out.releaseAt(end);
  }

  function playDoorHeavy() {
    if (!live('door')) return;
    const t = ctx.currentTime + 0.01;
    const out = bus(0.95, 0.55);

    // скрегіт засувів перед ударом
    const scrapeAmp = vca(out.node);
    const scrapeFilter = filter('bandpass', 700, 6, scrapeAmp);
    scrapeFilter.frequency.setValueAtTime(600, t);
    scrapeFilter.frequency.linearRampToValueAtTime(1150, t + 0.32);
    envelope(scrapeAmp.gain, t, 0.12, 0.09, 0.22);
    noise(scrapeFilter, t, t + 0.36);

    const impact = t + 0.3;
    // суббас удару
    tone(out.node, impact, { freq: 62, freqEnd: 34, attack: 0.004, peak: 0.85, decay: 2.1 });
    // корпус удару: низькочастотний шум
    noiseHit(out.node, impact, { type: 'lowpass', freq: 900, freqEnd: 120, q: 0.9, attack: 0.002, peak: 0.7, decay: 0.35 });
    // нелінійні металеві обертони сталевої плити
    const metal = filter('lowpass', 2400, 0.6, out.node);
    metal.frequency.setValueAtTime(2400, impact);
    metal.frequency.exponentialRampToValueAtTime(400, impact + 2.4);
    const partials = [
      [71, 0.32, 2.6],
      [117.4, 0.22, 2.2],
      [163.8, 0.16, 1.9],
      [229.1, 0.12, 1.5],
      [341.7, 0.08, 1.2],
      [497.3, 0.06, 0.9],
      [733.2, 0.04, 0.6],
    ];
    let end = impact + 2.6;
    partials.forEach(([freq, peak, decay], index) => {
      const e = tone(metal, impact, {
        type: index < 2 ? 'sine' : 'triangle',
        freq: freq * rand(0.99, 1.01),
        attack: 0.003,
        peak,
        decay,
        detune: rand(-6, 6),
      });
      end = Math.max(end, e);
    });
    // клацання засувки після удару
    const latch = impact + 0.62;
    noiseHit(out.node, latch, { freq: 2600, q: 4, attack: 0.001, peak: 0.25, decay: 0.05 });
    tone(metal, latch, { type: 'triangle', freq: 880, attack: 0.001, peak: 0.07, decay: 0.25 });
    out.releaseAt(end);
  }

  function playEliminated() {
    if (!live('eliminated')) return;
    const t = ctx.currentTime + 0.01;
    const duration = 2.8;
    const out = bus(0.85, 0.5);

    // глухий удар на початку
    tone(out.node, t, { freq: 95, freqEnd: 40, attack: 0.003, peak: 0.7, decay: 0.6 });
    noiseHit(out.node, t, { type: 'lowpass', freq: 600, freqEnd: 90, q: 0.7, attack: 0.002, peak: 0.45, decay: 0.3 });

    // темний дисонансний акорд (D2 + тритон Ab2), що повільно сповзає вниз і закривається
    const padAmp = vca(out.node);
    padAmp.gain.setValueAtTime(SILENT, t);
    padAmp.gain.linearRampToValueAtTime(0.26, t + 0.08);
    padAmp.gain.setValueAtTime(0.26, t + 0.9);
    padAmp.gain.exponentialRampToValueAtTime(SILENT, t + duration);
    const padFilter = filter('lowpass', 1400, 4, padAmp);
    padFilter.frequency.setValueAtTime(1400, t);
    padFilter.frequency.exponentialRampToValueAtTime(150, t + duration);
    [
      ['sawtooth', 73.42, -7],
      ['sawtooth', 73.42, 7],
      ['sawtooth', 103.83, 0],
      ['square', 36.71, 0],
    ].forEach(([type, freq, detune]) => {
      const osc = oscillator(type, freq, padFilter, t, t + duration);
      osc.detune.setValueAtTime(detune, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.89, t + duration);
    });

    // низхідний «стогін» поверх акорду
    const end = tone(out.node, t + 0.12, { type: 'triangle', freq: 330, freqEnd: 155, attack: 0.08, peak: 0.12, decay: 1.9 });
    out.releaseAt(Math.max(end, t + duration));
  }

  function playConfirm() {
    if (!live('confirm')) return;
    const t = ctx.currentTime + 0.005;
    const out = bus(0.5, 0.1);
    tone(out.node, t, { type: 'triangle', freq: 880, attack: 0.003, peak: 0.18, decay: 0.09 });
    out.releaseAt(tone(out.node, t + 0.07, { type: 'triangle', freq: 1320, attack: 0.003, peak: 0.16, decay: 0.14 }));
  }

  // ---------------------------------------------------------------- увімкнення / гучність

  function applyMasterGain() {
    if (!ctx || !master) return;
    const target = enabled ? volume * MASTER_SCALE : 0;
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(target, now + 0.08);
  }

  function notify() {
    updateToggles();
    try {
      global.dispatchEvent(new global.CustomEvent('sound:change', { detail: { enabled, volume } }));
    } catch (err) {
      /* старі браузери без CustomEvent */
    }
  }

  function setEnabled(value) {
    const next = Boolean(value);
    enabled = next;
    store(STORAGE_KEY, next ? '1' : '0');
    if (next) {
      // toggle() зазвичай викликається з кліку — це і є жест для запуску AudioContext
      unlock().then((running) => {
        applyMasterGain();
        if (running) playConfirm();
      });
    } else if (ctx) {
      applyMasterGain();
      global.setTimeout(() => {
        if (!enabled && ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
      }, 150);
    }
    notify();
    return enabled;
  }

  function toggle() {
    return setEnabled(!enabled);
  }

  function isEnabled() {
    return enabled;
  }

  function setVolume(value) {
    const next = Number(value);
    if (!Number.isFinite(next)) return volume;
    volume = clamp(next, 0, 1);
    store(VOLUME_KEY, String(volume));
    applyMasterGain();
    notify();
    return volume;
  }

  function getVolume() {
    return volume;
  }

  function isSupported() {
    return Boolean(AudioCtor);
  }

  // ---------------------------------------------------------------- кнопки data-sound-toggle

  function updateToggles() {
    if (!doc) return;
    doc.querySelectorAll('[data-sound-toggle]').forEach((button) => {
      const icon = button.querySelector('[data-sound-icon]');
      if (!AudioCtor) {
        button.disabled = true;
        button.setAttribute('aria-pressed', 'false');
        button.title = tr('unsupported');
        if (!button.hasAttribute('data-i18n-aria-label')) button.setAttribute('aria-label', tr('unsupported'));
        if (icon) icon.textContent = '🔇';
        return;
      }
      const label = enabled ? tr('disable') : tr('enable');
      button.setAttribute('aria-pressed', String(enabled));
      button.title = label;
      if (!button.hasAttribute('data-i18n-aria-label')) button.setAttribute('aria-label', label);
      if (icon) icon.textContent = enabled ? '🔊' : '🔇';
    });
  }

  function onToggleClick(event) {
    const target = event.target;
    const button = target && typeof target.closest === 'function' ? target.closest('[data-sound-toggle]') : null;
    if (!button || button.disabled) return;
    event.preventDefault();
    toggle();
  }

  if (doc) {
    ['pointerdown', 'keydown', 'touchend'].forEach((type) => {
      doc.addEventListener(type, onGesture, { capture: true, passive: true });
    });
    doc.addEventListener('click', onToggleClick);
    doc.addEventListener('visibilitychange', () => {
      if (!ctx || !enabled) return;
      if (doc.hidden) ctx.suspend().catch(() => {});
      else ctx.resume().catch(() => {});
    });
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', updateToggles);
    else updateToggles();
  }
  global.addEventListener('i18n:change', updateToggles);

  global.SoundFX = Object.freeze({
    playCardFlip,
    playActionCard,
    playAlarm,
    playTick,
    playDoorHeavy,
    playEliminated,
    toggle,
    isEnabled,
    setEnabled,
    setVolume,
    getVolume,
    isSupported,
    unlock,
  });
})(window);

/**
 * Бункер — автономний 3D-модуль візуального супроводу гри (Three.js r187, без збирача).
 *
 * Уся геометрія, текстури (сталь, бетон, сигнальні смуги, знак радіації), світло та частинки
 * генеруються процедурно кодом: жодних зовнішніх 3D-моделей чи зображень.
 *
 * Підключення: <script type="module" src="/js/scene3d.js"></script> (Three.js лежить локально
 * в /js/vendor/three/, тому працює зі строгим CSP `script-src 'self'` і без CDN).
 *
 * Публічний API (також доступний як window.Scene3D):
 *   Scene3D.setPhase(phase)            — auth | lobby | discussion | voting | eliminated | started | finished
 *                                        (а також назви екранів/фаз клієнта: loading, home, game, final,
 *                                        waiting, reveal, result, event, spectator, playing)
 *   Scene3D.getPhase()
 *   Scene3D.mountDisasterGlobe(container, category) → { element, setCategory(category), dispose() }
 *   Scene3D.unmountDisasterGlobe(container)
 *   Scene3D.enable() / Scene3D.disable() / Scene3D.toggle() / Scene3D.isEnabled() / Scene3D.isSupported()
 *   Scene3D.setAutoSync(bool)          — автоматична синхронізація з ui/gameStore (за замовчуванням увімкнена)
 *   Scene3D.requestMotionPermission()  — дозвіл на гіроскоп в iOS (викликати з обробника жесту користувача)
 *   Scene3D.destroy()
 *
 * Події window: scene3d:ready, scene3d:change { enabled }, scene3d:phase { phase, previous }.
 * Декларативно: елемент з атрибутом data-scene3d-globe="<category>" автоматично отримує голограму;
 * кнопки з атрибутом data-scene3d-toggle вмикають/вимикають 3D-фон.
 */

import * as THREE from './vendor/three/three.module.js';

// ============================================================================ константи

const STORAGE_KEY = 'bunker.scene3d';
const QUALITY_KEY = 'bunker.scene3d.quality';
const AUTO_OFF_KEY = 'bunker.scene3d.autoOff';
const QUALITY_LEVELS = ['auto', 'high', 'medium', 'low'];

/**
 * Рівні якості 3D. auto — адаптивний pixelRatio (як раніше) з автоматичним переходом у 2D, якщо навіть
 * мінімальні налаштування не тримають ~20 FPS. Ручні рівні фіксують роздільність, тіні й кількість частинок;
 * перехід у 2D для них спрацьовує лише за стабільно дуже низького FPS.
 */
function qualityPreset(level, lowEnd) {
  const dpr = window.devicePixelRatio || 1;
  switch (level) {
    case 'high':
      return { level, adaptive: false, antialias: true, shadows: true, shadowSize: 2048, particles: 1, ratio: Math.min(dpr, 2), maxRatio: Math.min(dpr, 2), minRatio: Math.min(dpr, 2), globeRatio: 2 };
    case 'medium':
      return { level, adaptive: false, antialias: true, shadows: true, shadowSize: 512, particles: 0.6, ratio: Math.min(dpr, 1.25), maxRatio: Math.min(dpr, 1.25), minRatio: Math.min(dpr, 1.25), globeRatio: 1.5 };
    case 'low':
      return { level, adaptive: false, antialias: false, shadows: false, shadowSize: 256, particles: 0.35, ratio: Math.min(dpr, 0.75), maxRatio: Math.min(dpr, 0.75), minRatio: Math.min(dpr, 0.75), globeRatio: 1 };
    default:
      return {
        level: 'auto',
        adaptive: true,
        antialias: !lowEnd,
        shadows: true,
        shadowSize: lowEnd ? 512 : 1024,
        particles: lowEnd ? 0.5 : 1,
        ratio: Math.min(dpr, lowEnd ? 1 : 1.5),
        maxRatio: Math.min(dpr, 2),
        minRatio: 0.6,
        globeRatio: 2,
      };
  }
}

function readQuality() {
  try {
    const value = window.localStorage.getItem(QUALITY_KEY);
    return QUALITY_LEVELS.includes(value) ? value : 'auto';
  } catch {
    return 'auto';
  }
}

function writeQuality(level) {
  try {
    window.localStorage.setItem(QUALITY_KEY, level);
  } catch {
    /* без localStorage вибір діє до перезавантаження */
  }
}

/** Тонування 3D-сцени під категорію катастрофи (body[data-disaster-theme]). */
const THEME_TINTS = Object.freeze({
  military: 0xff5a3c,
  biological: 0x7dff6a,
  cosmic: 0xb48cff,
  natural: 0xffb347,
  climate: 0x6fe3ff,
  technological: 0x3cf0ff,
});
const LOCALES = ['uk', 'en', 'de'];
const PHASES = ['auth', 'lobby', 'discussion', 'voting', 'eliminated', 'started', 'finished'];

const PHASE_ALIASES = Object.freeze({
  auth: 'auth',
  login: 'auth',
  loading: 'auth',
  lobby: 'lobby',
  home: 'lobby',
  waiting: 'lobby',
  discussion: 'discussion',
  reveal: 'discussion',
  event: 'discussion',
  playing: 'discussion',
  game: 'discussion',
  voting: 'voting',
  result: 'voting',
  eliminated: 'eliminated',
  spectator: 'eliminated',
  started: 'started',
  start: 'started',
  finished: 'finished',
  final: 'finished',
});

/** Тексти модуля трьома мовами (тултіпи кнопки, aria-мітки голограми). */
const STRINGS = Object.freeze({
  uk: {
    disable: 'Вимкнути 3D-фон',
    enable: 'Увімкнути 3D-фон',
    unsupported: '3D-фон недоступний: браузер не підтримує WebGL 2',
    globe: 'Тактична голограма катастрофи: {category}',
    quality: 'Якість 3D',
    autoOff: '3D-фон вимкнено: пристрій не встигає його малювати. Увімкнути знову можна кнопкою «3D».',
    categories: {
      military: 'військова',
      biological: 'біологічна',
      cosmic: 'космічна',
      natural: 'природна',
      climate: 'кліматична',
      technological: 'техногенна',
      unknown: 'невідома',
    },
  },
  en: {
    disable: 'Turn off 3D background',
    enable: 'Turn on 3D background',
    unsupported: '3D background unavailable: the browser does not support WebGL 2',
    globe: 'Tactical disaster hologram: {category}',
    quality: '3D quality',
    autoOff: 'The 3D background was turned off: this device can’t render it fast enough. Turn it back on with the “3D” button.',
    categories: {
      military: 'military',
      biological: 'biological',
      cosmic: 'cosmic',
      natural: 'natural',
      climate: 'climate',
      technological: 'technological',
      unknown: 'unknown',
    },
  },
  de: {
    disable: '3D-Hintergrund ausschalten',
    enable: '3D-Hintergrund einschalten',
    unsupported: '3D-Hintergrund nicht verfügbar: Der Browser unterstützt WebGL 2 nicht',
    globe: 'Taktisches Katastrophen-Hologramm: {category}',
    quality: '3D-Qualität',
    autoOff: 'Der 3D-Hintergrund wurde ausgeschaltet: Das Gerät kann ihn nicht schnell genug darstellen. Mit der Schaltfläche „3D“ lässt er sich wieder einschalten.',
    categories: {
      military: 'militärisch',
      biological: 'biologisch',
      cosmic: 'kosmisch',
      natural: 'natürlich',
      climate: 'klimatisch',
      technological: 'technologisch',
      unknown: 'unbekannt',
    },
  },
});

/**
 * Пресети освітлення для кожної фази. Числа й кольори плавно інтерполюються між фазами.
 * Інтенсивності — у фізичних одиницях Three.js (кандели для точкових/прожекторних джерел).
 */
const PRESETS = Object.freeze({
  auth: {
    keyColor: 0xffb46e, keyIntensity: 142,
    hemiSky: 0xffcf9a, hemiGround: 0x1d140d, hemiIntensity: 1.21,
    fillColor: 0x7d95c8, fillIntensity: 15,
    envIntensity: 0.5, exposure: 1.05,
    fogColor: 0x0c0907, fogDensity: 0.028,
    shaftColor: 0xffc58a, shaftIntensity: 0.55,
    dustColor: 0xffd7a8, dust: 1.0, ash: 0,
    beacon: 0, beaconColor: 0xffa020, beaconSpeed: 0.8, pulse: 0,
    wheelIdle: 0.22, ledColor: 0xffa53a, ledBlink: 0, interior: 0,
  },
  lobby: {
    keyColor: 0xf3eee4, keyIntensity: 150,
    hemiSky: 0xdfe6ee, hemiGround: 0x15171b, hemiIntensity: 1.21,
    fillColor: 0x8fb3ff, fillIntensity: 18,
    envIntensity: 0.55, exposure: 1.05,
    fogColor: 0x0a0b0d, fogDensity: 0.026,
    shaftColor: 0xf6efe2, shaftIntensity: 0.45,
    dustColor: 0xf3ead8, dust: 0.9, ash: 0,
    beacon: 0, beaconColor: 0xffa020, beaconSpeed: 0.8, pulse: 0,
    wheelIdle: 0.3, ledColor: 0x3dff8a, ledBlink: 0, interior: 45,
  },
  discussion: {
    keyColor: 0xe9eef5, keyIntensity: 165,
    hemiSky: 0xd8e2ee, hemiGround: 0x121418, hemiIntensity: 1.32,
    fillColor: 0x9ab8e8, fillIntensity: 18,
    envIntensity: 0.6, exposure: 1.0,
    fogColor: 0x090a0c, fogDensity: 0.024,
    shaftColor: 0xeef3fa, shaftIntensity: 0.35,
    dustColor: 0xe8eef6, dust: 0.65, ash: 0,
    beacon: 0, beaconColor: 0xffa020, beaconSpeed: 0.8, pulse: 0,
    wheelIdle: 0, ledColor: 0x46e0ff, ledBlink: 0, interior: 0,
  },
  voting: {
    keyColor: 0xff6a58, keyIntensity: 70,
    hemiSky: 0xff4a3a, hemiGround: 0x1a0505, hemiIntensity: 0.95,
    fillColor: 0xff3020, fillIntensity: 9,
    envIntensity: 0.3, exposure: 1.1,
    fogColor: 0x120404, fogDensity: 0.03,
    shaftColor: 0xff5544, shaftIntensity: 0.18,
    dustColor: 0xff8a7a, dust: 0.6, ash: 0,
    beacon: 1, beaconColor: 0xff2414, beaconSpeed: 4.2, pulse: 1,
    wheelIdle: 0, ledColor: 0xff2a1a, ledBlink: 1, interior: 0,
  },
  eliminated: {
    keyColor: 0x7f9cc4, keyIntensity: 120,
    hemiSky: 0x6d86ad, hemiGround: 0x07090d, hemiIntensity: 1.1,
    fillColor: 0x5070a0, fillIntensity: 9,
    envIntensity: 0.4, exposure: 1.05,
    fogColor: 0x07090d, fogDensity: 0.034,
    shaftColor: 0x9fb6d8, shaftIntensity: 0.2,
    dustColor: 0xa9bad4, dust: 0.2, ash: 1,
    beacon: 0, beaconColor: 0x6d9cff, beaconSpeed: 0.6, pulse: 0,
    wheelIdle: 0, ledColor: 0x5f7fb0, ledBlink: 0, interior: 0,
  },
  started: {
    keyColor: 0xf0e8da, keyIntensity: 142,
    hemiSky: 0xe6dccb, hemiGround: 0x15110c, hemiIntensity: 1.1,
    fillColor: 0x9ab8e8, fillIntensity: 15,
    envIntensity: 0.55, exposure: 1.0,
    fogColor: 0x0b0a08, fogDensity: 0.026,
    shaftColor: 0xf3e6d0, shaftIntensity: 0.4,
    dustColor: 0xf0e2c8, dust: 1.0, ash: 0,
    beacon: 0.85, beaconColor: 0xffa020, beaconSpeed: 2.6, pulse: 0,
    wheelIdle: 0, ledColor: 0xffb02a, ledBlink: 1, interior: 30,
  },
  finished: {
    keyColor: 0xfff1d6, keyIntensity: 172,
    hemiSky: 0xffeacc, hemiGround: 0x1a140c, hemiIntensity: 1.43,
    fillColor: 0xa8c4ff, fillIntensity: 18,
    envIntensity: 0.6, exposure: 1.1,
    fogColor: 0x0d0b08, fogDensity: 0.022,
    shaftColor: 0xfff0d6, shaftIntensity: 0.5,
    dustColor: 0xfff0d6, dust: 1.0, ash: 0,
    beacon: 0.6, beaconColor: 0xffa020, beaconSpeed: 1.6, pulse: 0,
    wheelIdle: 0, ledColor: 0x3dff8a, ledBlink: 0, interior: 140,
  },
});

/** Положення дверей у кожній фазі: кут відчинення (рад) і чи засунуті засови. */
const DOOR_TARGETS = Object.freeze({
  auth: { angle: 0, locked: true },
  lobby: { angle: 0.95, locked: false },
  discussion: { angle: 0, locked: true },
  voting: { angle: 0, locked: true },
  eliminated: { angle: 0, locked: true },
  started: { angle: 0, locked: true },
  finished: { angle: 1.45, locked: false },
});

const COLOR_KEYS = ['keyColor', 'hemiSky', 'hemiGround', 'fillColor', 'fogColor', 'shaftColor', 'dustColor', 'beaconColor', 'ledColor'];
const NUMBER_KEYS = [
  'keyIntensity', 'hemiIntensity', 'fillIntensity', 'envIntensity', 'exposure', 'fogDensity', 'shaftIntensity',
  'dust', 'ash', 'beacon', 'beaconSpeed', 'pulse', 'wheelIdle', 'ledBlink', 'interior',
];

/** Голограма катастрофи: кольори й поведінка для кожної категорії з довідника disasters. */
const GLOBE_CATEGORIES = Object.freeze({
  military: { color: 0xff5a3c, accent: 0xffc2b0, epicenters: 5, waveSpeed: 0.55, waves: 3, maxAngle: 0.32, width: 0.02, arcs: 'chain', layout: 'scatter' },
  biological: { color: 0x7dff6a, accent: 0xd8ffc4, epicenters: 7, waveSpeed: 0.2, waves: 2, maxAngle: 0.5, width: 0.035, arcs: 'spread', layout: 'scatter' },
  cosmic: { color: 0xb48cff, accent: 0xffffff, epicenters: 1, waveSpeed: 0.32, waves: 4, maxAngle: 0.95, width: 0.03, arcs: null, layout: 'scatter', extra: 'meteor' },
  natural: { color: 0xffb347, accent: 0xffe2ad, epicenters: 5, waveSpeed: 0.42, waves: 3, maxAngle: 0.28, width: 0.02, arcs: null, layout: 'fault' },
  climate: { color: 0x6fe3ff, accent: 0xe6fbff, epicenters: 2, waveSpeed: 0.16, waves: 3, maxAngle: 0.7, width: 0.03, arcs: null, layout: 'poles', extra: 'icecap' },
  technological: { color: 0x3cf0ff, accent: 0xffe25a, epicenters: 6, waveSpeed: 0.75, waves: 2, maxAngle: 0.2, width: 0.016, arcs: 'network', layout: 'scatter', extra: 'glitch' },
  unknown: { color: 0xffd34d, accent: 0xfff2c2, epicenters: 3, waveSpeed: 0.35, waves: 3, maxAngle: 0.35, width: 0.022, arcs: null, layout: 'scatter' },
});

const HOLO_COLOR = 0x39d0ff;
const TAU = Math.PI * 2;

// ============================================================================ утиліти

const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const damp = (dt, rate) => 1 - Math.exp(-dt * rate);

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Значеннєвий шум: періодичний 2D (для безшовних текстур) і 3D (для континентів глобуса). */
function createNoise(seed) {
  const rand = mulberry32(seed);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i += 1) perm[i] = p[i & 255];
  const values = new Float32Array(256);
  for (let i = 0; i < 256; i += 1) values[i] = rand();

  const lattice2 = (x, y) => values[perm[(perm[x & 255] + y) & 255]];
  const lattice3 = (x, y, z) => values[perm[(perm[(perm[x & 255] + y) & 255] + z) & 255]];
  const fade = (t) => t * t * (3 - 2 * t);

  function periodic(x, y, px, py) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const u = fade(x - xi);
    const v = fade(y - yi);
    const x0 = ((xi % px) + px) % px;
    const y0 = ((yi % py) + py) % py;
    const x1 = (x0 + 1) % px;
    const y1 = (y0 + 1) % py;
    const a = lattice2(x0, y0);
    const b = lattice2(x1, y0);
    const c = lattice2(x0, y1);
    const d = lattice2(x1, y1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  function fbm(u, v, octaves, px, py = px) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let fx = px;
    let fy = py;
    for (let o = 0; o < octaves; o += 1) {
      sum += periodic(u * fx, v * fy, fx, fy) * amp;
      norm += amp;
      amp *= 0.5;
      fx *= 2;
      fy *= 2;
    }
    return sum / norm;
  }

  function noise3(x, y, z) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const u = fade(x - xi);
    const v = fade(y - yi);
    const w = fade(z - zi);
    const X = xi & 255;
    const Y = yi & 255;
    const Z = zi & 255;
    const c000 = lattice3(X, Y, Z);
    const c100 = lattice3(X + 1, Y, Z);
    const c010 = lattice3(X, Y + 1, Z);
    const c110 = lattice3(X + 1, Y + 1, Z);
    const c001 = lattice3(X, Y, Z + 1);
    const c101 = lattice3(X + 1, Y, Z + 1);
    const c011 = lattice3(X, Y + 1, Z + 1);
    const c111 = lattice3(X + 1, Y + 1, Z + 1);
    const x00 = lerp(c000, c100, u);
    const x10 = lerp(c010, c110, u);
    const x01 = lerp(c001, c101, u);
    const x11 = lerp(c011, c111, u);
    return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
  }

  function fbm3(x, y, z, octaves) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let f = 1;
    for (let o = 0; o < octaves; o += 1) {
      sum += noise3(x * f, y * f, z * f) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  }

  return { periodic, fbm, fbm3 };
}

function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function currentLocale() {
  const lang = (document.documentElement.lang || '').slice(0, 2).toLowerCase();
  return LOCALES.includes(lang) ? lang : 'uk';
}

/** Ключі спільних перекладів (locales/*.json, розділ effects): мають пріоритет над вбудованими текстами. */
const I18N_KEYS = Object.freeze({
  enable: 'effects.scene3d_enable',
  disable: 'effects.scene3d_disable',
  unsupported: 'effects.scene3d_unsupported',
  globe: 'effects.scene3d_globe',
  quality: 'effects.scene3d_quality',
  autoOff: 'effects.scene3d_auto_off',
});

function tr(key, params = {}) {
  const i18n = window.i18n;
  if (I18N_KEYS[key] && i18n && typeof i18n.has === 'function' && i18n.has(I18N_KEYS[key])) {
    return i18n.t(I18N_KEYS[key], params);
  }
  const dict = STRINGS[currentLocale()] || STRINGS.uk;
  const template = dict[key] || STRINGS.uk[key] || key;
  return template.replace(/\{(\w+)\}/g, (_, name) => (params[name] !== undefined ? String(params[name]) : ''));
}

function categoryLabel(category) {
  const i18n = window.i18n;
  const key = `disasters.categories.${category}`;
  if (i18n && typeof i18n.has === 'function' && i18n.has(key)) return i18n.t(key).toLowerCase();
  const dict = STRINGS[currentLocale()] || STRINGS.uk;
  return dict.categories[category] || dict.categories.unknown;
}

function readPreference() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

function writePreference(enabled) {
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    /* приватний режим без localStorage — вибір діє до перезавантаження */
  }
}

function detectWebGL2() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return false;
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return true;
  } catch {
    return false;
  }
}

const reducedMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const coarsePointerQuery = window.matchMedia ? window.matchMedia('(pointer: coarse)') : null;
const motionScale = () => (reducedMotionQuery && reducedMotionQuery.matches ? 0.35 : 1);

function setColorMapDefaults(texture, renderer, colorSpace) {
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = colorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  texture.needsUpdate = true;
  return texture;
}

// ============================================================================ процедурні текстури

/** Шліфована сталь: альбедо (з іржею, подряпинами, раковинами) + шорсткість. */
function paintSteel(noise, size) {
  const albedo = createCanvas(size, size);
  const rough = createCanvas(size, size);
  const actx = albedo.getContext('2d');
  const rctx = rough.getContext('2d');
  const aImg = actx.createImageData(size, size);
  const rImg = rctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const n = noise.fbm(u, v, 5, 4);
      const brushed = noise.fbm(u, v, 3, 2, 96);
      const grime = smoothstep(0.58, 0.8, noise.fbm(u + 0.37, v + 0.11, 4, 3));
      const pit = noise.periodic(u * 64, v * 64, 64, 64) > 0.93 ? 1 : 0;
      const base = 0.6 + (n - 0.5) * 0.24 + (brushed - 0.5) * 0.14 - pit * 0.16;
      const r = lerp(base * 0.86, 0.34, grime * 0.6);
      const g = lerp(base * 0.88, 0.2, grime * 0.6);
      const b = lerp(base * 0.92, 0.12, grime * 0.6);
      const roughness = clamp(0.3 + (1 - n) * 0.16 + brushed * 0.12 + grime * 0.45 + pit * 0.2, 0.05, 1);
      const i = (y * size + x) * 4;
      aImg.data[i] = clamp(r, 0, 1) * 255;
      aImg.data[i + 1] = clamp(g, 0, 1) * 255;
      aImg.data[i + 2] = clamp(b, 0, 1) * 255;
      aImg.data[i + 3] = 255;
      const rv = roughness * 255;
      rImg.data[i] = rv;
      rImg.data[i + 1] = rv;
      rImg.data[i + 2] = rv;
      rImg.data[i + 3] = 255;
    }
  }
  actx.putImageData(aImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);

  const rand = mulberry32(911);
  actx.lineCap = 'round';
  rctx.lineCap = 'round';
  for (let i = 0; i < 260; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 8 + rand() * 70;
    const angle = (rand() < 0.75 ? (rand() - 0.5) * 0.5 : rand() * Math.PI);
    const x2 = x + Math.cos(angle) * len;
    const y2 = y + Math.sin(angle) * len;
    actx.strokeStyle = `rgba(236, 240, 245, ${0.08 + rand() * 0.14})`;
    actx.lineWidth = 0.5 + rand() * 0.9;
    actx.beginPath();
    actx.moveTo(x, y);
    actx.lineTo(x2, y2);
    actx.stroke();
    rctx.strokeStyle = `rgba(30, 30, 30, ${0.25 + rand() * 0.3})`;
    rctx.lineWidth = 0.6 + rand() * 0.9;
    rctx.beginPath();
    rctx.moveTo(x, y);
    rctx.lineTo(x2, y2);
    rctx.stroke();
  }
  return { albedo, rough };
}

/** Бетон: плями, патьоки, шви між плитами. */
function paintConcrete(noise, size) {
  const albedo = createCanvas(size, size);
  const rough = createCanvas(size, size);
  const actx = albedo.getContext('2d');
  const rctx = rough.getContext('2d');
  const aImg = actx.createImageData(size, size);
  const rImg = rctx.createImageData(size, size);
  const seam = Math.max(2, Math.round(size / 220));
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const n = noise.fbm(u + 0.5, v + 0.25, 6, 4);
      const streak = noise.fbm(u, v, 3, 24, 2);
      const spot = noise.periodic(u * 128 + 7, v * 128 + 3, 128, 128) > 0.9 ? 1 : 0;
      let base = 0.33 + (n - 0.5) * 0.28 - smoothstep(0.55, 0.85, streak) * 0.09 - spot * 0.05;
      if (x % (size / 2) < seam || y % (size / 2) < seam) base *= 0.55;
      const i = (y * size + x) * 4;
      aImg.data[i] = clamp(base, 0, 1) * 255;
      aImg.data[i + 1] = clamp(base * 0.97, 0, 1) * 255;
      aImg.data[i + 2] = clamp(base * 0.93, 0, 1) * 255;
      aImg.data[i + 3] = 255;
      const rv = clamp(0.84 + (n - 0.5) * 0.2 + spot * 0.08, 0, 1) * 255;
      rImg.data[i] = rv;
      rImg.data[i + 1] = rv;
      rImg.data[i + 2] = rv;
      rImg.data[i + 3] = 255;
    }
  }
  actx.putImageData(aImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  return { albedo, rough };
}

/** Жовто-чорні діагональні сигнальні смуги зі зносом (безшовна плитка). */
function paintHazard(size) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e3ad19';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#141414';
  const period = size / 2;
  const band = period / 2;
  for (let i = -4; i <= 4; i += 1) {
    const x0 = i * period;
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.lineTo(x0 + band, 0);
    ctx.lineTo(x0 + band + size, size);
    ctx.lineTo(x0 + size, size);
    ctx.closePath();
    ctx.fill();
  }
  const rand = mulberry32(77);
  for (let i = 0; i < 420; i += 1) {
    const r = 0.4 + rand() * 1.8;
    ctx.fillStyle = rand() < 0.5 ? `rgba(60, 55, 45, ${0.25 + rand() * 0.4})` : `rgba(150, 140, 120, ${0.15 + rand() * 0.3})`;
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, r, 0, TAU);
    ctx.fill();
  }
  return canvas;
}

/** Табличка зі знаком радіаційної небезпеки (без тексту — однаково зрозуміло всіма мовами). */
function paintTrefoil(size) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  ctx.fillStyle = '#e8b21c';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#151515';
  ctx.lineWidth = size * 0.05;
  ctx.strokeRect(size * 0.04, size * 0.04, size * 0.92, size * 0.92);
  ctx.fillStyle = '#151515';
  ctx.beginPath();
  ctx.arc(c, c, size * 0.075, 0, TAU);
  ctx.fill();
  [90, 210, 330].forEach((deg) => {
    const mid = (deg * Math.PI) / 180;
    ctx.beginPath();
    ctx.arc(c, c, size * 0.36, mid - Math.PI / 6, mid + Math.PI / 6);
    ctx.arc(c, c, size * 0.12, mid + Math.PI / 6, mid - Math.PI / 6, true);
    ctx.closePath();
    ctx.fill();
  });
  const rand = mulberry32(5);
  for (let i = 0; i < 160; i += 1) {
    ctx.fillStyle = `rgba(90, 70, 40, ${0.15 + rand() * 0.3})`;
    ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 2, 1 + rand() * 2);
  }
  return canvas;
}

/** М'яка кругла пляма для спрайтів і точок. */
function paintGlow(size) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

// ============================================================================ шейдери

const VOLUME_VERTEX = /* glsl */ `
  uniform float uLength;
  varying float vT;
  varying vec3 vNormalW;
  varying vec3 vViewDirW;
  void main() {
    vT = clamp(-position.y / uLength, 0.0, 1.0);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDirW = normalize(cameraPosition - world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const VOLUME_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uTime;
  varying float vT;
  varying vec3 vNormalW;
  varying vec3 vViewDirW;
  void main() {
    float facing = abs(dot(normalize(vNormalW), normalize(vViewDirW)));
    float edge = pow(facing, 2.2);
    float along = pow(1.0 - vT, 1.5) * smoothstep(0.0, 0.06, vT);
    float flicker = 0.9 + 0.1 * sin(uTime * 1.7 + vT * 9.0);
    float a = clamp(uIntensity * edge * along * flicker, 0.0, 1.0);
    gl_FragColor = vec4(uColor, a);
    #include <colorspace_fragment>
  }
`;

const PARTICLE_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform float uOpacity;
  uniform float uFall;
  uniform vec3 uBoxMin;
  uniform vec3 uBoxSize;
  uniform vec3 uLightPos;
  uniform vec3 uLightDir;
  uniform float uLightCos;
  uniform float uBeam;
  attribute vec3 aSeed;
  varying float vAlpha;
  varying float vRot;
  void main() {
    float t = uTime;
    vec3 p = position;
    p += vec3(
      sin(t * 0.13 * (0.5 + aSeed.x) + aSeed.y * 6.2831) * 0.35,
      sin(t * 0.11 * (0.5 + aSeed.y) + aSeed.z * 6.2831) * 0.25 + t * 0.02 * (aSeed.z - 0.3) * (1.0 - uFall),
      cos(t * 0.09 * (0.5 + aSeed.z) + aSeed.x * 6.2831) * 0.3
    );
    p.y -= uFall * t * (0.22 + aSeed.y * 0.3);
    p.x += uFall * sin(t * 0.7 + aSeed.x * 12.0) * 0.25;
    p = uBoxMin + mod(p - uBoxMin, uBoxSize);

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    vec3 L = p - uLightPos;
    float d = max(length(L), 0.001);
    float c = dot(L / d, uLightDir);
    float inBeam = smoothstep(uLightCos, mix(uLightCos, 1.0, 0.35), c);
    float twinkle = 0.65 + 0.35 * sin(uTime * (1.0 + aSeed.x * 2.0) + aSeed.z * 30.0);
    vAlpha = uOpacity * mix(0.16 + inBeam * uBeam, 0.55, uFall) * twinkle;
    vRot = aSeed.x * 6.2831 + uTime * (aSeed.y - 0.5) * 2.0 * uFall;
    gl_PointSize = uSize * (0.4 + aSeed.z) * uPixelRatio * (8.0 / max(-mv.z, 0.1));
  }
`;

const PARTICLE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uFall;
  varying float vAlpha;
  varying float vRot;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float s = sin(vRot);
    float co = cos(vRot);
    c = mat2(co, -s, s, co) * c;
    c.y *= mix(1.0, 2.4, uFall);
    float d = length(c);
    float a = (1.0 - smoothstep(0.0, 0.5, d)) * vAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(uColor, a);
    #include <colorspace_fragment>
  }
`;

/** Частинки ефектів подій: дим піднімається (uRise > 0), вода падає (uRise < 0). */
const FX_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform float uOpacity;
  uniform float uRise;
  uniform float uSpread;
  uniform vec3 uBoxMin;
  uniform vec3 uBoxSize;
  attribute vec3 aSeed;
  varying float vAlpha;
  varying float vRot;
  void main() {
    float t = uTime;
    vec3 p = position;
    p.y += uRise * t * (0.6 + aSeed.y * 1.4);
    p.x += sin(t * (0.8 + aSeed.x) + aSeed.z * 6.2831) * uSpread;
    p.z += cos(t * (0.6 + aSeed.z) + aSeed.x * 6.2831) * uSpread * 0.5;
    p = uBoxMin + mod(p - uBoxMin, uBoxSize);
    float h = clamp((p.y - uBoxMin.y) / uBoxSize.y, 0.0, 1.0);
    float fade = uRise > 0.0 ? smoothstep(0.0, 0.15, h) * (1.0 - smoothstep(0.6, 1.0, h)) : smoothstep(0.0, 0.1, h);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    vAlpha = uOpacity * fade * (0.55 + 0.45 * aSeed.z);
    vRot = aSeed.x * 6.2831 + t * (aSeed.y - 0.5);
    float grow = uRise > 0.0 ? (0.6 + h * 1.6) : 0.6;
    gl_PointSize = uSize * (0.5 + aSeed.z) * grow * uPixelRatio * (8.0 / max(-mv.z, 0.1));
  }
`;

const FX_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uStretch;
  varying float vAlpha;
  varying float vRot;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    c.y /= max(uStretch, 0.2);
    c.x *= uStretch > 1.5 ? 2.2 : 1.0;
    float d = length(c);
    float a = (uStretch > 1.5 ? 1.0 - smoothstep(0.1, 0.5, d) : pow(1.0 - smoothstep(0.0, 0.5, d), 2.0)) * vAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(uColor, a);
    #include <colorspace_fragment>
  }
`;

const ATMOSPHERE_VERTEX = /* glsl */ `
  varying vec3 vNormalV;
  varying vec3 vViewV;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormalV = normalize(normalMatrix * normal);
    vViewV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const ATMOSPHERE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec3 vNormalV;
  varying vec3 vViewV;
  void main() {
    float rim = 1.0 - abs(dot(normalize(vNormalV), normalize(vViewV)));
    float a = pow(rim, 2.6) * uIntensity;
    gl_FragColor = vec4(uColor, clamp(a, 0.0, 1.0));
    #include <colorspace_fragment>
  }
`;

/** Хвиля ураження: смуга на поверхні сфери на кутовій відстані uTheta від епіцентру. */
const WAVE_VERTEX = /* glsl */ `
  uniform vec3 uN;
  uniform vec3 uU;
  uniform vec3 uV;
  uniform float uTheta;
  uniform float uWidth;
  attribute float aPhi;
  attribute float aSide;
  varying float vSide;
  void main() {
    float theta = max(uTheta + (aSide - 0.5) * uWidth, 0.0);
    vec3 dir = cos(theta) * uN + sin(theta) * (cos(aPhi) * uU + sin(aPhi) * uV);
    vSide = aSide;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(dir * 1.006, 1.0);
  }
`;

const WAVE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vSide;
  void main() {
    float edge = 1.0 - abs(vSide - 0.5) * 2.0;
    gl_FragColor = vec4(uColor, uOpacity * (0.35 + 0.65 * edge));
    #include <colorspace_fragment>
  }
`;

const ICECAP_VERTEX = /* glsl */ `
  varying vec3 vPos;
  void main() {
    vPos = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ICECAP_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uCos;
  uniform float uTime;
  varying vec3 vPos;
  void main() {
    float y = abs(vPos.y);
    float cap = smoothstep(uCos - 0.04, uCos + 0.02, y);
    float front = 1.0 - smoothstep(0.0, 0.05, abs(y - uCos));
    float frost = 0.6 + 0.4 * sin(vPos.x * 40.0 + vPos.z * 37.0 + uTime * 0.5);
    float a = cap * 0.16 * frost + front * 0.55;
    if (a < 0.004) discard;
    gl_FragColor = vec4(uColor, a);
    #include <colorspace_fragment>
  }
`;

// ============================================================================ спільні ресурси

function disposeObject(root) {
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    const materials = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    materials.forEach((material) => {
      Object.values(material).forEach((value) => {
        if (value && value.isTexture) value.dispose();
      });
      if (material.uniforms) {
        Object.values(material.uniforms).forEach((u) => {
          if (u && u.value && u.value.isTexture) u.value.dispose();
        });
      }
      material.dispose();
    });
  });
}

/** Геометрія токарного профілю (r, z), повернута так, що вісь обертання дивиться на камеру. */
function latheZ(profile, segments) {
  const geometry = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), segments);
  geometry.rotateX(Math.PI / 2);
  geometry.computeVertexNormals();
  return geometry;
}

/** Плоске кільце з полярними UV (u — по колу, v — по радіусу). */
function polarRing(inner, outer, segments) {
  const geometry = new THREE.RingGeometry(inner, outer, segments, 1);
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const angle = Math.atan2(y, x);
    uv.setXY(i, (angle < 0 ? angle + TAU : angle) / TAU, (Math.hypot(x, y) - inner) / (outer - inner));
  }
  uv.needsUpdate = true;
  return geometry;
}

// ============================================================================ сцена гермодверей

const DOOR_RADIUS = 1.9;
const HINGE_X = -1.95;
const DOOR_FRONT = 0.56;
const LATCH_LOCKED = 1.72;
const LATCH_OPEN = 1.22;

/** Параметри ефектів подій для 3D-сцени. */
const FX_SETTINGS = Object.freeze({
  blackout: { duration: 3.2 },
  alarm: { duration: 4.5, tint: 0xff2a1a, tintAmount: 0.3, shake: 0.06 },
  water: { duration: 5, tint: 0x3d8cff, tintAmount: 0.25, particles: { rise: -3.4, color: 0xd2ebff, size: 5, stretch: 3, spread: 0.06, opacity: 1, box: [[-3.4, -3, 1.2], [6.8, 7.5, 2.4]] } },
  fire: { duration: 6, tint: 0xff7a2a, tintAmount: 0.28, flicker: true, particles: { rise: 0.55, color: 0x6a5a4e, size: 38, stretch: 1, spread: 0.45, opacity: 0.45, box: [[-6, -3, 0.5], [12, 7, 4]] } },
  steam: { duration: 6, tint: 0xc9d3dc, tintAmount: 0.3, fog: 0.035, particles: { rise: 0.35, color: 0xb9c2cc, size: 42, stretch: 1, spread: 0.6, opacity: 0.22, box: [[-6, -3, 0.5], [12, 7, 4]] } },
  sick: { duration: 5.5, tint: 0x7dff6a, tintAmount: 0.32, fog: 0.03, particles: { rise: 0.18, color: 0x9be37a, size: 42, stretch: 1, spread: 0.7, opacity: 0.16, box: [[-6, -3, 0.5], [12, 7, 4]] } },
  quake: { duration: 2.6, shake: 0.32, ash: 0.9 },
  good: { duration: 4.5, tint: 0xffd58a, tintAmount: 0.22, interior: 160 },
  radio: { duration: 4, tint: 0x4f9dff, tintAmount: 0.15, leds: 0x4fa8ff },
});

class BunkerScene {
  constructor(canvas, level = 'auto') {
    this.canvas = canvas;
    this.running = false;
    this.contextLost = false;
    this.time = 0;
    this.last = 0;
    this.phase = 'auth';
    this.disposers = [];

    const coarse = Boolean(coarsePointerQuery && coarsePointerQuery.matches);
    const lowEnd = coarse || (navigator.hardwareConcurrency || 8) <= 4;
    const preset = qualityPreset(level, lowEnd);
    this.quality = {
      ...preset,
      lowEnd: lowEnd || level === 'low',
      sumDt: 0,
      frames: 0,
      goodWindows: 0,
      slowWindows: 0,
      degraded: 0,
      warmup: 2,
    };
    this.onTooSlow = null;
    this.fx = null;
    this.themeColor = new THREE.Color(0xffffff);
    this.themeMix = 0;
    this.themeTarget = 0;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: preset.antialias,
      alpha: false,
      powerPreference: lowEnd ? 'low-power' : 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(this.quality.ratio);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = preset.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 60);
    this.cameraBase = new THREE.Vector3(0, 0.25, 10);
    this.cameraTarget = new THREE.Vector3(0, 0.35, 0);
    this.pointer = { x: 0, y: 0 };
    this.parallax = { x: 0, y: 0 };
    this.orientationBase = null;
    this.shake = 0;

    // Поточні (інтерпольовані) значення освітлення
    this.current = {};
    this.target = PRESETS.auth;
    COLOR_KEYS.forEach((key) => { this.current[key] = new THREE.Color(PRESETS.auth[key]); });
    NUMBER_KEYS.forEach((key) => { this.current[key] = PRESETS.auth[key]; });
    this.tmpColor = new THREE.Color();

    // Двері: кут, засови (0 — висунуті назад, 1 — замкнено), вентиль
    this.door = { angle: 0, velocity: 0, latch: 1, wheel: 0, wheelVelocity: 0, queue: [], goal: { angle: 0, locked: true } };

    this.noise = createNoise(1337);
    this.buildMaterials();
    this.buildEnvironment();
    this.buildRoom();
    this.buildDoor();
    this.buildBeacon();
    this.buildProps();
    this.buildLights();
    this.buildParticles();
    this.buildFxParticles();

    this.scene.background = new THREE.Color(PRESETS.auth.fogColor);
    this.scene.fog = new THREE.FogExp2(PRESETS.auth.fogColor, PRESETS.auth.fogDensity);

    this.frame = this.frame.bind(this);
    this.onResize = this.onResize.bind(this);
    this.onPointer = this.onPointer.bind(this);
    this.onOrientation = this.onOrientation.bind(this);
    this.onContextLost = this.onContextLost.bind(this);
    this.onContextRestored = this.onContextRestored.bind(this);

    window.addEventListener('resize', this.onResize, { passive: true });
    window.addEventListener('pointermove', this.onPointer, { passive: true });
    window.addEventListener('deviceorientation', this.onOrientation, { passive: true });
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    this.onResize();
    this.applyPhase('auth', { instant: true });
  }

  // -------------------------------------------------------------- матеріали

  buildMaterials() {
    const r = this.renderer;
    const steel = paintSteel(this.noise, 512);
    const concrete = paintConcrete(this.noise, 512);
    const textures = [];
    const make = (canvas, colorSpace, rx, ry) => {
      const texture = setColorMapDefaults(new THREE.CanvasTexture(canvas), r, colorSpace);
      texture.repeat.set(rx, ry);
      textures.push(texture);
      return texture;
    };
    const steelSet = (rx, ry) => ({
      map: make(steel.albedo, THREE.SRGBColorSpace, rx, ry),
      roughnessMap: make(steel.rough, THREE.NoColorSpace, rx, ry),
      bumpMap: make(steel.albedo, THREE.NoColorSpace, rx, ry),
    });

    this.materials = {
      doorSteel: new THREE.MeshStandardMaterial({ ...steelSet(6, 1), metalness: 0.92, roughness: 1, bumpScale: 1.6, color: 0xc9ced6 }),
      frameSteel: new THREE.MeshStandardMaterial({ ...steelSet(10, 1), metalness: 0.88, roughness: 1, bumpScale: 1.4, color: 0x9da4ad }),
      partSteel: new THREE.MeshStandardMaterial({ ...steelSet(1, 1), metalness: 0.95, roughness: 0.85, bumpScale: 1.2, color: 0xd8dde3 }),
      darkSteel: new THREE.MeshStandardMaterial({ ...steelSet(1, 1), metalness: 0.85, roughness: 1, bumpScale: 1.2, color: 0x5d636b }),
      pipe: new THREE.MeshStandardMaterial({ ...steelSet(8, 1), metalness: 0.55, roughness: 1, bumpScale: 1, color: 0x5f7a66 }),
      redPaint: new THREE.MeshStandardMaterial({ ...steelSet(1, 1), metalness: 0.35, roughness: 1, bumpScale: 0.8, color: 0xb3261e }),
      hazard: new THREE.MeshStandardMaterial({ map: make(paintHazard(128), THREE.SRGBColorSpace, 26, 1), metalness: 0.2, roughness: 0.75 }),
      trefoil: new THREE.MeshStandardMaterial({ map: setColorMapDefaults(new THREE.CanvasTexture(paintTrefoil(128)), r, THREE.SRGBColorSpace), metalness: 0.3, roughness: 0.6 }),
      wall: new THREE.MeshStandardMaterial({
        map: make(concrete.albedo, THREE.SRGBColorSpace, 0.25, 0.25),
        roughnessMap: make(concrete.rough, THREE.NoColorSpace, 0.25, 0.25),
        bumpMap: make(concrete.albedo, THREE.NoColorSpace, 0.25, 0.25),
        bumpScale: 2.2,
        metalness: 0,
        roughness: 1,
        color: 0xe2ddd6,
      }),
      floor: new THREE.MeshStandardMaterial({
        map: make(concrete.albedo, THREE.SRGBColorSpace, 5, 2),
        roughnessMap: make(concrete.rough, THREE.NoColorSpace, 5, 2),
        bumpMap: make(concrete.albedo, THREE.NoColorSpace, 5, 2),
        bumpScale: 2,
        metalness: 0,
        roughness: 1,
        color: 0x8e8a84,
      }),
      tunnel: new THREE.MeshStandardMaterial({
        map: make(concrete.albedo, THREE.SRGBColorSpace, 3, 2),
        metalness: 0,
        roughness: 0.95,
        color: 0x8a8680,
        side: THREE.BackSide,
      }),
      tunnelEnd: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe3b5), fog: false }),
      lens: new THREE.MeshStandardMaterial({ color: 0xff2414, emissive: 0xff2414, emissiveIntensity: 0.2, transparent: true, opacity: 0.72, roughness: 0.25, metalness: 0 }),
      led: new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x3dff8a, emissiveIntensity: 2, roughness: 0.4 }),
    };
    this.textures = textures;
  }

  buildEnvironment() {
    if (this.envTarget) this.envTarget.dispose();
    const envScene = new THREE.Scene();
    const room = new THREE.Mesh(new THREE.BoxGeometry(20, 10, 20), new THREE.MeshBasicMaterial({ color: 0x15171b, side: THREE.BackSide }));
    envScene.add(room);
    const panel = (w, h, color, x, y, z, ry, rx = 0) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, 0);
      envScene.add(mesh);
    };
    panel(6, 1.2, new THREE.Color(3.2, 2.7, 2.1), -3, 4.6, 3, 0, Math.PI / 2);
    panel(1, 6, new THREE.Color(0.9, 1.1, 1.6), 9.5, 1, 0, -Math.PI / 2);
    panel(8, 3, new THREE.Color(0.25, 0.22, 0.2), 0, -4.8, 2, 0, -Math.PI / 2);
    panel(3, 3, new THREE.Color(1.4, 1.2, 1.0), 0, 1, 9.8, Math.PI);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = pmrem.fromScene(envScene, 0.035);
    pmrem.dispose();
    disposeObject(envScene);
    this.scene.environment = this.envTarget.texture;
  }

  // -------------------------------------------------------------- геометрія

  buildRoom() {
    const m = this.materials;
    // Стіна з круглим отвором під двері
    const shape = new THREE.Shape();
    shape.moveTo(-16, -3.05);
    shape.lineTo(16, -3.05);
    shape.lineTo(16, 9);
    shape.lineTo(-16, 9);
    shape.closePath();
    const hole = new THREE.Path();
    hole.absarc(0, 0, 1.94, 0, TAU, true);
    shape.holes.push(hole);
    const wall = new THREE.Mesh(new THREE.ShapeGeometry(shape, 48), m.wall);
    wall.receiveShadow = true;
    this.scene.add(wall);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(32, 14), m.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -3.05, 7);
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Тунель за дверима і освітлене приміщення в глибині
    const tunnel = new THREE.Mesh(new THREE.CylinderGeometry(1.94, 1.94, 6, 40, 1, true), m.tunnel);
    tunnel.rotation.x = Math.PI / 2;
    tunnel.position.z = -3.7;
    this.scene.add(tunnel);
    const end = new THREE.Mesh(new THREE.CircleGeometry(1.94, 40), m.tunnelEnd);
    end.position.z = -6.6;
    this.scene.add(end);
    this.tunnelEnd = end;
  }

  buildDoor() {
    const m = this.materials;
    const frame = new THREE.Group();
    this.scene.add(frame);

    const frameProfile = [
      [1.94, -0.7], [1.94, 0.3], [1.99, 0.38], [2.08, 0.42], [2.62, 0.42], [2.74, 0.36], [2.86, 0.18], [2.92, 0.0],
    ];
    const frameMesh = new THREE.Mesh(latheZ(frameProfile, 128), m.frameSteel);
    frameMesh.material.side = THREE.DoubleSide;
    frameMesh.castShadow = true;
    frameMesh.receiveShadow = true;
    frame.add(frameMesh);

    const hazard = new THREE.Mesh(polarRing(2.12, 2.5, 128), m.hazard);
    hazard.position.z = 0.423;
    hazard.receiveShadow = true;
    frame.add(hazard);

    const rivetGeometry = new THREE.SphereGeometry(0.045, 10, 6, 0, TAU, 0, Math.PI / 2);
    rivetGeometry.rotateX(Math.PI / 2);
    const placeRing = (mesh, count, radius, z) => {
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < count; i += 1) {
        const a = (i / count) * TAU;
        matrix.makeTranslation(Math.cos(a) * radius, Math.sin(a) * radius, z);
        mesh.setMatrixAt(i, matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };
    const frameRivets = new THREE.InstancedMesh(rivetGeometry, m.partSteel, 40);
    placeRing(frameRivets, 40, 2.56, 0.42);
    frame.add(frameRivets);

    // Скоби-приймачі засовів на рамі
    this.latchAngles = [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4];
    const receiverGeometry = new THREE.BoxGeometry(0.34, 0.36, 0.26);
    this.latchAngles.forEach((a) => {
      const block = new THREE.Mesh(receiverGeometry, m.darkSteel);
      block.position.set(Math.cos(a) * 2.32, Math.sin(a) * 2.32, 0.55);
      block.rotation.z = a;
      block.castShadow = true;
      frame.add(block);
    });

    // Петлі
    const hingeBlock = new THREE.BoxGeometry(0.5, 0.42, 0.3);
    const hingePin = new THREE.CylinderGeometry(0.09, 0.09, 0.6, 20);
    [-1.05, 1.05].forEach((y) => {
      const block = new THREE.Mesh(hingeBlock, m.darkSteel);
      block.position.set(-2.25, y, 0.55);
      block.castShadow = true;
      frame.add(block);
      const pin = new THREE.Mesh(hingePin, m.partSteel);
      pin.position.set(HINGE_X, y, DOOR_FRONT + 0.06);
      pin.castShadow = true;
      frame.add(pin);
    });

    // Стулка на шарнірі
    const pivot = new THREE.Group();
    pivot.position.set(HINGE_X, 0, DOOR_FRONT);
    this.scene.add(pivot);
    const door = new THREE.Group();
    door.position.set(-HINGE_X, 0, -DOOR_FRONT);
    pivot.add(door);
    this.doorPivot = pivot;

    const doorProfile = [
      [0.0001, 0.5], [1.42, 0.5], [1.47, 0.56], [1.8, 0.56], [1.86, 0.5], [DOOR_RADIUS, 0.44], [DOOR_RADIUS, 0.04], [1.84, 0.0], [0.0001, 0.0],
    ];
    const body = new THREE.Mesh(latheZ(doorProfile, 128), m.doorSteel);
    body.material.side = THREE.DoubleSide;
    body.castShadow = true;
    body.receiveShadow = true;
    door.add(body);

    const doorRivets = new THREE.InstancedMesh(rivetGeometry, m.partSteel, 28);
    placeRing(doorRivets, 28, 1.63, 0.56);
    door.add(doorRivets);

    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), m.trefoil);
    plate.position.set(0, 1.13, 0.506);
    door.add(plate);

    const arm = new THREE.BoxGeometry(0.46, 0.3, 0.1);
    [-1.05, 1.05].forEach((y) => {
      const mesh = new THREE.Mesh(arm, m.darkSteel);
      mesh.position.set(-1.72, y, 0.6);
      mesh.castShadow = true;
      door.add(mesh);
    });

    // Засови з напрямними
    this.latches = [];
    const barGeometry = new THREE.BoxGeometry(0.95, 0.17, 0.14);
    const tipGeometry = new THREE.BoxGeometry(0.16, 0.19, 0.16);
    const guideGeometry = new THREE.BoxGeometry(0.24, 0.3, 0.24);
    this.latchAngles.forEach((a) => {
      const bar = new THREE.Group();
      bar.rotation.z = a;
      const rod = new THREE.Mesh(barGeometry, m.partSteel);
      rod.castShadow = true;
      bar.add(rod);
      const tip = new THREE.Mesh(tipGeometry, m.redPaint);
      tip.position.x = -0.36;
      bar.add(tip);
      bar.position.z = 0.66;
      door.add(bar);
      this.latches.push({ group: bar, angle: a });
      const guide = new THREE.Mesh(guideGeometry, m.darkSteel);
      guide.position.set(Math.cos(a) * 1.3, Math.sin(a) * 1.3, 0.62);
      guide.rotation.z = a;
      guide.castShadow = true;
      door.add(guide);
    });

    // Центральний вентиль
    const wheel = new THREE.Group();
    wheel.position.z = 0.82;
    door.add(wheel);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.075, 18, 72), m.partSteel);
    ring.castShadow = true;
    wheel.add(ring);
    const spokeGeometry = new THREE.CylinderGeometry(0.045, 0.045, 1.7, 12);
    [0, Math.PI / 3, (2 * Math.PI) / 3].forEach((a) => {
      const spoke = new THREE.Mesh(spokeGeometry, m.partSteel);
      spoke.rotation.z = a;
      spoke.castShadow = true;
      wheel.add(spoke);
    });
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.22, 32), m.darkSteel);
    hub.rotation.x = Math.PI / 2;
    wheel.add(hub);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.08, 24), m.redPaint);
    cap.rotation.x = Math.PI / 2;
    cap.position.z = 0.14;
    wheel.add(cap);
    const knobGeometry = new THREE.SphereGeometry(0.1, 16, 12);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * TAU + Math.PI / 6;
      const knob = new THREE.Mesh(knobGeometry, m.darkSteel);
      knob.position.set(Math.cos(a) * 0.85, Math.sin(a) * 0.85, 0);
      wheel.add(knob);
    }
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.32, 20), m.darkSteel);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.66;
    door.add(shaft);
    this.wheel = wheel;
  }

  buildBeacon() {
    const m = this.materials;
    const beacon = new THREE.Group();
    beacon.position.set(0, 3.0, 0.3);
    this.scene.add(beacon);
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 0.62), m.darkSteel);
    bracket.castShadow = true;
    beacon.add(bracket);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.25, 0.16, 28), m.darkSteel);
    base.position.set(0, 0.14, 0.12);
    beacon.add(base);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.19, 0.2, 28, 1, true), m.lens);
    lens.position.set(0, 0.32, 0.12);
    beacon.add(lens);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.18, 28, 14, 0, TAU, 0, Math.PI / 2), m.lens);
    dome.position.set(0, 0.42, 0.12);
    beacon.add(dome);
    const cageRing = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.012, 8, 40), m.partSteel);
    cageRing.rotation.x = Math.PI / 2;
    cageRing.position.set(0, 0.36, 0.12);
    beacon.add(cageRing);
    const cageBar = new THREE.CylinderGeometry(0.01, 0.01, 0.36, 6);
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * TAU + Math.PI / 4;
      const bar = new THREE.Mesh(cageBar, m.partSteel);
      bar.position.set(Math.cos(a) * 0.2, 0.4, 0.12 + Math.sin(a) * 0.2);
      beacon.add(bar);
    }

    // Обертовий відбивач: два прожектори та два об'ємні промені
    const rotor = new THREE.Group();
    rotor.position.set(0, 0.32, 0.12);
    beacon.add(rotor);
    const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.22), m.partSteel);
    rotor.add(reflector);
    this.beaconRotor = rotor;
    this.beaconLights = [];
    this.beaconBeams = [];
    [1, -1].forEach((side) => {
      const spot = new THREE.SpotLight(0xff2414, 0, 14, 0.36, 0.45, 2);
      spot.position.set(0, 0, 0);
      spot.target.position.set(side * 4, -1.4, 0);
      rotor.add(spot);
      rotor.add(spot.target);
      this.beaconLights.push(spot);
      const beam = this.createVolumeCone(4.2, 1.05, 0xff2414);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(side * 4, -1.4, 0).normalize());
      rotor.add(beam);
      this.beaconBeams.push(beam);
    });
    this.beaconGlow = new THREE.PointLight(0xff2414, 0, 6, 2);
    this.beaconGlow.position.set(0, 3.35, 0.7);
    this.scene.add(this.beaconGlow);
  }

  buildProps() {
    const m = this.materials;
    // Труби
    const pipes = [
      { points: [[3.45, -3.2, 0.3], [3.45, 1.7, 0.3], [3.6, 2.3, 0.3], [4.3, 2.5, 0.3], [9, 2.5, 0.3]], radius: 0.14 },
      { points: [[-3.6, -3.2, 0.25], [-3.6, 3.5, 0.25], [-3.9, 4.1, 0.25], [-4.6, 4.25, 0.25], [-12, 4.25, 0.25]], radius: 0.11 },
      { points: [[-4.15, -3.2, 0.22], [-4.15, 2.6, 0.22], [-4.4, 3.1, 0.22], [-5, 3.25, 0.22], [-12, 3.25, 0.22]], radius: 0.08 },
    ];
    const clampGeometry = new THREE.TorusGeometry(1, 0.22, 8, 24);
    pipes.forEach(({ points, radius }) => {
      const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.1);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 120, radius, 14, false), m.pipe);
      tube.castShadow = true;
      tube.receiveShadow = true;
      this.scene.add(tube);
      for (let i = 1; i < 8; i += 1) {
        const t = i / 8;
        const point = curve.getPointAt(t);
        const tangent = curve.getTangentAt(t);
        const ring = new THREE.Mesh(clampGeometry, m.darkSteel);
        ring.scale.setScalar(radius * 1.12);
        ring.position.copy(point);
        ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tangent);
        this.scene.add(ring);
      }
    });

    // Вентилі на трубах
    this.valves = [];
    const valve = (x, y, z, size, speed) => {
      const group = new THREE.Group();
      group.position.set(x, y, z);
      this.scene.add(group);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 12), m.darkSteel);
      stem.rotation.x = Math.PI / 2;
      stem.position.z = -0.12;
      group.add(stem);
      const wheel = new THREE.Group();
      group.add(wheel);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(size, size * 0.14, 10, 40), m.redPaint);
      ring.castShadow = true;
      wheel.add(ring);
      const spoke = new THREE.CylinderGeometry(size * 0.08, size * 0.08, size * 2, 8);
      [0, Math.PI / 2].forEach((a) => {
        const mesh = new THREE.Mesh(spoke, m.redPaint);
        mesh.rotation.z = a;
        wheel.add(mesh);
      });
      this.valves.push({ wheel, speed });
    };
    valve(3.45, 0.1, 0.62, 0.3, 1);
    valve(-3.6, 1.4, 0.55, 0.24, -1.3);

    // Щиток зі світлодіодами стану
    const panel = new THREE.Group();
    panel.position.set(4.65, -0.4, 0.1);
    this.scene.add(panel);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.2, 0.2), m.darkSteel);
    box.castShadow = true;
    panel.add(box);
    const slotGeometry = new THREE.BoxGeometry(0.6, 0.03, 0.02);
    for (let i = 0; i < 5; i += 1) {
      const slot = new THREE.Mesh(slotGeometry, m.frameSteel);
      slot.position.set(0, -0.45 + i * 0.09, 0.105);
      panel.add(slot);
    }
    this.leds = [];
    const ledGeometry = new THREE.SphereGeometry(0.045, 14, 10);
    for (let i = 0; i < 3; i += 1) {
      const led = new THREE.Mesh(ledGeometry, m.led.clone());
      led.position.set(-0.22 + i * 0.22, 0.35, 0.11);
      panel.add(led);
      this.leds.push(led);
    }
  }

  buildLights() {
    const p = PRESETS.auth;
    this.hemi = new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemiIntensity);
    this.scene.add(this.hemi);

    const key = new THREE.SpotLight(p.keyColor, p.keyIntensity, 0, 0.46, 0.65, 2);
    key.position.set(-3.6, 6.2, 4.6);
    key.target.position.set(0.4, -0.5, 0.2);
    key.castShadow = this.quality.shadows;
    const shadowSize = this.quality.shadowSize;
    key.shadow.mapSize.set(shadowSize, shadowSize);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 22;
    this.scene.add(key);
    this.scene.add(key.target);
    this.key = key;

    this.fill = new THREE.PointLight(p.fillColor, p.fillIntensity, 0, 2);
    this.fill.position.set(5.5, 1.2, 4.5);
    this.scene.add(this.fill);

    this.interior = new THREE.PointLight(0xffe2b0, 0, 0, 2);
    this.interior.position.set(0, 0.2, -1.6);
    this.scene.add(this.interior);

    // Об'ємний промінь від стельової лампи
    const dir = key.target.position.clone().sub(key.position).normalize();
    this.lightDir = dir;
    const shaft = this.createVolumeCone(10.5, 3.1, p.shaftColor);
    shaft.position.copy(key.position);
    shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    this.scene.add(shaft);
    this.shaft = shaft;

    // Корпус лампи (видимий край кадру)
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.42, 0.34, 24, 1, true), this.materials.darkSteel);
    lamp.position.copy(key.position);
    lamp.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    this.scene.add(lamp);
  }

  createVolumeCone(length, radius, color) {
    const geometry = new THREE.ConeGeometry(radius, length, 40, 1, true);
    geometry.translate(0, -length / 2, 0);
    // ConeGeometry має вершину вгорі (+Y): після зсуву вершина в (0,0,0), основа — у -length по Y
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uIntensity: { value: 0 },
        uTime: { value: 0 },
        uLength: { value: length },
      },
      vertexShader: VOLUME_VERTEX,
      fragmentShader: VOLUME_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 5;
    mesh.frustumCulled = false;
    return mesh;
  }

  buildParticles() {
    const box = { min: new THREE.Vector3(-7.5, -3, 0.15), size: new THREE.Vector3(15, 8.5, 6.5) };
    const make = (count, seed, opts) => {
      const rand = mulberry32(seed);
      const positions = new Float32Array(count * 3);
      const seeds = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) {
        positions[i * 3] = box.min.x + rand() * box.size.x;
        positions[i * 3 + 1] = box.min.y + rand() * box.size.y;
        positions[i * 3 + 2] = box.min.z + rand() * box.size.z;
        seeds[i * 3] = rand();
        seeds[i * 3 + 1] = rand();
        seeds[i * 3 + 2] = rand();
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
      const material = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uSize: { value: opts.size },
          uPixelRatio: { value: this.renderer.getPixelRatio() },
          uOpacity: { value: 0 },
          uFall: { value: opts.fall },
          uBoxMin: { value: box.min.clone() },
          uBoxSize: { value: box.size.clone() },
          uLightPos: { value: this.key.position.clone() },
          uLightDir: { value: this.lightDir.clone() },
          uLightCos: { value: Math.cos(this.key.angle * 0.8) },
          uBeam: { value: opts.beam },
          uColor: { value: new THREE.Color(opts.color) },
        },
        vertexShader: PARTICLE_VERTEX,
        fragmentShader: PARTICLE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const points = new THREE.Points(geometry, material);
      points.frustumCulled = false;
      points.renderOrder = 6;
      this.scene.add(points);
      return { points, material, geometry, count };
    };
    const factor = this.quality.particles;
    this.dust = make(Math.round(1400 * factor), 21, { size: 2.6, fall: 0, beam: 1.6, color: 0xffd7a8, additive: true });
    this.ash = make(Math.round(700 * factor), 42, { size: 9, fall: 1, beam: 0, color: 0xa3a3a3, additive: false });
  }

  /** Окрема система частинок для ефектів подій (дим, вода, отруйний туман); прихована, доки ефект не грає. */
  buildFxParticles() {
    const count = Math.max(80, Math.round(900 * this.quality.particles));
    const rand = mulberry32(4242);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = rand();
      positions[i * 3 + 1] = rand();
      positions[i * 3 + 2] = rand();
      seeds[i * 3] = rand();
      seeds[i * 3 + 1] = rand();
      seeds[i * 3 + 2] = rand();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    const unit = positions.slice();
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSize: { value: 10 },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
        uOpacity: { value: 0 },
        uRise: { value: 0.5 },
        uSpread: { value: 0.3 },
        uStretch: { value: 1 },
        uBoxMin: { value: new THREE.Vector3() },
        uBoxSize: { value: new THREE.Vector3(1, 1, 1) },
        uColor: { value: new THREE.Color(0xffffff) },
      },
      vertexShader: FX_VERTEX,
      fragmentShader: FX_FRAGMENT,
      transparent: true,
      depthWrite: false,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = 7;
    points.visible = false;
    this.scene.add(points);
    this.fxParticles = { points, material, geometry, unit, count };
  }

  /** Розміщує частинки ефекту в межах коробки [min, size] (позиції зберігаються в одиничному кубі). */
  placeFxParticles(box) {
    const { geometry, unit, material } = this.fxParticles;
    const [min, size] = box;
    const attr = geometry.getAttribute('position');
    for (let i = 0; i < unit.length; i += 3) {
      attr.array[i] = min[0] + unit[i] * size[0];
      attr.array[i + 1] = min[1] + unit[i + 1] * size[1];
      attr.array[i + 2] = min[2] + unit[i + 2] * size[2];
    }
    attr.needsUpdate = true;
    material.uniforms.uBoxMin.value.set(min[0], min[1], min[2]);
    material.uniforms.uBoxSize.value.set(size[0], size[1], size[2]);
  }

  /** Запускає ефект події (blackout | alarm | water | fire | steam | sick | quake | good | radio). */
  playFx(kind) {
    const settings = FX_SETTINGS[kind];
    if (!settings) return false;
    const scale = motionScale() < 1 ? 0.6 : 1;
    this.fx = { kind, settings, time: 0, duration: settings.duration * scale };
    const particles = settings.particles;
    if (particles && this.fxParticles) {
      const u = this.fxParticles.material.uniforms;
      this.placeFxParticles(particles.box);
      u.uRise.value = particles.rise;
      u.uColor.value.setHex(particles.color);
      u.uSize.value = particles.size;
      u.uStretch.value = particles.stretch;
      u.uSpread.value = particles.spread;
      u.uTime.value = 0;
    }
    if (settings.shake) this.shake = Math.max(this.shake, settings.shake * motionScale());
    if (!this.running && !this.contextLost) this.renderer.render(this.scene, this.camera);
    return true;
  }

  /** Накладає активний ефект події та тонування теми катастрофи поверх освітлення фази. */
  applyFx(dt) {
    // Тема катастрофи: легке тонування туману й розсіяного світла
    this.themeMix += (this.themeTarget - this.themeMix) * damp(dt, 1.2);
    if (this.themeMix > 0.002) {
      this.scene.fog.color.lerp(this.themeColor, this.themeMix);
      this.scene.background.copy(this.scene.fog.color);
      this.hemi.color.lerp(this.themeColor, this.themeMix * 0.8);
    }

    const fx = this.fx;
    const points = this.fxParticles ? this.fxParticles.points : null;
    if (!fx) {
      if (points) points.visible = false;
      return;
    }
    fx.time += dt;
    const { settings } = fx;
    const fadeIn = clamp(fx.time / 0.35, 0, 1);
    const fadeOut = clamp((fx.duration - fx.time) / 1.2, 0, 1);
    const strength = Math.min(fadeIn, fadeOut);
    if (fx.time >= fx.duration) {
      this.fx = null;
      if (points) points.visible = false;
      return;
    }
    const t = this.time;

    if (settings.tint) {
      this.tmpColor.setHex(settings.tint);
      const amount = settings.tintAmount * strength;
      this.scene.fog.color.lerp(this.tmpColor, amount);
      this.scene.background.copy(this.scene.fog.color);
      this.hemi.color.lerp(this.tmpColor, amount * 1.4);
      this.fill.color.lerp(this.tmpColor, amount);
    }
    if (settings.fog) this.scene.fog.density += settings.fog * strength;

    if (fx.kind === 'blackout' || settings.flicker) {
      // Нерегулярні провали світла: сума синусоїд різних частот із порогом
      const n = Math.sin(t * 37.1) * 0.5 + Math.sin(t * 13.7 + 1.3) * 0.35 + Math.sin(t * 61.9 + 0.4) * 0.15;
      const base = fx.kind === 'blackout' ? (n > 0.15 ? 0.06 : 1) : 0.75 + 0.25 * Math.sin(t * 23.0);
      const level = lerp(1, base, strength);
      this.key.intensity *= level;
      this.hemi.intensity *= lerp(1, Math.max(0.15, base), strength);
      this.fill.intensity *= level;
      this.shaft.material.uniforms.uIntensity.value *= level;
      if (settings.flicker) {
        this.fill.color.lerp(this.tmpColor.setHex(0xff8a3a), 0.5 * strength);
        this.fill.intensity += 40 * strength * (0.6 + 0.4 * Math.sin(t * 17.0));
      }
    }

    if (fx.kind === 'alarm') {
      const wave = 0.5 + 0.5 * Math.sin(t * 9.0);
      const level = strength * (0.35 + 0.65 * wave);
      this.tmpColor.setHex(0xff2414);
      this.beaconLights.forEach((light) => {
        light.color.copy(this.tmpColor);
        light.intensity = Math.max(light.intensity, level * 160);
      });
      this.beaconBeams.forEach((beam) => {
        beam.material.uniforms.uColor.value.copy(this.tmpColor);
        beam.material.uniforms.uIntensity.value = Math.max(beam.material.uniforms.uIntensity.value, level * 0.9);
      });
      this.beaconRotor.rotation.y += dt * 4 * strength * motionScale();
      this.materials.lens.emissive.copy(this.tmpColor);
      this.materials.lens.emissiveIntensity = Math.max(this.materials.lens.emissiveIntensity, level * 4);
    }

    if (settings.interior) {
      this.interior.intensity += settings.interior * strength;
      this.materials.tunnelEnd.color.multiplyScalar(1 + 1.6 * strength);
    }

    if (settings.leds) {
      this.leds.forEach((led, i) => {
        led.material.emissive.setHex(settings.leds);
        led.material.emissiveIntensity = 2.6 * strength * (Math.sin(t * 11 + i * 2.1) > 0 ? 1 : 0.1);
      });
    }

    if (settings.ash) {
      const ashU = this.ash.material.uniforms;
      ashU.uOpacity.value = Math.max(ashU.uOpacity.value, settings.ash * strength);
      this.ash.points.visible = true;
      if (fx.time < 1.2) this.shake = Math.max(this.shake, settings.shake * (1 - fx.time / 1.2) * motionScale());
    }

    if (points) {
      const particles = settings.particles;
      points.visible = Boolean(particles);
      if (particles) {
        const u = this.fxParticles.material.uniforms;
        u.uTime.value = fx.time * motionScale();
        u.uOpacity.value = particles.opacity * strength;
      }
    }
  }

  /** Тонування під тему катастрофи (null — без тонування). */
  setTheme(category) {
    const tint = category ? THEME_TINTS[category] : null;
    if (tint) {
      this.themeColor.setHex(tint).multiplyScalar(0.35);
      this.themeTarget = 0.18;
    } else {
      this.themeTarget = 0;
    }
  }

  // -------------------------------------------------------------- фази

  applyPhase(phase, { instant = false } = {}) {
    const previous = this.phase;
    this.phase = phase;
    this.target = PRESETS[phase] || PRESETS.discussion;
    if (instant) {
      COLOR_KEYS.forEach((key) => this.current[key].setHex(this.target[key]));
      NUMBER_KEYS.forEach((key) => { this.current[key] = this.target[key]; });
    }

    const goal = DOOR_TARGETS[phase] || DOOR_TARGETS.discussion;
    const d = this.door;
    if (instant) {
      d.queue = [];
      d.goal = { ...goal };
      d.angle = goal.angle;
      d.velocity = 0;
      d.latch = goal.locked ? 1 : 0;
      return;
    }
    if (phase === 'started') {
      const settledClosed = d.angle < 0.002 && d.latch > 0.999 && Math.abs(d.velocity) < 0.01 && d.goal.angle === 0 && d.goal.locked;
      // Двері вже зачинені: показуємо повний цикл «відкрити засови → прочинити → загерметизувати»
      d.queue = settledClosed ? [{ angle: 0.22, locked: false }, { angle: 0, locked: true }] : [{ angle: 0, locked: true }];
      d.goal = d.queue.shift();
      return;
    }
    if (previous === phase && d.goal.angle === goal.angle && d.goal.locked === goal.locked) return;
    d.queue = [];
    d.goal = { ...goal };
  }

  updateDoor(dt) {
    const d = this.door;
    const goal = d.goal;
    const unlockRate = 1 / 1.5;
    const wantOpen = goal.angle > 0.001 || !goal.locked;
    let wheelDrive = 0;

    if (wantOpen) {
      if (d.latch > 0) {
        d.latch = Math.max(0, d.latch - dt * unlockRate);
        wheelDrive = -2.8;
      }
      if (d.latch === 0) this.springDoor(dt, goal.angle);
      else this.springDoor(dt, 0);
    } else if (d.angle > 0.002 || Math.abs(d.velocity) > 0.02) {
      this.springDoor(dt, 0);
      if (d.angle < 0.002 && Math.abs(d.velocity) < 0.05) {
        d.angle = 0;
        d.velocity = 0;
        this.shake = Math.max(this.shake, 0.05);
      }
    } else if (goal.locked && d.latch < 1) {
      d.angle = 0;
      d.velocity = 0;
      d.latch = Math.min(1, d.latch + dt * unlockRate);
      wheelDrive = 2.8;
      if (d.latch === 1) this.shake = Math.max(this.shake, 0.08);
    }

    const reached = Math.abs(d.angle - goal.angle) < 0.003 && Math.abs(d.velocity) < 0.03 && d.latch === (goal.locked ? 1 : 0);
    if (reached && d.queue.length) d.goal = d.queue.shift();

    const idle = this.current.wheelIdle * motionScale();
    const targetVelocity = wheelDrive !== 0 ? wheelDrive : idle;
    d.wheelVelocity += (targetVelocity - d.wheelVelocity) * damp(dt, wheelDrive !== 0 ? 6 : 1.5);
    d.wheel += d.wheelVelocity * dt;

    this.doorPivot.rotation.y = -d.angle;
    this.wheel.rotation.z = d.wheel;
    const ease = d.latch * d.latch * (3 - 2 * d.latch);
    const radius = lerp(LATCH_OPEN, LATCH_LOCKED, ease);
    this.latches.forEach(({ group, angle }) => {
      group.position.x = Math.cos(angle) * radius;
      group.position.y = Math.sin(angle) * radius;
    });
  }

  springDoor(dt, target) {
    const d = this.door;
    const k = 5.5;
    const c = 2 * Math.sqrt(k) * 1.05;
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let i = 0; i < steps; i += 1) {
      d.velocity += (k * (target - d.angle) - c * d.velocity) * h;
      d.angle += d.velocity * h;
    }
    if (d.angle < 0) {
      d.angle = 0;
      d.velocity = 0;
    }
  }

  // -------------------------------------------------------------- кадр

  update(dt) {
    const t = this.time;
    const cur = this.current;
    const tgt = this.target;
    const k = damp(dt, 2.2);
    COLOR_KEYS.forEach((key) => cur[key].lerp(this.tmpColor.setHex(tgt[key]), k));
    NUMBER_KEYS.forEach((key) => { cur[key] += (tgt[key] - cur[key]) * k; });

    const pulseWave = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * 5.5), 2);
    const pulse = lerp(1, pulseWave, cur.pulse);

    this.renderer.toneMappingExposure = cur.exposure;
    this.scene.environmentIntensity = cur.envIntensity;
    this.scene.background.copy(cur.fogColor);
    this.scene.fog.color.copy(cur.fogColor);
    this.scene.fog.density = cur.fogDensity;

    this.key.color.copy(cur.keyColor);
    this.key.intensity = cur.keyIntensity * lerp(1, 0.75 + 0.25 * pulseWave, cur.pulse);
    this.hemi.color.copy(cur.hemiSky);
    this.hemi.groundColor.copy(cur.hemiGround);
    this.hemi.intensity = cur.hemiIntensity * pulse;
    this.fill.color.copy(cur.fillColor);
    this.fill.intensity = cur.fillIntensity * pulse;

    const openness = clamp(this.door.angle / 1.45, 0, 1);
    this.interior.intensity = cur.interior * Math.max(openness, 0.04) * 1.2;
    this.materials.tunnelEnd.color.setRGB(1, 0.89, 0.71).multiplyScalar(0.15 + openness * 2.2 + cur.interior / 300);

    // Маячок
    const beaconLevel = cur.beacon * pulse;
    this.beaconRotor.rotation.y += dt * cur.beaconSpeed * motionScale();
    this.beaconLights.forEach((light) => {
      light.color.copy(cur.beaconColor);
      light.intensity = beaconLevel * 140;
    });
    this.beaconBeams.forEach((beam) => {
      beam.material.uniforms.uColor.value.copy(cur.beaconColor);
      beam.material.uniforms.uIntensity.value = beaconLevel * 0.8;
      beam.material.uniforms.uTime.value = t;
    });
    this.beaconGlow.color.copy(cur.beaconColor);
    this.beaconGlow.intensity = beaconLevel * 14;
    this.materials.lens.color.copy(cur.beaconColor);
    this.materials.lens.emissive.copy(cur.beaconColor);
    this.materials.lens.emissiveIntensity = 0.15 + beaconLevel * 3.5;

    // Промінь лампи
    const shaftUniforms = this.shaft.material.uniforms;
    shaftUniforms.uColor.value.copy(cur.shaftColor);
    shaftUniforms.uIntensity.value = cur.shaftIntensity * lerp(1, 0.6 + 0.4 * pulseWave, cur.pulse);
    shaftUniforms.uTime.value = t;

    // Частинки
    const pt = (t % 3600) * motionScale();
    const dustU = this.dust.material.uniforms;
    dustU.uTime.value = pt;
    dustU.uOpacity.value = cur.dust;
    dustU.uColor.value.copy(cur.dustColor);
    const ashU = this.ash.material.uniforms;
    ashU.uTime.value = pt;
    ashU.uOpacity.value = cur.ash;
    this.dust.points.visible = cur.dust > 0.01;
    this.ash.points.visible = cur.ash > 0.01;

    // Світлодіоди
    const blink = cur.ledBlink > 0.5 ? (Math.sin(t * 7) > 0 ? 1 : 0.15) : 1;
    this.leds.forEach((led, i) => {
      led.material.emissive.copy(cur.ledColor);
      const stagger = cur.ledBlink > 0.5 ? (Math.sin(t * 7 + i * 2.1) > 0 ? 1 : 0.15) : blink;
      led.material.emissiveIntensity = 2.2 * stagger * (i === 2 ? 0.6 + 0.4 * Math.sin(t * 1.3) : 1);
    });

    this.valves.forEach(({ wheel, speed }) => {
      wheel.rotation.z += dt * speed * cur.wheelIdle * 1.6 * motionScale();
    });

    this.updateDoor(dt);

    // Паралакс і струс камери
    const pk = damp(dt, 3);
    this.parallax.x += (this.pointer.x - this.parallax.x) * pk;
    this.parallax.y += (this.pointer.y - this.parallax.y) * pk;
    this.shake *= Math.exp(-dt * 7);
    const amp = motionScale();
    const sx = this.shake > 0.001 ? (Math.sin(t * 61) * this.shake) * amp : 0;
    const sy = this.shake > 0.001 ? (Math.cos(t * 53) * this.shake) * amp : 0;
    this.camera.position.set(
      this.cameraBase.x + this.parallax.x * 0.7 * amp + sx,
      this.cameraBase.y + this.parallax.y * 0.4 * amp + sy,
      this.cameraBase.z,
    );
    this.camera.lookAt(this.cameraTarget.x + this.parallax.x * 0.12 * amp, this.cameraTarget.y + this.parallax.y * 0.06 * amp, 0);
    this.applyFx(dt);
  }

  frame(now) {
    if (!this.last) this.last = now;
    // Реальний час кадру (для оцінки FPS) і обмежений крок анімації
    const realDt = Math.min(1, Math.max(0, (now - this.last) / 1000));
    const dt = Math.min(0.1, realDt);
    this.last = now;
    this.time += dt;
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
    this.sampleQuality(realDt);
    if (!this.canvas.classList.contains('is-ready')) this.canvas.classList.add('is-ready');
  }

  /** Адаптивний pixelRatio: знижуємо при просіданні FPS, обережно піднімаємо при запасі. */
  sampleQuality(dt) {
    const q = this.quality;
    q.sumDt += dt;
    q.frames += 1;
    if (q.sumDt < 1.5) return;
    const avg = q.sumDt / q.frames;
    q.sumDt = 0;
    q.frames = 0;
    // Перші вікна після старту (компіляція шейдерів, завантаження) не враховуємо
    if (q.warmup > 0) {
      q.warmup -= 1;
      return;
    }
    // Автоматичний перехід у 2D: навіть мінімальні налаштування не тримають ~20 FPS кілька вікон поспіль
    const exhausted = !q.adaptive || (q.ratio <= q.minRatio && q.degraded === 1);
    if (exhausted && avg > 1 / 20) {
      q.slowWindows += 1;
      if (q.slowWindows >= 3 && typeof this.onTooSlow === 'function') {
        this.onTooSlow();
        return;
      }
    } else {
      q.slowWindows = 0;
    }
    if (!q.adaptive) return;
    if (avg > 1 / 40 && q.ratio > q.minRatio) {
      q.ratio = Math.max(q.minRatio, Math.round((q.ratio - 0.2) * 100) / 100);
      q.goodWindows = 0;
      this.applyPixelRatio();
    } else if (avg > 1 / 40 && q.degraded === 0) {
      // Уже мінімальна роздільність — вимикаємо тіні й половину частинок
      q.degraded = 1;
      this.key.castShadow = false;
      this.dust.geometry.setDrawRange(0, Math.floor(this.dust.count / 2));
      this.ash.geometry.setDrawRange(0, Math.floor(this.ash.count / 2));
    } else if (avg < 1 / 56 && q.ratio < q.maxRatio) {
      q.goodWindows += 1;
      if (q.goodWindows >= 3) {
        q.goodWindows = 0;
        q.ratio = Math.min(q.maxRatio, Math.round((q.ratio + 0.1) * 100) / 100);
        this.applyPixelRatio();
      }
    } else {
      q.goodWindows = 0;
    }
  }

  applyPixelRatio() {
    this.renderer.setPixelRatio(this.quality.ratio);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    const ratio = this.renderer.getPixelRatio();
    this.dust.material.uniforms.uPixelRatio.value = ratio;
    this.ash.material.uniforms.uPixelRatio.value = ratio;
    if (this.fxParticles) this.fxParticles.material.uniforms.uPixelRatio.value = ratio;
  }

  onResize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Підбираємо відстань так, щоб двері з маячком вміщалися і на вузьких екранах
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const fitHeight = 7.6 / 2 / Math.tan(halfFov);
    const fitWidth = (aspect < 1 ? 6.4 : 8.2) / 2 / (Math.tan(halfFov) * aspect);
    this.cameraBase.z = clamp(Math.max(fitHeight, fitWidth), 8.5, 20);
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.quality.ratio);
    this.renderer.setSize(w, h, false);
    if (this.quality.adaptive) this.quality.maxRatio = Math.min(window.devicePixelRatio || 1, 2);
    if (this.dust) {
      this.dust.material.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
      this.ash.material.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
    }
    if (this.fxParticles) this.fxParticles.material.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
    if (!this.running && !this.contextLost) this.renderer.render(this.scene, this.camera);
  }

  onPointer(event) {
    if (event.pointerType === 'touch') return;
    this.pointer.x = clamp((event.clientX / window.innerWidth) * 2 - 1, -1, 1);
    this.pointer.y = clamp(-((event.clientY / window.innerHeight) * 2 - 1), -1, 1);
  }

  onOrientation(event) {
    if (event.beta === null || event.gamma === null || event.beta === undefined) return;
    if (!this.orientationBase) this.orientationBase = { beta: event.beta, gamma: event.gamma };
    const base = this.orientationBase;
    // Повільно «забуваємо» нахил, щоб звичайне тримання телефона не зсувало сцену назавжди
    base.beta += (event.beta - base.beta) * 0.01;
    base.gamma += (event.gamma - base.gamma) * 0.01;
    this.pointer.x = clamp((event.gamma - base.gamma) / 20, -1, 1);
    this.pointer.y = clamp((event.beta - base.beta) / 20, -1, 1);
  }

  onContextLost(event) {
    event.preventDefault();
    this.contextLost = true;
    this.renderer.setAnimationLoop(null);
  }

  onContextRestored() {
    this.contextLost = false;
    this.buildEnvironment();
    if (this.running) {
      this.last = 0;
      this.renderer.setAnimationLoop(this.frame);
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    if (this.contextLost) return;
    this.last = 0;
    this.renderer.setAnimationLoop(this.frame);
  }

  stop() {
    this.running = false;
    this.renderer.setAnimationLoop(null);
  }

  dispose() {
    this.stop();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('pointermove', this.onPointer);
    window.removeEventListener('deviceorientation', this.onOrientation);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    disposeObject(this.scene);
    this.textures.forEach((texture) => texture.dispose());
    if (this.envTarget) this.envTarget.dispose();
    this.renderer.dispose();
  }
}

// ============================================================================ голограма катастрофи

let glowCanvas = null;
function glowTexture() {
  if (!glowCanvas) glowCanvas = paintGlow(64);
  const texture = new THREE.CanvasTexture(glowCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function latLonToVector(lat, lon) {
  const phi = THREE.MathUtils.degToRad(90 - lat);
  const theta = THREE.MathUtils.degToRad(lon);
  return new THREE.Vector3(Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta));
}

function tangentBasis(n) {
  const helper = Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const u = new THREE.Vector3().crossVectors(helper, n).normalize();
  const v = new THREE.Vector3().crossVectors(n, u).normalize();
  return { u, v };
}

let waveGeometryCache = null;
function waveGeometry() {
  if (waveGeometryCache) return waveGeometryCache;
  const segments = 96;
  const phi = new Float32Array((segments + 1) * 2);
  const side = new Float32Array((segments + 1) * 2);
  const position = new Float32Array((segments + 1) * 2 * 3);
  const index = [];
  for (let i = 0; i <= segments; i += 1) {
    const a = (i / segments) * TAU;
    phi[i * 2] = a;
    phi[i * 2 + 1] = a;
    side[i * 2] = 0;
    side[i * 2 + 1] = 1;
    if (i < segments) {
      const k = i * 2;
      index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aPhi', new THREE.BufferAttribute(phi, 1));
  geometry.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  geometry.setIndex(index);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.1);
  waveGeometryCache = geometry;
  return geometry;
}

class DisasterGlobe {
  constructor(host, category, controller) {
    this.host = host;
    this.controller = controller;
    this.visible = false;
    this.running = false;
    this.time = 0;
    this.last = 0;
    this.effects = null;
    this.glitch = 0;

    const wrapper = document.createElement('div');
    wrapper.className = 'scene3d-globe';
    wrapper.setAttribute('role', 'img');
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    wrapper.appendChild(canvas);
    const head = host.querySelector(':scope > .disaster__head');
    if (head) head.after(wrapper);
    else host.appendChild(wrapper);
    this.wrapper = wrapper;
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power', stencil: false });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, globeRatio()));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 20);
    this.camera.position.set(0, 0, 3.9);

    this.root = new THREE.Group();
    this.root.rotation.set(0.38, 0, -0.16);
    this.scene.add(this.root);
    this.spin = new THREE.Group();
    this.root.add(this.spin);
    this.buildBase();

    this.frame = this.frame.bind(this);
    this.resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.resize()) : null;
    if (this.resizeObserver) this.resizeObserver.observe(wrapper);
    this.intersectionObserver = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => {
        this.visible = entries.some((entry) => entry.isIntersecting);
        this.controller.refreshGlobe(this);
      })
      : null;
    if (this.intersectionObserver) this.intersectionObserver.observe(wrapper);
    else this.visible = true;

    this.setCategory(category);
    this.resize();
  }

  buildBase() {
    const holo = new THREE.Color(HOLO_COLOR);
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.985, 48, 32),
      new THREE.MeshBasicMaterial({ color: 0x02131b, transparent: true, opacity: 0.62, depthWrite: true }),
    );
    core.renderOrder = 0;
    this.spin.add(core);

    // Сітка широт і довгот
    const grid = [];
    const pushCircle = (fn, steps) => {
      for (let i = 0; i < steps; i += 1) {
        const a = fn(i / steps);
        const b = fn((i + 1) / steps);
        grid.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    };
    for (let lat = -75; lat <= 75; lat += 15) {
      pushCircle((t) => latLonToVector(lat, t * 360), 96);
    }
    for (let lon = 0; lon < 360; lon += 20) {
      pushCircle((t) => latLonToVector(-90 + t * 180, lon), 48);
    }
    const gridGeometry = new THREE.BufferGeometry();
    gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(grid, 3));
    gridGeometry.scale(1.001, 1.001, 1.001);
    this.gridMaterial = new THREE.LineBasicMaterial({ color: holo, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false });
    const gridLines = new THREE.LineSegments(gridGeometry, this.gridMaterial);
    gridLines.renderOrder = 1;
    this.spin.add(gridLines);

    // Процедурні «континенти» з точок
    const noise = createNoise(2024);
    const total = 4200;
    const golden = Math.PI * (3 - Math.sqrt(5));
    const land = [];
    for (let i = 0; i < total; i += 1) {
      const y = 1 - (i / (total - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const a = golden * i;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const n = noise.fbm3(x * 1.6 + 10, y * 1.6 + 10, z * 1.6 + 10, 4);
      if (n > 0.52 && Math.abs(y) < 0.94) land.push(x * 1.004, y * 1.004, z * 1.004);
    }
    const landGeometry = new THREE.BufferGeometry();
    landGeometry.setAttribute('position', new THREE.Float32BufferAttribute(land, 3));
    this.landMaterial = new THREE.PointsMaterial({
      color: holo,
      size: 0.034,
      map: glowTexture(),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const landPoints = new THREE.Points(landGeometry, this.landMaterial);
    landPoints.renderOrder = 1;
    this.spin.add(landPoints);

    // Атмосферне світіння
    this.atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(1, 48, 32),
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: holo.clone() }, uIntensity: { value: 1.1 } },
        vertexShader: ATMOSPHERE_VERTEX,
        fragmentShader: ATMOSPHERE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
      }),
    );
    this.atmosphere.scale.setScalar(1.16);
    this.scene.add(this.atmosphere);

    // Тактичне кільце з рисками навколо глобуса
    const hud = new THREE.Group();
    hud.rotation.x = Math.PI / 2 - 0.25;
    this.scene.add(hud);
    const hudMaterial = new THREE.MeshBasicMaterial({ color: holo, transparent: true, opacity: 0.4, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    hud.add(new THREE.Mesh(new THREE.RingGeometry(1.27, 1.285, 128), hudMaterial));
    const ticks = [];
    for (let i = 0; i < 72; i += 1) {
      const a = (i / 72) * TAU;
      const inner = i % 6 === 0 ? 1.3 : 1.31;
      ticks.push(Math.cos(a) * inner, Math.sin(a) * inner, 0, Math.cos(a) * 1.35, Math.sin(a) * 1.35, 0);
    }
    const tickGeometry = new THREE.BufferGeometry();
    tickGeometry.setAttribute('position', new THREE.Float32BufferAttribute(ticks, 3));
    hud.add(new THREE.LineSegments(tickGeometry, new THREE.LineBasicMaterial({ color: holo, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false })));
    this.hud = hud;
  }

  setCategory(input) {
    const raw = input && typeof input === 'object' ? input.category : input;
    const category = GLOBE_CATEGORIES[raw] ? raw : 'unknown';
    if (category === this.category && this.effects) return;
    this.category = category;
    this.updateLabel();
    if (this.effects) {
      this.spin.remove(this.effects.group);
      disposeObject(this.effects.group);
    }
    this.effects = this.buildEffects(category);
    this.spin.add(this.effects.group);
    const config = GLOBE_CATEGORIES[category];
    this.atmosphere.material.uniforms.uColor.value.set(HOLO_COLOR).lerp(new THREE.Color(config.color), 0.45);
    this.wrapper.dataset.category = category;
    if (!this.running) this.renderOnce();
  }

  updateLabel() {
    this.wrapper.setAttribute('aria-label', tr('globe', { category: categoryLabel(this.category) }));
  }

  buildEffects(category) {
    const config = GLOBE_CATEGORIES[category];
    const rand = mulberry32(hashString(category));
    const group = new THREE.Group();
    const color = new THREE.Color(config.color);
    const accent = new THREE.Color(config.accent);

    // Епіцентри
    const centers = [];
    if (config.layout === 'poles') {
      centers.push(latLonToVector(84, rand() * 360), latLonToVector(-84, rand() * 360));
    } else if (config.layout === 'fault') {
      const start = latLonToVector(-20 + rand() * 50, rand() * 360);
      const { u } = tangentBasis(start);
      const axis = u.clone();
      for (let i = 0; i < config.epicenters; i += 1) {
        centers.push(start.clone().applyAxisAngle(axis, (i - (config.epicenters - 1) / 2) * 0.32));
      }
    } else {
      for (let i = 0; i < config.epicenters; i += 1) {
        centers.push(latLonToVector(-50 + rand() * 115, rand() * 360));
      }
    }

    const glow = glowTexture();
    const markers = [];
    const waves = [];
    centers.forEach((n, ci) => {
      const marker = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 8), new THREE.MeshBasicMaterial({ color: accent }));
      marker.position.copy(n).multiplyScalar(1.01);
      group.add(marker);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      sprite.position.copy(n).multiplyScalar(1.03);
      sprite.renderOrder = 3;
      group.add(sprite);
      markers.push({ sprite, offset: rand() * TAU });
      const { u, v } = tangentBasis(n);
      for (let w = 0; w < config.waves; w += 1) {
        const material = new THREE.ShaderMaterial({
          uniforms: {
            uN: { value: n.clone() },
            uU: { value: u.clone() },
            uV: { value: v.clone() },
            uTheta: { value: 0 },
            uWidth: { value: config.width },
            uColor: { value: color.clone() },
            uOpacity: { value: 0 },
          },
          vertexShader: WAVE_VERTEX,
          fragmentShader: WAVE_FRAGMENT,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(waveGeometry(), material);
        mesh.renderOrder = 2;
        group.add(mesh);
        waves.push({ material, offset: w / config.waves + ci * 0.137 });
      }
    });

    // Дуги (траєкторії, поширення, мережеві збої)
    const arcs = [];
    const pairs = [];
    if (config.arcs === 'chain') for (let i = 0; i < centers.length - 1; i += 1) pairs.push([i, i + 1]);
    if (config.arcs === 'spread') for (let i = 1; i < centers.length; i += 1) pairs.push([0, i]);
    if (config.arcs === 'network') {
      for (let i = 0; i < centers.length; i += 1) pairs.push([i, (i + 1) % centers.length]);
      pairs.push([0, Math.floor(centers.length / 2)]);
    }
    pairs.forEach(([a, b], i) => {
      const from = centers[a];
      const to = centers[b];
      const angle = from.angleTo(to);
      const mid = from.clone().add(to).normalize().multiplyScalar(1 + 0.18 + angle * 0.28);
      const curve = new THREE.QuadraticBezierCurve3(from.clone().multiplyScalar(1.01), mid, to.clone().multiplyScalar(1.01));
      const points = curve.getPoints(64);
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const material = new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
      const line = new THREE.Line(geometry, material);
      line.renderOrder = 3;
      group.add(line);
      const head = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: accent, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      head.scale.setScalar(0.09);
      head.renderOrder = 4;
      group.add(head);
      arcs.push({ line, geometry, head, points, offset: i * 0.29 + rand() * 0.2, speed: 0.32 + rand() * 0.15 });
    });

    // Метеорит (космічні катастрофи)
    let meteor = null;
    if (config.extra === 'meteor' && centers.length) {
      const impact = centers[0];
      const { u } = tangentBasis(impact);
      const startPoint = impact.clone().multiplyScalar(2.6).add(u.clone().multiplyScalar(1.4));
      const geometry = new THREE.BufferGeometry().setFromPoints([startPoint, impact.clone().multiplyScalar(1.01)]);
      const material = new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const trail = new THREE.Line(geometry, material);
      group.add(trail);
      const head = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: accent, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      head.scale.setScalar(0.16);
      group.add(head);
      meteor = { trail, head, from: startPoint, to: impact.clone().multiplyScalar(1.01) };
    }

    // Льодові шапки (кліматичні катастрофи)
    let icecap = null;
    if (config.extra === 'icecap') {
      const material = new THREE.ShaderMaterial({
        uniforms: { uColor: { value: accent.clone() }, uCos: { value: 0.8 }, uTime: { value: 0 } },
        vertexShader: ICECAP_VERTEX,
        fragmentShader: ICECAP_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(1.008, 64, 48), material);
      mesh.renderOrder = 2;
      group.add(mesh);
      icecap = material;
    }

    return { group, config, markers, waves, arcs, meteor, icecap, colorHex: config.color };
  }

  update(dt) {
    const scale = motionScale();
    this.time += dt * scale;
    const t = this.time;
    const fx = this.effects;
    const config = fx.config;

    this.spin.rotation.y += dt * 0.22 * scale;
    this.hud.rotation.z -= dt * 0.1 * scale;

    fx.markers.forEach(({ sprite, offset }) => {
      sprite.scale.setScalar(0.12 + 0.06 * (0.5 + 0.5 * Math.sin(t * 3 + offset)));
    });
    fx.waves.forEach(({ material, offset }) => {
      const p = (t * config.waveSpeed + offset) % 1;
      material.uniforms.uTheta.value = p * config.maxAngle;
      material.uniforms.uOpacity.value = Math.pow(1 - p, 1.4) * smoothstep(0, 0.06, p) * 0.95;
    });
    fx.arcs.forEach((arc) => {
      const total = arc.points.length;
      const p = (t * arc.speed + arc.offset) % 1.5;
      const headIndex = Math.floor(clamp(p, 0, 1) * (total - 1));
      const tailIndex = Math.floor(clamp(p - 0.45, 0, 1) * (total - 1));
      arc.geometry.setDrawRange(tailIndex, Math.max(0, headIndex - tailIndex + 1));
      arc.head.position.copy(arc.points[headIndex]);
      arc.head.material.opacity = p <= 1 ? 1 : 0;
      arc.line.material.opacity = p <= 1.45 ? 0.85 : 0;
    });
    if (fx.meteor) {
      const p = (t * 0.33) % 1;
      const travel = clamp(p / 0.35, 0, 1);
      fx.meteor.head.position.lerpVectors(fx.meteor.from, fx.meteor.to, travel * travel);
      fx.meteor.head.material.opacity = travel < 1 ? 1 : 0;
      fx.meteor.trail.material.opacity = travel < 1 ? 0.25 + travel * 0.5 : Math.max(0, 0.75 - (p - 0.35) * 4);
    }
    if (fx.icecap) {
      fx.icecap.uniforms.uTime.value = t;
      fx.icecap.uniforms.uCos.value = 0.72 - 0.22 * (0.5 + 0.5 * Math.sin(t * 0.35));
    }
    if (config.extra === 'glitch') {
      if (this.glitch <= 0 && Math.random() < dt * 0.6) this.glitch = 0.18;
      if (this.glitch > 0) {
        this.glitch -= dt;
        this.gridMaterial.opacity = Math.random() < 0.5 ? 0.08 : 0.6;
        this.spin.position.x = (Math.random() - 0.5) * 0.03;
      } else {
        this.gridMaterial.opacity = 0.32;
        this.spin.position.x = 0;
      }
    } else {
      this.gridMaterial.opacity = 0.32;
      this.spin.position.x = 0;
    }
  }

  frame(now) {
    if (!this.last) this.last = now;
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  renderOnce() {
    if (!this.effects) return;
    this.update(0);
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    const size = Math.max(32, Math.round(this.wrapper.clientWidth || 140));
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, globeRatio()));
    this.renderer.setSize(size, size, false);
    if (!this.running) this.renderOnce();
  }

  setRunning(run) {
    if (run === this.running) return;
    this.running = run;
    this.last = 0;
    this.renderer.setAnimationLoop(run ? this.frame : null);
  }

  dispose() {
    this.setRunning(false);
    if (this.resizeObserver) this.resizeObserver.disconnect();
    if (this.intersectionObserver) this.intersectionObserver.disconnect();
    disposeObject(this.scene);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.wrapper.remove();
  }
}

// ============================================================================ контролер і публічний API

function globeRatio() {
  return qualityPreset(controller.quality, false).globeRatio;
}

const controller = {
  supported: detectWebGL2(),
  enabled: false,
  phase: 'auth',
  scene: null,
  canvas: null,
  globes: new Map(),
  autoSync: true,
  transientUntil: 0,
  transientTimer: null,
  deferredPhase: null,
  initError: null,
  quality: readQuality(),
  theme: null,

  ensureCanvas() {
    if (this.canvas) return this.canvas;
    const canvas = document.createElement('canvas');
    canvas.id = 'scene3d-bg';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('tabindex', '-1');
    document.body.prepend(canvas);
    this.canvas = canvas;
    return canvas;
  },

  ensureScene() {
    if (this.scene) return this.scene;
    try {
      this.scene = new BunkerScene(this.ensureCanvas(), this.quality);
      this.scene.applyPhase(this.phase, { instant: true });
      this.scene.setTheme(this.theme);
      this.scene.themeMix = this.scene.themeTarget;
      this.scene.onTooSlow = () => this.autoFallback();
      return this.scene;
    } catch (error) {
      this.initError = error;
      this.supported = false;
      window.console.warn('[scene3d] WebGL scene failed to initialise', error);
      if (this.canvas) {
        this.canvas.remove();
        this.canvas = null;
      }
      return null;
    }
  },

  shouldRun() {
    return this.enabled && !document.hidden;
  },

  refresh() {
    if (this.scene) {
      if (this.shouldRun()) this.scene.start();
      else this.scene.stop();
    }
    this.globes.forEach((globe) => this.refreshGlobe(globe));
  },

  refreshGlobe(globe) {
    globe.setRunning(this.shouldRun() && globe.visible);
  },

  /** Пристрій не тягне 3D навіть на мінімумі: вимикаємо фон, запам'ятовуємо це й повідомляємо інтерфейс. */
  autoFallback() {
    if (!this.enabled) return;
    // Для QA і скриншотів у програмному рендерингу: localStorage['bunker.scene3d.noAutoOff'] = '1'
    try {
      if (window.localStorage.getItem('bunker.scene3d.noAutoOff') === '1') return;
    } catch {
      /* без localStorage */
    }
    this.disable({ persist: true });
    try {
      window.localStorage.setItem(AUTO_OFF_KEY, '1');
    } catch {
      /* без localStorage */
    }
    window.dispatchEvent(new CustomEvent('scene3d:auto-disabled', { detail: { quality: this.quality, message: tr('autoOff') } }));
  },

  /** Перебудова сцени з новими параметрами якості (антиаліасинг і тіні задаються під час створення рендерера). */
  rebuildScene() {
    if (!this.scene) return;
    this.scene.dispose();
    this.scene = null;
    if (this.canvas) {
      this.canvas.remove();
      this.canvas = null;
    }
    if (this.enabled && this.ensureScene()) this.refresh();
    this.globes.forEach((globe) => globe.resize());
  },

  setQuality(level) {
    const next = QUALITY_LEVELS.includes(level) ? level : 'auto';
    writeQuality(next);
    try {
      window.localStorage.removeItem(AUTO_OFF_KEY);
    } catch {
      /* без localStorage */
    }
    if (next === this.quality) {
      this.updateToggles();
      return next;
    }
    this.quality = next;
    this.rebuildScene();
    this.updateToggles();
    window.dispatchEvent(new CustomEvent('scene3d:quality', { detail: { quality: next } }));
    return next;
  },

  setTheme(category) {
    const next = THEME_TINTS[category] ? category : null;
    this.theme = next;
    if (this.scene) this.scene.setTheme(next);
  },

  playEffect(kind) {
    if (!this.enabled || !this.scene) return false;
    return this.scene.playFx(kind);
  },

  updateToggles() {
    document.querySelectorAll('[data-scene3d-quality]').forEach((select) => {
      if (select.value !== this.quality) select.value = this.quality;
      select.disabled = !this.supported;
      if (!select.hasAttribute('data-i18n-aria-label')) select.setAttribute('aria-label', tr('quality'));
      select.title = tr('quality');
    });
    document.querySelectorAll('[data-scene3d-toggle]').forEach((button) => {
      if (!this.supported) {
        button.disabled = true;
        button.setAttribute('aria-pressed', 'false');
        button.title = tr('unsupported');
        return;
      }
      button.setAttribute('aria-pressed', String(this.enabled));
      const label = this.enabled ? tr('disable') : tr('enable');
      button.title = label;
      if (!button.hasAttribute('data-i18n-aria-label')) button.setAttribute('aria-label', label);
    });
  },

  enable({ persist = true } = {}) {
    if (persist) {
      writePreference(true);
      try {
        window.localStorage.removeItem(AUTO_OFF_KEY);
      } catch {
        /* без localStorage */
      }
    }
    if (!this.supported) {
      this.updateToggles();
      return false;
    }
    if (!this.ensureScene()) {
      this.updateToggles();
      return false;
    }
    const changed = !this.enabled;
    this.enabled = true;
    document.documentElement.classList.add('scene3d-on');
    this.refresh();
    this.scanGlobes();
    this.updateToggles();
    if (changed) window.dispatchEvent(new CustomEvent('scene3d:change', { detail: { enabled: true } }));
    return true;
  },

  disable({ persist = true } = {}) {
    if (persist) writePreference(false);
    const changed = this.enabled;
    this.enabled = false;
    document.documentElement.classList.remove('scene3d-on');
    if (this.canvas) this.canvas.classList.remove('is-ready');
    this.refresh();
    this.updateToggles();
    if (changed) window.dispatchEvent(new CustomEvent('scene3d:change', { detail: { enabled: false } }));
    return false;
  },

  setPhase(input, { source = 'api' } = {}) {
    const phase = normalizePhase(input);
    if (!phase) {
      window.console.warn(`[scene3d] unknown phase "${input}"`);
      return this.phase;
    }
    const now = performance.now();
    if (source === 'auto' && phase !== 'started' && now < this.transientUntil) {
      this.deferredPhase = phase;
      return this.phase;
    }
    if (phase === 'started') {
      // «Старт» — короткий кінематографічний перехід; далі сцена сама переходить до поточної фази гри
      this.transientUntil = now + 5200;
      this.deferredPhase = this.deferredPhase && this.deferredPhase !== 'started' ? this.deferredPhase : 'discussion';
      window.clearTimeout(this.transientTimer);
      this.transientTimer = window.setTimeout(() => this.finishTransient(), 5250);
    } else if (source !== 'auto') {
      this.transientUntil = 0;
      this.deferredPhase = null;
      window.clearTimeout(this.transientTimer);
    }
    if (phase === this.phase && phase !== 'started') return phase;
    const previous = this.phase;
    this.phase = phase;
    document.documentElement.dataset.scene3dPhase = phase;
    if (this.scene) this.scene.applyPhase(phase);
    window.dispatchEvent(new CustomEvent('scene3d:phase', { detail: { phase, previous } }));
    return phase;
  },

  finishTransient() {
    this.transientUntil = 0;
    const deferred = this.deferredPhase || 'discussion';
    this.deferredPhase = null;
    const fromApp = this.autoSync ? resolveAppPhase() : null;
    this.setPhase(fromApp && fromApp !== 'started' ? fromApp : deferred, { source: 'auto' });
  },

  mountGlobe(container, category, { auto = false } = {}) {
    if (!(container instanceof Element)) throw new TypeError('Scene3D.mountDisasterGlobe: container must be a DOM element');
    if (!this.supported) return null;
    const existing = this.globes.get(container);
    if (existing) {
      existing.setCategory(category);
      existing.auto = existing.auto && auto;
      return existing.handle;
    }
    let globe;
    try {
      globe = new DisasterGlobe(container, category, this);
    } catch (error) {
      window.console.warn('[scene3d] disaster globe failed to initialise', error);
      return null;
    }
    globe.auto = auto;
    globe.handle = Object.freeze({
      element: globe.wrapper,
      setCategory: (next) => globe.setCategory(next),
      dispose: () => this.unmountGlobe(container),
    });
    this.globes.set(container, globe);
    this.refreshGlobe(globe);
    return globe.handle;
  },

  unmountGlobe(container) {
    const globe = this.globes.get(container);
    if (!globe) return false;
    globe.dispose();
    this.globes.delete(container);
    return true;
  },

  /** Декларативні голограми: [data-scene3d-globe="category"]. */
  scanGlobes() {
    if (!this.supported) return;
    document.querySelectorAll('[data-scene3d-globe]').forEach((element) => {
      const category = element.getAttribute('data-scene3d-globe');
      if (category) this.mountGlobe(element, category, { auto: true });
      else if (this.globes.has(element)) this.unmountGlobe(element);
    });
    this.globes.forEach((globe, element) => {
      if (!element.isConnected || (globe.auto && !element.hasAttribute('data-scene3d-globe'))) this.unmountGlobe(element);
    });
  },

  updateLanguage() {
    this.updateToggles();
    this.globes.forEach((globe) => globe.updateLabel());
  },

  destroy() {
    this.disable({ persist: false });
    this.globes.forEach((_, element) => this.unmountGlobe(element));
    if (this.scene) {
      this.scene.dispose();
      this.scene = null;
    }
    if (this.canvas) {
      this.canvas.remove();
      this.canvas = null;
    }
  },
};

function normalizePhase(input) {
  if (typeof input !== 'string') return null;
  return PHASE_ALIASES[input.trim().toLowerCase()] || null;
}

/**
 * Фаза за станом клієнта: екран з body[data-current-screen] (ui.showScreen)
 * і, на ігровому столі, фаза/статус гравця з window.gameStore.
 */
function resolveAppPhase() {
  const screen = document.body && document.body.dataset.currentScreen;
  if (!screen) return null;
  const store = window.gameStore;
  if (screen === 'game') {
    if (store && typeof store.isFinished === 'function' && store.isFinished()) return 'finished';
    if (store && typeof store.isSpectator === 'function' && store.isSpectator()) return 'eliminated';
    if (document.body.classList.contains('is-spectator')) return 'eliminated';
    const phase = store && typeof store.phase === 'function' ? store.phase() : null;
    return phase === 'voting' || phase === 'result' ? 'voting' : 'discussion';
  }
  return normalizePhase(screen);
}

/**
 * Дуже слабкий пристрій і користувач ще не обирав 3D явно: стартуємо у 2D.
 * Також лишаємося у 2D, якщо раніше спрацював автоматичний перехід (поки користувач сам не ввімкне фон).
 */
function weakDeviceDefault() {
  try {
    if (window.localStorage.getItem(AUTO_OFF_KEY) === '1') return true;
    if (window.localStorage.getItem(STORAGE_KEY) !== null) return false;
  } catch {
    return false;
  }
  const memory = Number(navigator.deviceMemory) || 8;
  const cores = navigator.hardwareConcurrency || 8;
  return memory <= 2 || cores <= 2;
}

function bindApp() {
  let scheduled = false;
  const sync = () => {
    scheduled = false;
    if (!controller.autoSync) return;
    const phase = resolveAppPhase();
    if (phase) controller.setPhase(phase, { source: 'auto' });
  };
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    window.queueMicrotask(sync);
  };

  new MutationObserver(schedule).observe(document.body, { attributes: true, attributeFilter: ['data-current-screen', 'class'] });

  let storeBound = false;
  const bindStore = () => {
    const store = window.gameStore;
    if (storeBound || !store || typeof store.on !== 'function') return;
    storeBound = true;
    store.on('change', schedule);
    store.on('game-started', () => {
      if (controller.autoSync) controller.setPhase('started', { source: 'auto' });
    });
  };
  bindStore();
  if (!storeBound) document.addEventListener('DOMContentLoaded', bindStore, { once: true });

  let globeScan = false;
  new MutationObserver(() => {
    if (globeScan) return;
    globeScan = true;
    window.requestAnimationFrame(() => {
      globeScan = false;
      controller.scanGlobes();
    });
  }).observe(document.body, { attributes: true, attributeFilter: ['data-scene3d-globe'], childList: true, subtree: true });

  document.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('[data-scene3d-toggle]') : null;
    if (button) Scene3D.toggle();
  });
  document.addEventListener('change', (event) => {
    const select = event.target instanceof Element ? event.target.closest('[data-scene3d-quality]') : null;
    if (select) controller.setQuality(select.value);
  });
  const syncTheme = () => controller.setTheme(document.body.dataset.disasterTheme || null);
  new MutationObserver(syncTheme).observe(document.body, { attributes: true, attributeFilter: ['data-disaster-theme'] });
  syncTheme();
  document.addEventListener('visibilitychange', () => controller.refresh());
  window.addEventListener('i18n:change', () => controller.updateLanguage());
  new MutationObserver(() => controller.updateLanguage()).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  window.addEventListener('storage', (event) => {
    if (event.key === QUALITY_KEY) {
      controller.quality = readQuality();
      controller.rebuildScene();
      controller.updateToggles();
      return;
    }
    if (event.key !== STORAGE_KEY) return;
    if (event.newValue === '0') controller.disable({ persist: false });
    else controller.enable({ persist: false });
  });

  schedule();
}

const Scene3D = Object.freeze({
  /** Встановити фазу сцени; повертає нормалізовану назву фази. */
  setPhase: (phase) => controller.setPhase(phase, { source: 'api' }),
  getPhase: () => controller.phase,
  phases: Object.freeze([...PHASES]),
  /** Голограма катастрофи в контейнері; повторний виклик для того ж контейнера лише змінює категорію. */
  mountDisasterGlobe: (container, category) => controller.mountGlobe(container, category),
  unmountDisasterGlobe: (container) => controller.unmountGlobe(container),
  enable: () => controller.enable(),
  disable: () => controller.disable(),
  toggle: () => (controller.enabled ? controller.disable() : controller.enable()),
  isEnabled: () => controller.enabled,
  isSupported: () => controller.supported,
  /** Якість 3D: auto | high | medium | low (зберігається в localStorage). */
  setQuality: (level) => controller.setQuality(level),
  getQuality: () => controller.quality,
  qualityLevels: Object.freeze([...QUALITY_LEVELS]),
  /** Ефект події: blackout | alarm | water | fire | steam | sick | quake | good | radio (див. js/eventfx.js). */
  playEventEffect: (kind) => controller.playEffect(kind),
  setAutoSync: (value) => {
    controller.autoSync = Boolean(value);
    return controller.autoSync;
  },
  requestMotionPermission: async () => {
    const DOE = window.DeviceOrientationEvent;
    if (DOE && typeof DOE.requestPermission === 'function') {
      try {
        return (await DOE.requestPermission()) === 'granted';
      } catch {
        return false;
      }
    }
    return Boolean(DOE);
  },
  destroy: () => controller.destroy(),
});

// ============================================================================ запуск

function boot() {
  window.Scene3D = Scene3D;
  const pending = normalizePhase(window.__scene3dPhase);
  const fromApp = resolveAppPhase();
  controller.phase = fromApp || pending || 'auth';
  document.documentElement.dataset.scene3dPhase = controller.phase;
  if (!controller.supported) document.documentElement.classList.add('scene3d-unsupported');
  if (readPreference() && !weakDeviceDefault()) controller.enable({ persist: false });
  else controller.updateToggles();
  bindApp();
  controller.scanGlobes();
  window.dispatchEvent(new CustomEvent('scene3d:ready', { detail: { enabled: controller.enabled, supported: controller.supported, phase: controller.phase } }));
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();

export default Scene3D;
export { Scene3D };

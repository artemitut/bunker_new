/* global window, document */
/**
 * SVG-портрети персонажів «Бункера» (window.portrait).
 *
 * Портрет збирається з відкритих даних персонажа:
 *  - біологія (стать і вік): зачіска, борода, сивина, зморшки;
 *  - категорія професії: головний убір або аксесуар (каска, медична шапочка, окуляри, берет…).
 * Поки біологію чи професію не відкрито, на портреті є лише силует із тінню на місці відповідних деталей,
 * тож прихована інформація не витікає через картинку. Тон шкіри, колір волосся та варіант зачіски
 * визначаються стабільним сідом гравця (id + нікнейм) і нічого не кажуть про характеристики.
 * Без зовнішніх зображень і без innerHTML: SVG будується через createElementNS (сумісно зі строгим CSP).
 */
(function attachPortrait(global) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const SKIN = ['#f6d7c3', '#eac0a0', '#d9a37f', '#c48a62', '#a56d47', '#7d4f32', '#5c3a25'];
  const HAIR = ['#1f1a17', '#3b2a20', '#5a3b26', '#8a5a33', '#b07a3e', '#d9b26a', '#a33b20', '#2d2d33'];
  const GREY = '#b9bcc2';
  const WHITE = '#e9e9ec';

  function hash(text) {
    let h = 2166136261;
    const value = String(text);
    for (let i = 0; i < value.length; i += 1) {
      h ^= value.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function rng(seed) {
    let state = seed || 1;
    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function el(name, attrs = {}, children = []) {
    const node = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attrs)) {
      if (value !== undefined && value !== null) node.setAttribute(key, String(value));
    }
    children.filter(Boolean).forEach((child) => node.appendChild(child));
    return node;
  }

  function shade(hex, amount) {
    const value = parseInt(hex.slice(1), 16);
    const channel = (shift) => {
      const c = (value >> shift) & 255;
      const next = amount < 0 ? c * (1 + amount) : c + (255 - c) * amount;
      return Math.max(0, Math.min(255, Math.round(next)));
    };
    return `#${[16, 8, 0].map((s) => channel(s).toString(16).padStart(2, '0')).join('')}`;
  }

  function ageBand(age) {
    const value = Number(age);
    if (!Number.isFinite(value) || value <= 0) return null;
    if (value < 30) return 'young';
    if (value < 50) return 'adult';
    if (value < 65) return 'mature';
    return 'elder';
  }

  /** Колір волосся з урахуванням віку: сивина з 50, біле волосся з 65. */
  function hairColor(base, band) {
    if (band === 'elder') return WHITE;
    if (band === 'mature') return GREY;
    return base;
  }

  // ---------------------------------------------------------------- частини портрета

  function shoulders(color) {
    return el('path', { d: 'M8 64 C10 50 20 45 32 45 C44 45 54 50 56 64 Z', fill: color });
  }

  function neck(skin) {
    return el('rect', { x: 27, y: 36, width: 10, height: 11, rx: 3, fill: shade(skin, -0.12) });
  }

  function head(skin) {
    return el('ellipse', { cx: 32, cy: 27, rx: 12, ry: 14, fill: skin });
  }

  function face(skin, band, random) {
    const eyeY = 27;
    const parts = [
      el('ellipse', { cx: 27, cy: eyeY, rx: 1.4, ry: 1.6, fill: '#1b1b1f' }),
      el('ellipse', { cx: 37, cy: eyeY, rx: 1.4, ry: 1.6, fill: '#1b1b1f' }),
      el('path', { d: 'M24.5 23.5 Q27 22.2 29.5 23.5', stroke: shade(skin, -0.45), 'stroke-width': 1, fill: 'none', 'stroke-linecap': 'round' }),
      el('path', { d: 'M34.5 23.5 Q37 22.2 39.5 23.5', stroke: shade(skin, -0.45), 'stroke-width': 1, fill: 'none', 'stroke-linecap': 'round' }),
      el('path', { d: 'M32 28 L31 32 L33 32', stroke: shade(skin, -0.3), 'stroke-width': 0.9, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
      el('path', { d: random() > 0.5 ? 'M28.5 35 Q32 37.2 35.5 35' : 'M29 35.3 Q32 36.4 35 35.3', stroke: '#8c3b34', 'stroke-width': 1.1, fill: 'none', 'stroke-linecap': 'round' }),
    ];
    if (band === 'mature' || band === 'elder') {
      const line = shade(skin, -0.28);
      parts.push(el('path', { d: 'M25 20 Q32 18.6 39 20', stroke: line, 'stroke-width': 0.7, fill: 'none' }));
      parts.push(el('path', { d: 'M23.2 29.5 l-1.2 0.8 M40.8 29.5 l1.2 0.8', stroke: line, 'stroke-width': 0.7, fill: 'none' }));
    }
    if (band === 'elder') {
      const line = shade(skin, -0.3);
      parts.push(el('path', { d: 'M26.5 33 Q27.5 35.5 29 36.5 M37.5 33 Q36.5 35.5 35 36.5', stroke: line, 'stroke-width': 0.7, fill: 'none' }));
    }
    return el('g', {}, parts);
  }

  /** Невідома біологія: тінь замість обличчя й зачіски (нічого не розкриває). */
  function hiddenFace(skin) {
    return el('g', {}, [
      el('ellipse', { cx: 32, cy: 27, rx: 12.4, ry: 14.4, fill: shade(skin, -0.55), opacity: 0.85 }),
      el('path', { d: 'M18.5 27 C18.5 12 45.5 12 45.5 27 C45 20 38 15.5 32 15.5 C26 15.5 19 20 18.5 27 Z', fill: '#16181d', opacity: 0.9 }),
      el('text', { x: 32, y: 32.5, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 800, fill: 'rgba(255,255,255,0.75)', 'font-family': 'system-ui, sans-serif' }, [document.createTextNode('?')]),
    ]);
  }

  function hairBack(gender, color, style) {
    if (gender === 'female') {
      return style === 0
        ? el('path', { d: 'M18 26 C17 10 47 10 46 26 L48 50 C42 46 22 46 16 50 Z', fill: color })
        : el('path', { d: 'M18.5 26 C18 11 46 11 45.5 26 L46 42 C40 40 24 40 18 42 Z', fill: color });
    }
    if (gender === 'nonbinary') return el('path', { d: 'M18.5 27 C18 11 46 11 45.5 27 L45 36 L19 36 Z', fill: color });
    return null;
  }

  function hairFront(gender, color, style, band) {
    if (band === 'elder' && gender === 'male' && style !== 2) {
      // Залисини: лише волосся з боків
      return el('g', {}, [
        el('path', { d: 'M19.5 26 C19.5 20 21.5 17.5 23.5 17 L23 27 Z', fill: color }),
        el('path', { d: 'M44.5 26 C44.5 20 42.5 17.5 40.5 17 L41 27 Z', fill: color }),
      ]);
    }
    if (gender === 'female') {
      return el('path', { d: style === 2 ? 'M19.5 24 C20 12 44 12 44.5 24 C40 17 30 16 26 20 C24 22 22 23 19.5 24 Z' : 'M19.5 24 C20 12 44 12 44.5 24 C42 18 36 15.5 32 18 C28 15.5 22 18 19.5 24 Z', fill: color });
    }
    if (gender === 'nonbinary') {
      return el('path', { d: 'M19.5 25 C20 11 44 11 44.5 25 C41 19 23 19 19.5 25 Z', fill: color });
    }
    const variants = [
      'M19.5 24 C19 12 45 12 44.5 24 C42 19 37 17 32 17.5 C27 17 22 19 19.5 24 Z',
      'M19.5 23 C19.5 11 44.5 11 44.5 23 C40 16 33 21 28 16.5 C25 19 22 20 19.5 23 Z',
      'M20 22 C21 13 43 13 44 22 C38 18.5 26 18.5 20 22 Z',
    ];
    return el('path', { d: variants[style % variants.length], fill: color });
  }

  function beard(color, band, random) {
    if (band === 'young' && random() < 0.6) return null;
    if (random() < 0.45) return null;
    return random() > 0.5
      ? el('path', { d: 'M21.5 30 C22 40 27 42 32 42 C37 42 42 40 42.5 30 C40 35 37 37.2 32 37.2 C27 37.2 24 35 21.5 30 Z', fill: color, opacity: 0.92 })
      : el('path', { d: 'M27.5 33.8 Q32 32 36.5 33.8 Q32 35 27.5 33.8 Z', fill: color });
  }

  /** Аксесуар за категорією професії (лише відкритої). */
  function accessory(category) {
    switch (category) {
      case 'medicine':
        return el('g', {}, [
          el('path', { d: 'M19 19 C19 9 45 9 45 19 Z', fill: '#e8f1f4' }),
          el('rect', { x: 30, y: 11.5, width: 4, height: 6, fill: '#e23b3b' }),
          el('rect', { x: 29, y: 12.5, width: 6, height: 4, fill: '#e23b3b', transform: 'translate(0 0)' }),
          el('path', { d: 'M22 47 C24 54 28 57 32 57 C36 57 40 54 42 47', stroke: '#7a8b94', 'stroke-width': 1.6, fill: 'none' }),
        ]);
      case 'engineering':
        return el('g', {}, [
          el('path', { d: 'M18 20 C18 8 46 8 46 20 Z', fill: '#f2c230' }),
          el('rect', { x: 15.5, y: 19, width: 33, height: 3, rx: 1.5, fill: '#d9a514' }),
          el('rect', { x: 30.5, y: 9, width: 3, height: 11, fill: '#d9a514' }),
        ]);
      case 'trades':
        return el('g', {}, [
          el('path', { d: 'M19 21 C19 9 45 9 45 21 Z', fill: '#e2702a' }),
          el('path', { d: 'M17.5 21 L46.5 21 L46.5 23 L17.5 23 Z', fill: '#b8551b' }),
        ]);
      case 'agriculture':
        return el('g', {}, [
          el('ellipse', { cx: 32, cy: 18.5, rx: 20, ry: 3.8, fill: '#d8b85e' }),
          el('path', { d: 'M22 18 C22 9 42 9 42 18 Z', fill: '#e6c873' }),
          el('rect', { x: 22, y: 15.5, width: 20, height: 2.2, fill: '#a3473a' }),
        ]);
      case 'service':
        return el('path', { d: 'M27 48 L32 50.5 L37 48 L37 53 L32 50.5 L27 53 Z', fill: '#c63f4c' });
      case 'education':
        return el('g', { fill: 'none', stroke: '#2a2d33', 'stroke-width': 1.3 }, [
          el('circle', { cx: 27, cy: 27, r: 3.6 }),
          el('circle', { cx: 37, cy: 27, r: 3.6 }),
          el('path', { d: 'M30.6 27 L33.4 27' }),
        ]);
      case 'security':
        return el('g', {}, [
          el('path', { d: 'M17.5 22 C17.5 7 46.5 7 46.5 22 L44 22 C42 17 22 17 20 22 Z', fill: '#4c5a3a' }),
          el('path', { d: 'M17 22 L47 22 L45 24 L19 24 Z', fill: '#3a4630' }),
        ]);
      case 'science':
        return el('g', {}, [
          el('rect', { x: 21, y: 15, width: 22, height: 5.5, rx: 2.5, fill: '#9fd6ea', opacity: 0.85 }),
          el('path', { d: 'M19 17.5 L21 17.5 M43 17.5 L45 17.5', stroke: '#2a2d33', 'stroke-width': 1.6 }),
          el('path', { d: 'M24 50 L24 64 M40 50 L40 64', stroke: '#e8eef2', 'stroke-width': 5 }),
        ]);
      case 'arts':
        return el('g', {}, [
          el('ellipse', { cx: 29, cy: 15.5, rx: 14, ry: 4.6, fill: '#b8323e', transform: 'rotate(-12 29 15.5)' }),
          el('circle', { cx: 25, cy: 10.6, r: 1.3, fill: '#8e2530' }),
        ]);
      case 'management':
        return el('g', {}, [
          el('path', { d: 'M28.5 45.5 L35.5 45.5 L33.5 48 L30.5 48 Z', fill: '#2f4a8a' }),
          el('path', { d: 'M30.5 48 L33.5 48 L35 60 L32 63 L29 60 Z', fill: '#3d5fae' }),
        ]);
      default:
        return null;
    }
  }

  function clothes(category, random) {
    const palette = {
      medicine: '#dfe8ec',
      engineering: '#3d6fa8',
      trades: '#5d6b78',
      agriculture: '#6b7d3a',
      service: '#262a31',
      education: '#7a5a8c',
      security: '#4c5a3a',
      science: '#e8eef2',
      arts: '#2c2f45',
      management: '#3a3f4a',
    };
    if (palette[category]) return palette[category];
    const neutral = ['#4a5260', '#55606f', '#3f4652', '#5c5a66'];
    return neutral[Math.floor(random() * neutral.length)];
  }

  /**
   * SVG-портрет.
   * @param {object} options
   * @param {string|number} options.seed   стабільний ключ гравця
   * @param {string} [options.gender]       male | female | nonbinary (лише відкрита біологія)
   * @param {number} [options.age]          вік (лише відкрита біологія)
   * @param {string} [options.category]     категорія професії (лише відкрита професія)
   * @param {string} [options.label]        доступна назва (aria-label)
   * @returns {SVGSVGElement}
   */
  function build({ seed, gender = null, age = null, category = null, label = '' } = {}) {
    const random = rng(hash(seed));
    const skin = SKIN[Math.floor(random() * SKIN.length)];
    const baseHair = HAIR[Math.floor(random() * HAIR.length)];
    const style = Math.floor(random() * 3);
    const knownBiology = ['male', 'female', 'nonbinary'].includes(gender);
    const band = knownBiology ? ageBand(age) || 'adult' : null;
    const hair = knownBiology ? hairColor(baseHair, band) : null;
    const coat = clothes(category, random);

    const svg = el('svg', {
      viewBox: '0 0 64 64',
      class: 'portrait',
      role: label ? 'img' : null,
      'aria-label': label || null,
      'aria-hidden': label ? null : 'true',
      focusable: 'false',
    });
    svg.appendChild(el('circle', { cx: 32, cy: 32, r: 32, class: 'portrait__bg' }));
    svg.appendChild(shoulders(coat));
    if (category === 'medicine' || category === 'science') {
      svg.appendChild(el('path', { d: 'M27 45.5 L32 52 L37 45.5', fill: shade(coat, -0.15) }));
    }
    if (knownBiology) {
      const back = hairBack(gender, hair, style);
      if (back) svg.appendChild(back);
    }
    svg.appendChild(neck(skin));
    svg.appendChild(head(skin));
    if (knownBiology) {
      svg.appendChild(face(skin, band, random));
      if (gender === 'male') {
        const beardShape = beard(hair, band, random);
        if (beardShape) svg.appendChild(beardShape);
      }
      svg.appendChild(hairFront(gender, hair, style, band));
    } else {
      svg.appendChild(hiddenFace(skin));
    }
    const extra = accessory(category);
    if (extra) svg.appendChild(extra);
    return svg;
  }

  global.portrait = Object.freeze({ build, ageBand });
}(window));

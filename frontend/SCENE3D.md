# 3D-фон «Бункер» (`js/scene3d.js`)

Автономний модуль на Three.js r187. Уся геометрія, текстури (шліфована сталь з іржею та подряпинами, бетон,
сигнальні смуги, знак радіації), світло й частинки генеруються кодом — жодних зовнішніх моделей чи зображень.
Без збирача: звичайний ES-модуль, Three.js лежить локально.

## Файли

| Файл | Призначення |
| --- | --- |
| `public/js/scene3d.js` | Сцена гермодверей, керування фазами, голограма катастрофи, оптимізація, `window.Scene3D` |
| `public/css/scene3d.css` | Фіксоване полотно під інтерфейсом, напівпрозорі панелі (лише коли 3D увімкнено), стилі голограми |
| `public/js/vendor/three/three.module.js`, `three.core.js`, `LICENSE` | Three.js r187 (MIT), без змін з npm-пакета `three@0.187.0` |

## Підключення: 3 рядки

**`frontend/public/index.html`** — після `<link rel="stylesheet" href="/css/style.css">`:

```html
<link rel="stylesheet" href="/css/scene3d.css">
```

**`frontend/public/index.html`** — останнім скриптом, після `<script src="/js/app.js" defer></script>`:

```html
<script type="module" src="/js/scene3d.js"></script>
```

**`frontend/public/js/ui.js`** — у `renderDisaster()`, одразу після рядка `setText($('#disaster-name'), i18n.localize(disaster, 'name'));`:

```js
    panel.dataset.scene3dGlobe = disaster.category || 'unknown';
```

Більше нічого не потрібно. Фази сцена бере сама:

- екран з `body[data-current-screen]`, який виставляє `ui.showScreen()`: `loading`/`auth` → `auth`, `home`/`lobby` → `lobby`, `final` → `finished`;
- на екрані `game` — з `window.gameStore`: `phase()` `voting`/`result` → `voting`, інші → `discussion`;
  `isSpectator()` → `eliminated`; `isFinished()` → `finished`;
- подія стору `game-started` → `started` (близько 5 с анімації герметизації), після чого сцена повертається до поточної фази гри.

Голограма монтується за атрибутом `data-scene3d-globe` (одразу після `.disaster__head`), тому порядок завантаження
скриптів не важливий: якщо ui.js відрендерив панель раніше, ніж завантажився модуль, глобус з'явиться при старті модуля.

## API

```js
Scene3D.setPhase('voting');      // auth | lobby | discussion | voting | eliminated | started | finished
                                 // також: loading, home, game, final, waiting, reveal, result, event, spectator, playing
Scene3D.getPhase();
const globe = Scene3D.mountDisasterGlobe(element, 'cosmic'); // або об'єкт катастрофи з полем category
globe.setCategory('climate');
globe.dispose();                 // або Scene3D.unmountDisasterGlobe(element)
Scene3D.enable(); Scene3D.disable(); Scene3D.toggle(); Scene3D.isEnabled(); Scene3D.isSupported();
Scene3D.setAutoSync(false);      // вимкнути автоматичну синхронізацію й керувати лише через setPhase
Scene3D.requestMotionPermission(); // iOS: дозвіл на гіроскоп, викликати з обробника натискання
```

Події `window`: `scene3d:ready`, `scene3d:change` `{ enabled }`, `scene3d:phase` `{ phase, previous }`.

Будь-яка кнопка з атрибутом `data-scene3d-toggle` вмикає/вимикає фон; модуль сам ставить їй `aria-pressed` і підказку
трьома мовами (UK / EN / DE, за `html[lang]`, оновлюється при `i18n:change`). Якщо кнопка має власний
`data-i18n-aria-label`, модуль його не перезаписує.

## Фази

| Фаза | Світло | Двері |
| --- | --- | --- |
| `auth` | тепле, спокійне; вентилі повільно обертаються | зачинені, засови замкнені |
| `lobby` | нейтральне; вентилі обертаються | прочинені, видно освітлений тунель |
| `discussion` | стабільне холодно-біле | зачинені |
| `voting` | червоне пульсування, обертовий маячок з об'ємними променями | зачинені |
| `eliminated` | холодне приглушене, падає попіл | зачинені |
| `started` | бурштиновий маячок | засови відходять → стулка зачиняється → вентиль загвинчує засови (струс камери) |
| `finished` | яскраве; світло з тунелю | вентиль відкручує засови → двері відчиняються |

## Голограма катастрофи

Категорії з довідника `disasters`: `military` (ракетні траєкторії між епіцентрами), `biological` (повільне поширення
від осередку), `cosmic` (метеорит і велика ударна хвиля), `natural` (епіцентри вздовж розлому), `climate` (льодові шапки,
що розростаються), `technological` (мережеві збої з «глітчем»). Невідома категорія показується нейтрально.
Хвилі ураження рахуються на поверхні сфери у вершинному шейдері.

## Продуктивність

- `pixelRatio`: старт з `min(devicePixelRatio, 1.5)` (1 на сенсорних і слабких пристроях), кожні 1,5 с середній час кадру:
  повільніше за 40 FPS — мінус 0,2 (до 0,6); якщо й цього мало — вимикаються тіні й половина частинок;
  стабільно швидше за 56 FPS — плюс 0,1 (до `min(devicePixelRatio, 2)`).
- `visibilitychange`: прихована вкладка зупиняє рендер фону й голограм; голограма також не рендериться поза екраном (`IntersectionObserver`).
- `Scene3D.disable()` зупиняє рендер і ховає полотно, вибір зберігається в `localStorage['bunker.scene3d']` (`'0'` / `'1'`)
  та синхронізується між вкладками.
- Втрата WebGL-контексту обробляється, а середовище відновлюється.
- `prefers-reduced-motion` зменшує паралакс, струс і швидкість анімацій; у `forced-colors` і при друку фон прихований.
- Без WebGL 2 модуль нічого не ламає: фон не з'являється, `html` отримує клас `scene3d-unsupported`.

## Безпека (CSP)

Nginx-конфіг Етапу 2 і клієнт Етапу 5 CSP не задають, тож нічого міняти не треба. Модуль не використовує CDN,
inline-скриптів, `eval` чи inline-стилів у розмітці, тому сумісний і зі строгою політикою:

```nginx
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' ws: wss:" always;
```

Three.js імпортується відносним шляхом (`./vendor/three/three.module.js`), тому importmap не потрібен.
Якщо згодом інший модуль захоче писати `import * as THREE from 'three'`, importmap доведеться вставити inline
(`<script type="importmap">{"imports":{"three":"/js/vendor/three/three.module.js"}}</script>`), а за строгого CSP
додати його sha256-хеш у `script-src`.

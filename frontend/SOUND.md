# Процедурний звук «Бункер» (`js/sound.js`)

Автономний модуль на чистому Web Audio API. Жодних аудіофайлів: усі звуки синтезуються осциляторами,
фільтрами, генератором білого шуму, FM-модуляцією та згенерованим імпульсом реверберації («бетонний бункер»).
Без залежностей і збирача, звичайний скрипт, що створює `window.SoundFX`.

## Файли

| Файл | Призначення |
| --- | --- |
| `public/js/sound.js` | Синтез звуків, увімкнення/вимкнення, гучність, кнопки `data-sound-toggle`, `window.SoundFX` |

## Підключення

### 1. `frontend/public/index.html`: скрипт

Перед рядком `<script src="/js/ui.js" defer></script>`:

```html
  <script src="/js/sound.js" defer></script>
```

### 2. `frontend/public/index.html`: кнопка звуку в шапці

У `<div class="topbar__actions">`, одразу перед `<div class="lang-switch" ...>`:

```html
      <button type="button" class="btn btn--ghost btn--sm btn--icon" data-sound-toggle aria-pressed="true"><span data-sound-icon aria-hidden="true">🔊</span></button>
```

Підпис кнопки (`title`, `aria-label`) модуль ставить сам трьома мовами: UK, EN, DE (за `html[lang]`, оновлюється
при `i18n:change`). Правити `locales/*.json` не потрібно.

### 3. `frontend/public/js/ui.js`: цокання таймера

**а)** Замініть рядок `let lastTimerAria = 0;` (перед `function updateTimer()`) на:

```js
  let lastTimerAria = 0;
  let lastSoundTick = '';
  const SOUND_TICK_FROM_SECONDS = 30;
```

**б)** У `updateTimer()`, одразу після рядка `timerEl.classList.toggle('is-warning', warning);`:

```js
    if (global.SoundFX && remaining > 0 && remaining <= SOUND_TICK_FROM_SECONDS) {
      const wholeSecond = Math.ceil(remaining);
      const tickKey = `${store.timer.endsAt}:${wholeSecond}`;
      if (tickKey !== lastSoundTick) {
        lastSoundTick = tickKey;
        global.SoundFX.playTick(wholeSecond <= TIMER_WARNING_SECONDS);
      }
    }
```

Звичайне цокання звучить раз на секунду протягом останніх 30 секунд фази. На останніх 10 секундах
(`TIMER_WARNING_SECONDS`, коли таймер стає червоним) `playTick(true)` дає вищий тон і два удари на секунду.
Щоб цокало всю фазу, збільште `SOUND_TICK_FROM_SECONDS` (наприклад, до `Infinity`).

### 4. `frontend/public/js/ui.js`: ігрові події

У `function init(handlers)`, одразу після рядка `store.on('change', () => render());`:

```js
    if (global.SoundFX) {
      const sfx = global.SoundFX;
      const playedSounds = new Set();
      const soundOnce = (key, play) => {
        if (playedSounds.has(key)) return;
        playedSounds.add(key);
        play();
      };
      const lobbyKey = () => {
        const lobby = store.lobby();
        return lobby ? `${lobby.id}:${lobby.current_round}` : 'none';
      };
      store.on('game-started', () => soundOnce(`start:${lobbyKey()}:${(store.lobby() && store.lobby().started_at) || ''}`, () => sfx.playDoorHeavy()));
      store.on('finished', () => soundOnce(`finish:${store.lobby() ? store.lobby().id : 'none'}`, () => sfx.playDoorHeavy()));
      store.on('phase', ({ phase }) => {
        if (phase === 'voting') soundOnce(`vote:${lobbyKey()}:${store.timer.endsAt}`, () => sfx.playAlarm());
      });
      store.on('revealed', (detail) => soundOnce(`reveal:${lobbyKey()}:${detail.player_id}:${detail.attribute}`, () => sfx.playCardFlip()));
      store.on('card-used', () => sfx.playActionCard());
      store.on('eliminated', (detail) => soundOnce(`elim:${store.lobby() ? store.lobby().id : 'none'}:${detail.playerId}`, () => sfx.playEliminated()));
    }
```

Більше нічого не потрібно. Що на що відповідає:

| Подія `gameStore` | Звідки приходить | Звук |
| --- | --- | --- |
| `game-started` | `game:started`, або перехід `waiting → playing` у `lobby:state` | `playDoorHeavy()` |
| `finished` | `game:finished`, або перехід у `finished` у `lobby:state` | `playDoorHeavy()` |
| `phase` з `phase === 'voting'` | `game:phase-changed`, або зміна фази в `lobby:state` | `playAlarm()` |
| `revealed` | `game:attribute-revealed` (будь-який гравець) | `playCardFlip()` |
| `card-used` | `game:action-card-used` | `playActionCard()` |
| `eliminated` | `game:player-eliminated` (зокрема вихід добровольця) | `playEliminated()` |
| таймер (`updateTimer`, кожні 250 мс) | `store.timerRemaining()` | `playTick(urgent)` |

`soundOnce` захищає від повторів, коли та сама зміна приходить і подією `game:*`, і в повному `lobby:state`.
При першому стані після перепідключення стор подій не генерує, тож старі звуки не програються.

## API

```js
SoundFX.playCardFlip();     // шурхіт картону + «хлоп» + клацання краю, ~0.15 с
SoundFX.playActionCard();   // резонансний заряд → розряд → FM-«блип», ~0.6 с
SoundFX.playAlarm();        // механічна сирена: 2 цикли 560 ↔ 920 Гц з тремоло, ~1.5 с
SoundFX.playTick(false);    // один дерев'яний «цок»
SoundFX.playTick(true);     // «тік-так»: два вищі удари з інтервалом 0.5 с (подвійний темп)
SoundFX.playDoorHeavy();    // скрегіт засувів → суббас + нелінійні обертони сталевої плити → клацання засувки, ~3 с
SoundFX.playEliminated();   // глухий удар + дисонансний акорд D2/Ab2, що сповзає вниз і закривається фільтром, ~2.8 с

SoundFX.toggle();           // → новий стан (true/false), зберігається в localStorage 'bunker.sound'
SoundFX.isEnabled();
SoundFX.setEnabled(false);
SoundFX.setVolume(0.4);     // 0..1, зберігається в localStorage 'bunker.sound.volume' (типово 0.6)
SoundFX.getVolume();
SoundFX.isSupported();      // чи є Web Audio API
SoundFX.unlock();           // вручну запустити AudioContext з обробника жесту (Promise<boolean>)
```

Подія `window`: `sound:change` з `detail: { enabled, volume }`.

## Як працює AudioContext

- Браузери не дозволяють відтворювати звук до взаємодії користувача, тому `AudioContext` створюється лише
  при першому `pointerdown` / `keydown` / `touchend` на сторінці (слухачі в фазі capture, `passive`).
  На iOS Safari при цьому відтворюється порожній буфер, що «розблоковує» вихід.
- Виклики `play*()` до першого жесту, коли звук вимкнено або вкладка прихована, тихо ігноруються,
  тож звуки не накопичуються й не вибухають пачкою пізніше.
- Якщо звук вимкнено в `localStorage`, контекст узагалі не створюється. Увімкнення через кнопку саме є жестом,
  тому звук запускається одразу й підтверджується коротким сигналом.
- При вимкненні гучність плавно опускається до нуля, а контекст призупиняється (`suspend`), щоб не витрачати CPU.
  Коли вкладка прихована, контекст теж призупиняється.
- Однакові звуки, що надходять частіше за поріг (наприклад, кілька розкриттів за 70 мс після ресинку),
  зливаються в один. Загальний компресор на виході не дає накладеним звукам перевантажити вихід.

## Перевірка

Усі 6 звуків (і обидва режими `playTick`) відрендерено через `OfflineAudioContext` (`node-web-audio-api`):
без винятків і `NaN`, з ненульовою амплітудою, пік ≤ 0.76.

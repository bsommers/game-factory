# Start / pause menu

Every `factory new --web` game ships a generic, accessible start/pause menu: `src/ui/startmenu.js` (DOM overlay) styled by `style.css`, wired in `src/main.js`.
It works with mouse, touch (iPhone, iPad, Android), and keyboard (PC, Mac, iPad hardware keyboard).

## What you get

- Title screen: Play, Controls, Options, Top Scores (plus Levels when you pass `levels`, Exit when an exit hook exists).
- In-game (paused, Esc or the on-screen pause button): Resume, Restart, Controls, Options, Top Scores, Exit to Main Menu. Exit asks
  "Exit to the main menu? Progress in this run is lost." [Exit to Main Menu] [Cancel]; confirming calls `onQuit()` and the menu returns
  to the title view. Controls is available in-game too, so players can check the keys mid-run.
- Options: Mute all, Master / SFX / Music volume (persisted by `src/core/settings.js`), plus any options you add.
- On-screen pause button (top-right, safe-area aware) shown in-game while the menu is closed, so touch devices do not need Esc.
- Keyboard: Esc pauses in-game, goes back from a sub-view, resumes from the in-game main view, and is ignored on the title screen. Up/Down move focus, Enter/Space activate. `P` still toggles pause in `main.js`.
- Accessible: `role=dialog` + `aria-modal`, focus moves into the menu and returns on close, visible focus ring, `prefers-reduced-motion` honoured, 44px touch targets, `touch-action: manipulation`, panel scrolls within `100dvh` on small landscape phones.

## API

```js
import { createStartMenu, DEFAULT_OPTIONS, attachMenuKeys } from './ui/startmenu.js';
const menu = createStartMenu({ title, tagline, onPlay, canResume, onResume, onQuit, getSettings, onSettings });
menu.open('main');
```

| opt | meaning |
|---|---|
| `title`, `tagline` | heading and subtitle |
| `logo` | image URL shown above the title (title screen only) |
| `controls` | `[[keys, action], ...]` for the Controls view |
| `levels` + `titles` | level ids and `{id: label}`; adds a Levels view (`onPlay(id)`). Without `levels`, Play calls `onPlay()` directly |
| `currentId` | level highlighted in the Levels view; passed to `onPlay` by Play/Restart |
| `labels` | override button/heading text: `DEFAULT_LABELS` = `quit`, `quitTitle`, `quitBody`, `quitConfirm`, `cancel`, `exit` |
| `items` | main-menu order/visibility. Default `['resume','play','levels','controls','options','scores','quit']` (`exit` is also accepted) |
| `options` | Options descriptors, default `DEFAULT_OPTIONS` (below) |
| `getSettings()`, `onSettings(s)` | settings read/write; persist with `saveSettings` |
| `scores` | `{ load(): [{title, entries:[{score, win?, date?, detail?}]}], clear?() }`. Default groups `core/scores.js` by key |
| `onPlay(levelId?)`, `onResume()`, `canResume()` | game callbacks; `canResume()` true means "a run is in progress" (shows pause menu) |
| `onQuit()` | quit to title: reset your game; the menu then shows the title view |
| `onExit()` | real exit (desktop wrapper). Shown as "Exit" on the title. If omitted, `window.__desktopExit` (set by the packaged desktop shell) is used when present |
| `pauseButton` | default `true`; `false` hides the on-screen pause button |

Returned handle: `open(view)`, `close(resumed)`, `toggle()`, `handleKey(e)` (Esc/Up/Down policy; returns true if consumed), `refresh()` (re-evaluate the pause button after `canResume()` changes while closed), `pauseButton`, `isOpen`, `view`.
Call `attachMenuKeys(menu)` to wire `handleKey` to `window` if you do not use `main.js`'s keydown handler.

Option descriptors: `{type:'toggle', key, label}`, `{type:'slider', key, label}` (0..1), `{type:'choice', key, label, values:[[value,label],...]}`.
Extend the defaults and the new keys persist automatically (`sanitizeSettings` passes primitive keys through; `extendSettings({key: default})` adds typed defaults):

```js
options: [...DEFAULT_OPTIONS, { type: 'choice', key: 'difficulty', label: 'Difficulty', values: [['easy', 'Easy'], ['hard', 'Hard']] }]
```

## Theming

Override these CSS custom properties (in `style.css` or a game stylesheet), no JS edits needed:
`--menu-bg` (backdrop), `--menu-panel`, `--menu-accent`, `--menu-text`, `--menu-muted`, `--menu-font`, `--menu-radius`.

## Opt out or replace

- Scaffold without it: `factory new <dir> "<Title>" --web --menu none` (capability `project.new {menu:"none"}`). `main.js` starts the game directly; no `src/ui/`, no menu test, no this doc.
- Replace it: edit `src/ui/startmenu.js` freely. `factory sync` only refreshes `tools/`, never `src/`, so your copy is not overwritten. Keep the `createStartMenu(opts)` shape if you want the docs/tests above to stay true.
- Keep it but hide parts: pass `items`, `options`, `pauseButton: false`.

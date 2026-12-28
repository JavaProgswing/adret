# Contributing

## Before you open a pull request

```powershell
npm install
npm run check
```

`check` runs four things:

| Command | Finds |
|---|---|
| `npm run lint` | Names that do not exist, unused imports and variables, window calls without a handler, tests left out of the list |
| `npm run plugin:check -- plugins/example` | A plugin that no longer fits the rules |
| `npm run build` | Anything Vite can not bundle |
| `npm test` | Broken behaviour |

For the Android app run `.\gradlew.bat assembleDebug` in `mobile_android`.

To make a plugin for your college, read [docs/PLUGINS.md](docs/PLUGINS.md). To draw a landscape, read [docs/SCENES.md](docs/SCENES.md).

## Code

- One file does one job. Services in `electron/services` are plain Node, so they can be tested without a window.
- Put rules (dates, points, limits, what counts as done) in functions without side effects, and test those.
- Fix a bug with a test that fails first. Add the file to `test` in `package.json`.
- Check everything that comes from outside: sites, files, the phone, models and plugins.
- A window reaches the app only through `electron/preload.cjs`. Never turn on Node in a window.
- Comments say why. The code says what.
- Remove what you replace: the old component, its styles and its handler.

## Screens

- One card holds one thing. What a button opens is a card of its own beside or below it, never a longer version of the same card. `More` in `src/components/ui/Rows.jsx` does this.
- Show the few things needed now. Put the rest behind a menu with a name.
- Every fact on a screen should help someone decide, or have an action next to it.
- Button and menu styles live only in `src/styles/controls.css`. Use the tokens (`--accent`, `--text-dim`, `--border`), not fixed colours.
- Use words a new user knows. No internal names, no filler.
- Look at it in light and dark, in a narrow window, with no data and with a lot of it.
- Everything works with the keyboard, and buttons with only an icon have a label.
- Respect reduced motion.

## Never commit

Databases, exports, tokens, `.env` files, pages saved from a college site, or screenshots with real data. Pictures in `docs/screenshots` use invented data.

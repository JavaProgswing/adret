<p align="center">
  <img src="build/icon-256.png" width="96" alt="">
</p>

<h1 align="center">Apex</h1>

<p align="center">
  A day planner for students. Tasks, classes, focus timer, screen time, notes and a local AI assistant in one Windows app, with an Android companion.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="docs/USAGE.md">Guide</a> ·
  <a href="mobile_android/README.md">Android app</a> ·
  <a href="sync_api/README.md">Sync server</a>
</p>

![Today page](docs/screenshots/today.webp)

Your data stays in one SQLite file on your PC. There is no account and no telemetry.

## What it does

- **Today**: one list with your tasks, the next step of each project and today's learning. A timer sits beside it.
- **Search or add**: one box finds anything in Apex, answers a question or adds a task, note or reminder. **Ctrl+Shift+N** opens it from any app.
- **Planner**: tasks, habits and a schedule that fits work around classes, events and coding contests.
- **Time & focus**: focus timer with a floating pill, app activity by hour, daily limits, and a shield that brings you back when you drift.
- **Notes and Journal**: works with an Obsidian vault or on its own. The journal can be locked with a passcode.
- **Assistant**: plans your day, answers from your notes and changes your tasks. It runs on your PC through [Ollama](https://ollama.com).
- **Practice and Progress**: LeetCode and Codeforces practice with spaced reviews, weekly numbers, points and streaks.
- **Network**: follow what friends build and solve, and study a public repository section by section.

| | |
|---|---|
| ![Search, ask or add from one box](docs/screenshots/search.webp) | ![Floating timer settings](docs/screenshots/overlay.webp) |
| ![App activity](docs/screenshots/activity.webp) | ![Schedule](docs/screenshots/schedule.webp) |
| ![Assistant](docs/screenshots/assistant.webp) | ![Notes](docs/screenshots/notes.webp) |
| ![Weekly summary](docs/screenshots/wrapped.webp) | ![Light theme](docs/screenshots/today-light.webp) |

### On your phone

The Android app works on its own or with your PC. It handles tasks, notes, journal and focus, rings real alarms and adds phone screen time.

<p>
  <img src="docs/screenshots/phone-today.webp" width="240" alt="Today on the phone">
  <img src="docs/screenshots/phone-tasks.webp" width="240" alt="Tasks on the phone">
  <img src="docs/screenshots/phone-focus.webp" width="240" alt="A focus block on the phone">
</p>

Screenshots use sample data.

## Install

Get the latest files from [Releases](https://github.com/JavaProgswing/apex-planner/releases/latest):

- **Windows 10 or 11**: `Apex-Setup` installs it. `Apex-portable` runs without installing. They are not code signed, so if SmartScreen appears choose **More info**, then **Run anyway**.
- **Android 8 or newer**: `Apex-Android`. Use it alone, or [connect it to your PC](mobile_android/README.md#connect-it-to-your-pc).

To build it yourself you need [Node.js](https://nodejs.org) 20 or newer and Git. The installer appears in `release/`.

```powershell
git clone https://github.com/JavaProgswing/apex-planner.git
cd apex-planner
npm install
npm run dist
```

### Set it up

**Today** walks you through this the first time you open Apex. You can also do it in any order:

1. **Planner > Schedule > Add** puts in your classes and events. The menu beside it can read a picture of your timetable.
2. App tracking is on from the first start and stays on this PC. **Settings > Activity** turns it off. Daily limits for games, feeds and video are on too: change them in **Time & focus > Protection**.
3. Optional: install [Ollama](https://ollama.com), run `ollama pull qwen3:4b-instruct`, then pick the model in **Settings > AI & privacy**.
4. Optional: link an Obsidian vault in **Settings > Connections** and a phone in **Settings > Phone**.

Everything else is in the [guide](docs/USAGE.md).

## Privacy

- The database is `Documents\Apex\apex.sqlite`. Backups are in **Settings > Backups**.
- The assistant uses a model on your PC unless you choose a cloud one.
- By itself Apex only fetches public contest dates. GitHub, coding profiles, weather, Spotify, Gemini and a sync server are used once you set them up. The [guide](docs/USAGE.md#privacy) lists each one.

## Parts

| Folder | What it is |
|---|---|
| `electron/`, `src/`, `db/` | Windows app: Electron, React, SQLite |
| [`mobile_android/`](mobile_android/README.md) | Android app: Kotlin, Android 8 and newer |
| [`sync_api/`](sync_api/README.md) | Optional server: FastAPI, for syncing away from home Wi-Fi |
| `deploy/oracle/` | Setup script for a small Ubuntu server |

Two browser extensions work alongside it: [Strata](https://github.com/JavaProgswing/strata-browser-extension) sorts tabs and bookmarks, and [Feed Guard](https://github.com/JavaProgswing/feed-guard-browser-extension) removes short-video feeds.

## Development

```powershell
npm run dev     # Vite and Electron with reload
npm test
```

Apex began as one student's tool, so a few parts are specific to SRM Institute (Academia sign-in, day orders). They stay out of the way if you do not use them. Issues and pull requests are welcome.

## License

[MIT](LICENSE). Bundled dependencies keep their own licences. FFmpeg, included through `ffmpeg-static` for journal audio, is GPL-3.0-or-later. Product names and logos belong to their owners.

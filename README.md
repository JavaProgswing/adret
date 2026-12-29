<p align="center">
  <img src="build/icon-256.png" width="96" alt="">
</p>

<h1 align="center">Adret</h1>

<p align="center">
  A day planner for students. Tasks, classes, focus timer, screen time, notes and a local AI assistant in one app for Windows, macOS and Linux, with an Android companion.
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
- **Search or add**: one box finds anything in Adret, answers a question or adds a task, note or reminder. **Ctrl+Shift+N** opens it from any app.
- **Planner**: tasks, habits and a schedule that fits work around classes, events and coding contests.
- **Time & focus**: focus timer with a floating pill, app activity by hour, daily limits, and a shield that brings you back when you drift.
- **Notes and Journal**: works with an Obsidian vault or on its own. The journal can be locked with a passcode.
- **Assistant**: plans your day, answers from your notes and changes your tasks. It runs on your PC through [Ollama](https://ollama.com).
- **Practice and Progress**: LeetCode and Codeforces practice with spaced reviews, weekly numbers, points and streaks.
- **Fitness**: steps, sleep and heart rate from your phone's Health Connect, or straight from a Xiaomi or Redmi watch.
- **Network**: follow what friends build and solve, and study a public repository section by section.

| | |
|---|---|
| ![Search, ask or add from one box](docs/screenshots/search.webp) | ![Floating timer settings](docs/screenshots/overlay.webp) |
| ![App activity](docs/screenshots/activity.webp) | ![Schedule](docs/screenshots/schedule.webp) |
| ![Session history](docs/screenshots/history.webp) | ![Light theme](docs/screenshots/today-light.webp) |
| ![Assistant](docs/screenshots/assistant.webp) | ![Notes](docs/screenshots/notes.webp) |
| ![Fitness](docs/screenshots/fitness.webp) | ![Weather on Today](docs/screenshots/weather.webp) |

### On your phone

The Android app works on its own or with your PC. It handles tasks, notes, journal and focus, rings real alarms and adds phone screen time. It finds the PC over Wi-Fi, a hotspot or USB tethering, and on any other network through your own [sync server](sync_api/README.md).

<p>
  <img src="docs/screenshots/phone-today.webp" width="200" alt="Today on the phone">
  <img src="docs/screenshots/phone-tasks.webp" width="200" alt="Tasks on the phone">
  <img src="docs/screenshots/phone-focus.webp" width="200" alt="A focus block on the phone">
  <img src="docs/screenshots/phone-journal.webp" width="200" alt="Journal on the phone">
</p>

Screenshots use sample data.

## Install

Get the latest files from [Releases](https://github.com/JavaProgswing/adret/releases/latest):

- **Windows 10 or 11**: `Adret-Setup` installs it. `Adret-portable` runs without installing. They are not code signed, so if SmartScreen appears choose **More info**, then **Run anyway**.
- **macOS 11 or newer**: `Adret-macOS`, with `arm64` for Apple chips and `x64` for Intel. It is not signed by Apple: after the first try to open it, choose **System Settings > Privacy & Security > Open Anyway**.
- **Linux**: `Adret-Linux` as an AppImage or `tar.gz`. Make the AppImage executable and run it.
- **Android 8 or newer**: `Adret-Android`. Use it alone, or [connect it to your PC](mobile_android/README.md#connect-it-to-your-pc).

Windows is where Adret is used and tested most. macOS and Linux are new, and a few parts [work only on Windows](docs/USAGE.md#macos-and-linux).

To build it yourself you need [Node.js](https://nodejs.org) 22 and Git. Newer versions also need a C++ compiler. The files for your system appear in `release/`.

```sh
git clone https://github.com/JavaProgswing/adret.git
cd adret
npm install
npm run dist
```

### Set it up

**Today** walks you through this the first time you open Adret. You can also do it in any order:

1. **Planner > Schedule > Add** puts in your classes and events. The menu beside it can read a picture of your timetable.
2. App tracking is on from the first start and stays on this PC. **Settings > Activity** turns it off. Daily limits for games, feeds and video are on too: change them in **Time & focus > Protection**.
3. Optional: **Settings > AI & privacy** checks your PC and sets up [Ollama](https://ollama.com) with the models that fit it.
4. Optional: link an Obsidian vault in **Settings > Connections** and a phone in **Settings > Phone**.

Everything else is in the [guide](docs/USAGE.md).

## Privacy

- The database is `Documents\Adret\adret.sqlite`. Backups are in **Settings > Backups & about**.
- The assistant uses a model on your PC unless you choose a cloud one.
- By itself Adret only fetches public contest dates. GitHub, coding profiles, weather, Spotify, Gemini and a sync server are used once you set them up. The [guide](docs/USAGE.md#privacy) lists each one.

## Parts

| Folder | What it is |
|---|---|
| `electron/`, `src/`, `db/` | Desktop app: Electron, React, SQLite |
| [`mobile_android/`](mobile_android/README.md) | Android app: Kotlin, Android 8 and newer |
| [`sync_api/`](sync_api/README.md) | Optional server: FastAPI, links phone and PC on any network |
| `deploy/oracle/` | Setup script for a small Ubuntu server |

Two browser extensions work alongside it: [Strata](https://github.com/JavaProgswing/strata-browser-extension) sorts tabs and bookmarks, and [Feed Guard](https://github.com/JavaProgswing/feed-guard-browser-extension) removes short-video feeds.

## Development

```powershell
npm run dev     # Vite and Electron with reload
npm test
```

`npm run check` runs the code checks, the build and the tests. [CONTRIBUTING.md](CONTRIBUTING.md) has the guidelines.

Classes can come from a college's own site through a plugin. SRM Academia is included, and [this guide](docs/PLUGINS.md) shows how to make one for yours. You can also [draw your own landscapes](docs/SCENES.md). Issues and pull requests are welcome.

## License

[MIT](LICENSE). Bundled dependencies keep their own licences. FFmpeg, included through `ffmpeg-static` for journal audio, is GPL-3.0-or-later. Product names and logos belong to their owners.

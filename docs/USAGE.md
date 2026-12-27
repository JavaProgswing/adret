# Apex guide

How each part works, and how to set up the optional ones. For an overview see the [README](../README.md).

**Use it:** [Today](#today) · [Planner](#planner) · [Time & focus](#time--focus) · [Notes](#notes) · [Journal](#journal) · [Assistant](#assistant) · [Practice](#practice) · [Progress](#progress) · [Network](#network) · [Search or add](#search-or-add) · [Tray and notifications](#tray-and-notifications)

**Set it up:** [Local AI](#local-ai) · [Obsidian](#obsidian) · [Phone](#phone) · [Answer Lens](#answer-lens) · [SRM Academia](#srm-academia) · [Privacy](#privacy) · [For developers](#for-developers)

## Today

- **Up next** is one list: tasks, the next step of each project, and today's sitting of each learning track. Tick a sitting and that track is done for the day.
- Overdue and due-today tasks lead the list. A task with steps shows its next step, and the small ring opens them.
- One **suggestion** may appear above the list, such as moving overdue tasks to days with room or starting something due today. **Not now** hides it for a while. **Settings > Focus > Planning reminders** turns suggestions off.
- The timer has Focus, Break and Leisure. Pick what to work on and a length, then start.
- A contest appears at the top the day before it starts.
- **Projects** holds each project with its next step and due date. **Learning** holds tracks: a checklist, notes, a timer and a quiz for each topic. **Order and days** sets which weekdays a track runs on.

## Planner

- **Tasks**: type in the box to add one. Click a task to change its date, time, list, repeat, length, reminder, steps, notes, icon and colour. **Suggest steps** drafts steps with the local model. **Lists** renames, recolours, reorders and adds lists.
- **Habits** repeat daily or on chosen days and keep a streak. **Interests** collects ideas for later.
- **Schedule** shows seven days as a **Week** grid or an **Agenda**. **Add** makes a time block or a deadline. The menu beside it has time off, study hours and **Import from a picture**, which reads a timetable photo with a local vision model.

LeetCode and Codeforces contests are added for you with a **Register** link. Rounds only for Division 1 are left out.

## Time & focus

- **Timer** and **Session history**: what you timed today and before. Use the arrows or pick a date to see any saved day.
- **App activity**: active time by hour, app and topic. After a few minutes without input, time counts as idle. **Settings > Activity > App categories** sets which apps count as work.
- **Protection > Daily limits**: games, social feeds, video and films. When time runs out, Apex covers the screen. Lower limits apply now and higher ones from tomorrow. You get two 10-minute extensions a day, each after a short puzzle you can turn off.
- **Protection** applies to every focus timer. *Off* blocks nothing, *Remind* sends a notification, *Block* covers the app, and *Lock* also keeps the timer from being stopped. **Emergency stop** ends a locked timer.
  - **Block distractions** covers social feeds, video, games and anything you add. **Allow only my apps** blocks everything else. Study videos and coursework stay open.
  - Apex checks the app in front every two seconds, by program name and window title. AI does not decide what is blocked.
  - The **Distractions** menu on the timer changes this for one block.
- **Reminders**: your own reminders, contests, and when Apex may speak up.
- **Check-ins**: if you stay in another app during a focus block, Apex asks whether you are still on it, on top of that app. While you are using Apex itself, the question appears inside it instead. On task, nothing appears. The phone asks the same with a notification.

A small timer pill can stay on screen while you focus. It hides behind fullscreen apps and lets clicks through. Rest the mouse on it to add five minutes, take a break or finish. **Hide** puts it away until the next timer. **Settings > Focus > Focus overlay** sets its place, screen, layout, size, colours and what opens it.

## Notes

With an Obsidian vault linked, Notes shows the files in that vault. **New note** and **Edit in Obsidian** open Obsidian, and Apex picks up changes when you return.

- **Ask your notes** answers from them and shows which ones it used.
- **Summarise**, **Quiz**, **Find gaps** and **Clean up** work on one note. **Add to this note** saves the result at the end of the file.
- **Checklists** shows the lists inside your notes. Open one to tick, rename, add or remove items: Apex changes only that line of the note, and **Undo** puts it back. **Choose lists** sets which ones show. A list untouched for two months stays hidden until you pick it.

Without a vault, Notes has its own Markdown editor with `[[links]]` between notes.

## Journal

One entry a day, saved as you type. You can add voice notes and files (25 MB each, up to 30 a day). They are stored in the database and included in backups.

**Lock** sets a passcode. An open journal locks again after 15 minutes without use. Keep the recovery code: without it a forgotten passcode cannot be undone. The journal is never written to your Obsidian vault.

## Assistant

Ask a question or say what to do, such as "remind me at six" or "start 45 minutes on the compiler assignment". The button beside **Actions** shows what it can read and lets you change the day, notes or model.

## Practice

Pick a set or a topic, start the timer and log how it went. A solved problem returns after 7 days, one with a hint after 3, and a failed one the next day. **Drills** has seven short games: flash sums, sprint, make 24, number span, grid recall, binary and hex, and Big O. **Profiles** shows your LeetCode, Codeforces and CodeChef numbers.

## Progress

**This week** compares focus, work apps, phone time and tasks with the week before. **Day** shows one day as a timeline, with work you did not time, tasks still open and plan areas not started. Save the time, finish or move the task, or start a timer from there. **Settings > Reminders** can tell you in the evening when something is left. **Wrapped** sums up a day, week or month. **Milestones** has your level, streaks and awards.

| Action                         | Points                                                                 |
| ------------------------------ | ---------------------------------------------------------------------- |
| Finish a task                  | 10, +5 if P1/P2, +5 if before its deadline                             |
| Habit tick                     | 6                                                                      |
| Focus timer                    | 2 per 10 productive minutes (+3 if it runs to the end), up to 60 a day |
| Journal entry (20+ words)      | 10, +5 at 150 words                                                    |
| Note created or edited         | 3 each, up to 15 a day                                                 |
| Peer topic note (in `Peers/…`) | 5                                                                      |
| Peer follow-up done            | 15                                                                     |
| LeetCode / Codeforces solve    | 10, +5 for hard / 1600+                                                |
| Journal or practice streak     | +2 per day of the streak, up to +10 a day                              |

## Network

- **People**: add friends by GitHub, LeetCode or Codeforces name. The menu has the leaderboard, import and export.
- **Follow-ups**: who to write to, and when.
- **Explore**: repositories and topics from people you follow, and projects close to your own ideas.

**Study a repository**

1. **Network > Explore**: search a topic, or choose one of your projects to find similar public ones.
2. Open a result. **Overview** lists its main files in reading order.
3. **Study** shows one section at a time with an explanation. Use **Simpler**, **Ask** or **Test me**, and add a note if you want. **Got it, next** saves your place.
4. **Ask** answers questions about the repository. Name a file and its code is read first.
5. **Similar** finds public repositories like it and compares it with one of yours.
6. At the end, add the suggested small version to your projects.

Explanations need Ollama. Reading, notes and progress work without it. AI text can be wrong, so check it against the code.

**Settings > Appearance** can hide Network from the sidebar. It also holds the themes. **Match Windows** switches between one dark and one light theme of your choice.

## Search or add

**Ctrl+K** in Apex, or **Ctrl+Shift+N** from anywhere, opens one box. The button is at the foot of the sidebar. Type a few words to find tasks, projects, topics, notes, people, classes, pages and settings. Ask a question to get an answer from the local model. Anything else can be added as a task or a note. Use the arrow keys and Enter. Esc closes it. The journal is never searched.

| Type | To get |
|---|---|
| `Email the lab report p1 30m due fri` | A task with priority, estimate and deadline |
| `remind me to call the bank at 6pm` | A reminder |
| `move gym to friday`, `finish lab report`, `make lab report p1` | A change to a task, shown first, with undo |
| `move everything overdue to tomorrow` | A change to several tasks |
| `i only have 1 hour today` | A new plan for your open tasks to look over and apply |
| `break down the lab report` | Steps for that task |
| `what is due this week`, `what should i do next`, `what am i behind on` | An answer from your own tasks |
| `note: …` | A note |
| `j: …` | A line in today's journal, even while it is locked |
| `d: …` | A line in today's Obsidian daily note |
| `f: 50m Two Sum` | A focus block that starts now |
| `? …` | An answer from the local model |

Other shortcuts: **Ctrl+S** save, and in the built-in notes editor **Ctrl+N** new note and **Ctrl+E** preview.

## Tray and notifications

Right-click the tray icon to see the current timer or next class, start focus on a task, add ten minutes, or pause notifications for one hour, three hours or until tomorrow. **Settings > Appearance > Keep Apex running when I close the window** keeps it there.

**Settings > Reminders** has a switch for each kind of notification and the hours they are allowed in.

## Local AI

1. Install [Ollama](https://ollama.com).
2. Pull a chat model that fits your PC. `ollama pull qwen3:4b-instruct` works with about 4 GB of graphics memory.
3. For timetable pictures, also pull a vision model such as `llama3.2-vision`.
4. Pick the model in **Settings > AI & privacy**. **About you** there tells it your course, interests and goals.

Apex starts Ollama when needed. Planning, timers, notes and tracking all work without it. Check important answers: small models make mistakes.

## Obsidian

**Settings > Connections > Obsidian**: choose your vault and switch it on. Apex follows Obsidian's own daily note settings and writes only these parts:

- **Captured**: lines you send with `d:`.
- **Focus**: one line for each finished focus block.
- **Apex summary**: focus, top distractions, tasks done and goals. Running it again replaces it.
- **Weekly review** in `Reviews/`: a table for the week and totals. Your own sections are never overwritten.

## Phone

Install the app from [`mobile_android/`](../mobile_android/README.md), then choose how it connects:

- **On its own**: choose **Just this phone** the first time it opens. Tasks, notes, journal, alarms and focus all work without a PC. Link one later and what you wrote moves over, once.
- **Same Wi-Fi, no server**: in **Settings > Phone** show the code. On the phone open **Settings > Desktop > Scan the code**, or type the six digits. Allow Apex through Windows Firewall on private networks if asked.
- **Anywhere**: run the [sync server](../sync_api/README.md), enter its address in **Settings > Phone**, press **Add a phone** and scan the QR code.

Changes made without a connection wait on the phone and are sent when it returns.

The plan reaches the phone within 15 minutes, or at once with **Sync now** in the phone's settings. Phone screen time, tasks, notes, alarms and focus blocks come back the same way.

On the phone, swipe a task right to finish it or left to move it to tomorrow, and tap it for dates, steps, list, repeat, length, reminder and look. Every change can be undone. Long-press the app icon to start focus, add a task, search or write in the journal. The search button finds, adds and moves tasks. On the same Wi-Fi as the computer it also answers questions and replans the day.

Hold a task to select several, then finish, move, sort or delete them together. **Done** shows finished tasks.

With the PC on the same Wi-Fi, the phone also opens:

- **Notes**: read, edit, tick and ask your PC's notes. A note written on the phone is saved in a **Phone** folder.
- **Journal on your PC**: read and edit past days after you enter the journal passcode. It locks again when you leave the app.
- **Your days**: focus sessions of any day, time you did not track, and tasks left open. **Add past time** logs work you forgot to time.
- **Protection on your PC**: what a focus block blocks there.

**Activity > Focus** starts a block on the phone or, on the same Wi-Fi, on your PC. Add five minutes, take a break, go back to work or finish from there, from Today or from the notification. A **Focus** tile can be added to Android's quick settings. During a strict block, a short puzzle opens a blocked app for five minutes. Locked blocks stay shut.

## Answer Lens

An optional tool for self-study, off by default. Turn it on in **Settings > Connections > Answer Lens** and press **Ctrl+Alt+A**. It reads questions on your screen, or on a phone connected by USB, and marks the answer beside them. Amber means unsure. It can use a local vision model or Gemini with your own key. Do not use it where outside help is not allowed.

## SRM Academia

For students of SRM Institute. **Planner > Schedule > Sign in** opens Academia's own page. Apex keeps that session and never sees your password. Classes and day orders update twice a day. When a semester ends its classes stop showing, and the next ones load once Academia lists them.

## Privacy

Everything is stored in `Documents\Apex\apex.sqlite`.

- **That file is not encrypted.** Journal entries, voice notes, notes, tasks, app activity and screen recaps can be read by any program or person with access to your Windows account. The journal passcode locks the page in Apex, not the file. Backups are plain copies too.
- Assistant chats, **About you** and your Gemini key are encrypted with your Windows account.
- App activity keeps the app and a general label such as *YouTube*, not the page title, for 32 days.
- Your sync server receives data over HTTPS and stores it unencrypted. The same Wi-Fi link is not encrypted, so use it on networks you trust. Journal pages you open on the phone are the exception: they are encrypted on the way, which stops someone listening but not someone who can change the traffic.

To protect the file if the PC is lost, turn on device encryption in Windows.

Apex contacts these services, and only for the reason shown:

| Service | When | What is sent |
|---|---|---|
| LeetCode, Codeforces | Every few hours, for contest dates | Nothing about you |
| LeetCode, Codeforces, CodeChef | After you enter a username or add a person | That username |
| GitHub | When you look up people or repositories | Names, searches, and your token if you add one |
| Open-Meteo | After you set a city | The city |
| Spotify | After you connect it | Playback requests |
| Gemini | After you add a key and choose it | The question, screenshot or text you use it for |
| SRM Academia | After you sign in | Your session with Academia |
| Your sync server | After you pair | Tasks, notes, alarms, focus state, phone screen time |
| Ollama | On your PC | Models with `cloud` in their name send text to ollama.com |

The journal is not sent to any AI unless you allow it in **Settings > AI & privacy**. Entries you write on the phone pass through your sync server on their way to the PC.

The microphone is used only when you start it: for voice notes, for screen recaps with sound, and for the optional clip recorder. That recorder saves nearby speech as files on your PC, so tell people before you use it.

Make a copy in **Settings > Backups** before you move to another PC.

## For developers

```
electron/main.cjs        windows, tray, IPC
electron/preload.cjs     the window.apex bridge
electron/services/       one file for each feature, plain Node, most without Electron
electron/lens/           Answer Lens overlay
src/components/pages/    one file for each page
src/styles/              design tokens and page styles
db/schema.sql            tables; later changes are in services/db.cjs
mobile_android/          Android app
sync_api/                sync server
tests/                   node:test
tools/                   build, install and check scripts
```

```powershell
npm install
npm run dev              # reload on change
npm test
npm run dist             # installer and portable build in release/
npm run desktop:install  # test, build and update an installed Apex, with a backup first
```

- If `better-sqlite3` fails to load, run `npm run rebuild`.
- Set `APEX_DB_DIR` to an empty folder to try Apex without touching your own data.
- App tracking, the overlay and the installer are for Windows. The interface may start on macOS or Linux, but that is not tested.

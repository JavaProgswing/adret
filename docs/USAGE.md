# Adret guide

How each part works, and how to set up the optional ones. For an overview see the [README](../README.md).

**Use it:** [Today](#today) · [Planner](#planner) · [Time & focus](#time--focus) · [Notes](#notes) · [Journal](#journal) · [Fitness](#fitness) · [Assistant](#assistant) · [Practice](#practice) · [Progress](#progress) · [Network](#network) · [Search or add](#search-or-add) · [Tray and notifications](#tray-and-notifications)

**Set it up:** [Local AI](#local-ai) · [Obsidian](#obsidian) · [Phone](#phone) · [Answer Lens](#answer-lens) · [Plugins](#plugins) · [Privacy](#privacy) · [For developers](#for-developers)

## Today

- **Up next** is one list: tasks, the next step of each project, and today's sitting of each learning track. Tick a sitting and that track is done for the day.
- Overdue and due-today tasks lead the list. A task with steps shows its next step, and the small ring opens them.
- One **suggestion** may appear above the list, such as moving overdue tasks to days with room or starting something due today. **Not now** hides it for a while. **Settings > Focus > Planning reminders** turns suggestions off.
- The timer has Focus, Break and Leisure. Pick what to work on and a length, then start.
- A contest appears at the top the day before it starts.
- **Recap** under the timer's Options writes down each focus block when it ends: how long you were on the task, off it and away, what you worked on, the pages in order and where to go on. It looks at the screen once a minute, never at private windows, and is off until you turn it on.
  - The text on those pictures is read on this PC, and the local model may only write about what was read there. Without a model you still get the pages and times.
  - *On track* or *Drifted* comes from the apps and sites that were in front, not from the model. A video you watch counts as being there.
  - **Time & focus > Session history** keeps them. **Write again** redoes an older one from its pictures. On the phone they are under **Activity > Focus > Recaps**.
- Steps skipped at the first start wait on Today under **Finish setting up**.
- The **picture** follows the time of day and moves along with your points. It fits the day: a contest, something due, a day off, the season or a holiday. Double-click the picture to look through them. **Settings > Appearance > Scenery** picks one, sets one per weekday, adds your own days such as a birthday, and changes the weather.
- **Weather**: turn it on in **Settings > Appearance > Scenery**, for where this PC is or for a city you type. Today then shows the temperature, and the picture follows the real sky, sunrise and sunset. Click it for the next hours, rain, UV and air quality. It is a forecast for an area of about 10 km, not a measurement at your window, so a shower nearby can show up or be missed. The phone has its own place, under **Settings > Weather**.
- **Projects** holds each project with its next step and due date. **Learning** holds tracks: a checklist, notes, a timer and a quiz for each topic. Press the track's name to change track. Your own tracks come first, and **Library** opens the ready-made ones. **Manage tracks** in the same menu sets the order, weekdays and minutes of each track, parks or finishes one, and hides parts of the library. **Find** searches a track and shows finished items. Menus on projects, tracks and tasks delete finished ones. Time you spent stays in your history.

## Planner

- **Tasks**: type in the box to add one. A date, length or priority in it is read as you type: `lab report friday 1h p1`. The list is grouped by date, and a task can be dragged to Today, Tomorrow or No date. Click one to change its date, time, list, repeat, length, reminder, steps, notes, icon and colour. **Suggest steps** drafts steps with the local model. **Lists** renames, recolours, reorders and adds lists.
- **Habits** repeat daily or on chosen days and show the last week and the streak. **Interests** collects ideas for later.
- **Schedule** shows seven days as a **Week** grid or an **Agenda**. **Add** makes a time block or a deadline. The menu beside it has **Hours and time off**, for when you want to work and which days are free, and **Import from a picture**, which reads a photo of your timetable with a local vision model and lets you correct every row before it is added.

- **Plan my day**, in the Assistant's **Actions** menu, in search or on the phone, fits your open tasks between classes, events and breaks. What is due at an hour is placed before that hour. Leave out what you do not want, then **Add to schedule**. When a block begins, a notification offers to start its timer.

LeetCode and Codeforces contests are added for you with a **Register** link. Rounds only for Division 1 are left out.

## Time & focus

- **Timer** and **Session history**: what you timed today and before. **Add past time** logs work you did without a timer. Use the arrows or pick a date to see any saved day. Sessions are a row of cards: rest the mouse on one to open it, or click to keep it open. **Where focus went** below shows what took the most time, with **Start again** on each.
- **App activity**: active time by hour, app and topic. See a day, a week, a month, three months or a year, and step back as far as Adret has been running. After a few minutes without input, time counts as idle. **Settings > Activity > App categories** sets which apps count as work.
- **Protection > Daily limits**: games, social feeds, video and films. When time runs out, Adret covers the screen. Lower limits apply now and higher ones from tomorrow. You get two 10-minute extensions a day, each after a short puzzle you can turn off. The PC and a linked phone share one set of limits, and each counts its own minutes.
- **Protection** applies to every focus timer. *Off* blocks nothing, *Remind* sends a notification, *Block* covers the screen, and *Lock* also keeps the timer from being stopped. **Emergency stop** ends a locked timer, twice a day.
  - While a block is locked, so is everything that could loosen it: protection and its lists, daily limits, app categories, tracking, reminders, restoring a backup and quitting Adret. The page says until when, and a linked phone locks the same things.
  - **Block distractions** covers social feeds, video, games and anything you add. **Allow only my apps** blocks everything else. Study videos and coursework stay open.
  - Adret checks the app in front every two seconds, by program name and window title. AI does not decide what is blocked.
  - After a distraction it checks every second and reminds you sooner, also once you are back. Five steady minutes on the task end that.
  - In a browser it judges the site, not the browser, also in private windows. Blocking YouTube covers that page and offers to close it, and your other tabs stay open. With *Block* a puzzle opens that one site for five minutes, with *Lock* nothing does. With *Remind*, **It's for this** keeps a site open until the block ends.
  - The lock holds you to your own plan. Someone who ends Adret in the Task Manager gets past it.
  - The **Distractions** menu on the timer changes this for one block.
- **Reminders**: your own reminders, contests, and when Adret may speak up.
- **Check-ins**: if you stay in another app during a focus block, Adret asks whether you are still on it, on top of that app. While you are using Adret itself, the question appears inside it instead. On task, nothing appears. The phone asks the same with a notification.

A small see-through panel can stay on screen while you focus. When time is up it opens with **Dismiss**, **Break** and **Repeat**. It hides behind fullscreen apps and lets clicks through. Rest the mouse on it to add five minutes, take a break or finish. **Hide** puts it away until the next timer. **Settings > Focus > Focus overlay** sets its place, screen, layout, size, colours and what opens it.

## Notes

With an Obsidian vault linked, Notes shows the files in that vault. **New note** and **Edit in Obsidian** open Obsidian, and Adret picks up changes when you return.

- **Ask your notes** answers from them and shows which ones it used.
- **Summarise**, **Quiz**, **Find gaps** and **Clean up** work on one note. **Add to this note** saves the result at the end of the file.
- **Checklists** shows the lists inside your notes. Open one to tick, rename, add or remove items: Adret changes only that line of the note, and **Undo** puts it back. **Choose lists** sets which ones show. A list untouched for two months stays hidden until you pick it.

Without a vault, Notes has its own Markdown editor with `[[links]]` between notes.

## Journal

Each day is a list of moments with their time. Write in the line at the bottom to add one, or click a moment to change it. Emptying a moment removes it. Everything is saved as you type. The calendar marks the days you wrote on, and search looks through the start of each entry.

The microphone records a voice note, and the **⋯** menu attaches files (25 MB each, up to 30 a day), adds what you did, or writes a summary. They are stored in the database and included in backups.

**Set a passcode** locks the journal. You can still add an entry without unlocking it. An open journal locks again after 15 minutes without use. Keep the recovery code: without it a forgotten passcode cannot be undone. The journal is never written to your Obsidian vault.

## Fitness

The rings are your last seven days, and a full ring is a day that reached the step goal. Click one to open that day, or the goal to change it. When today has no numbers yet, the newest day with some opens.

- **The rest of today** fits a focus block, a walk and a bedtime around your classes, events, daylight and rain. After a short night it asks for less. **Start** begins the timer.
- Each tile shows the day's value, what is usual for you, and the last two weeks. Click a tile to see where the value lies and what it means, with the source. A value that was not measured shows the last known one with its date.
- **Through the day** puts sleep, classes, work, steps, pulse and stress on one line of hours. Point at it to read any moment.
- A sleep under three hours that began in the daytime counts as a nap and stays out of your nights.

**Trends** shows one measure at a time: steps, sleep, pulse, stress or work.

- Every square is a day, and a stronger colour means more. Point at one to read it, click it to open that day. The arrow keys work too.
- A step goal you rarely reach would make all squares look alike, so your days are then held against each other. A measure with few days shows only those.
- **Your usual week** has the same squares for every hour of the week, so you see when your pulse, stress or steps are highest. It starts as **Your usual day** until every weekday has enough hours.
- **By what you do** compares pulse and stress asleep, in class, at work, on the move and in your free time. Classes come from the [timetable](#planner). Adret remembers a timetable when you replace it, but knows nothing of the ones before it was installed.
- Below that is what holds up over many days, such as "In class: 7 higher". Adret learns it on this PC from your own days and only says what stays true when it is checked against chance. Two weeks of readings are the least it needs. It makes no predictions: most of what moves a pulse is not something a watch can see.
- **Compare** lines everything up for 30 days, 3 months, a year or longer, and says what goes with what.
- **Ask about it** takes the question to the [Assistant](#assistant).

**Alerts** belong to the device that measures them, so you find them under your watch and your phone in **Devices**: a walk that still fits before your next class, time for bed, a resting pulse above your usual, or a high pulse, high stress or low oxygen reading. Each limit shows how often it would have spoken up in the last 30 days. Alerts wait while you focus, except for pulse and oxygen, and stop at night. The PC and the phone share these switches and never say the same thing twice. A watch is not a medical device: feel unwell, see a doctor.

**Devices** has a tile for each thing that brings numbers: your watch, your phone, a heart rate sensor and imported days. Click one to see what belongs to it. To add a watch, choose its name. One that is near is recognised.

- **Through the phone** works with any watch whose app saves to Health Connect, on Android 14 or newer: Mi Fitness, Samsung Health, Garmin Connect, Google Health (Fitbit, Pixel Watch), Zepp (Amazfit), CMF, Oura, Whoop, Withings and more. Turn on Health Connect in that app, then open **Settings > Fitness** in Adret on the phone. The phone sends the days to the PC and shows what the PC read. **Older days > Bring in** on the phone also fetches what Health Connect has from before.
- **Straight to this PC** is for Xiaomi and Redmi watches, over Bluetooth while they are near. Pairing in Windows is not needed. The watch answers only to someone who knows its key, which Mi Fitness has. Plug the phone in with [USB debugging](https://developer.android.com/studio/debug/dev-options) on and press **Connect**: Adret reads the key from the Mi Fitness log and tries it on the watch.
  - No key found? Open Mi Fitness, let it sync the watch and try again, or paste the key yourself. [Gadgetbridge explains the other ways to get it](https://gadgetbridge.org/basics/pairing/huami-xiaomi-server/).
  - Removing the watch from Mi Fitness or resetting it makes a new key.
  - A watch talks to one device at a time, so Adret takes turns with the phone. It connects, reads for a few seconds and lets go again, also of the link Windows keeps open by itself. When the phone has already sent the last hours, the PC leaves the watch alone. **Connection > Read the watch** changes that to every hour, or only when you ask.
  - **Disconnect** hands the watch to the phone at once and keeps the PC away from it until you press **Connect**. The phone has the same switch under **Settings > Fitness**.
  - **Pause Bluetooth on the phone** helps when the phone does not let go. When you press **Update** and the phone has the watch, Adret turns Bluetooth off on the plugged-in phone, reads the watch and turns it on again. Earphones drop out for that time. Some phones, such as OnePlus, do not allow that over the cable and show a question to tap instead.
  - **Measuring** and **The watch buzzes for** are the watch's own settings. Something that is off there, such as stress or blood oxygen through the day, never reaches Adret, so the page says so once and can turn it on. Measuring more uses more of the watch's battery.
  - Days are only read, and the watch's own app still gets everything. Bands use another kind of connection, so take the phone for them. It is tested with a Redmi Watch 5 Lite. Other Xiaomi and Redmi watches speak the same language but are untried, so take the phone if one does not answer.
- **Imported days** reads the export of your Xiaomi account, which goes back to the first day of the watch. On the [Xiaomi account page](https://account.xiaomi.com/) choose **Privacy > Manage your data > Mi Fitness > Download**. The mail that follows has a link and a password. Choose the zip in Adret and type the password there. It is read on this PC.
  - For any other watch or app choose **Another app** and a CSV with one row for each day. The first row names the columns. Only `date` (2026-03-05) is needed, the rest can be any of `steps`, `km`, `miles`, `calories`, `asleep`, `awake at`, `sleep`, `deep`, `light`, `rem`, `awake`, `resting pulse`, `lowest pulse`, `highest pulse`, `average pulse`, `oxygen`, `stress` and `hrv`. Sleep needs `asleep` and `awake at`. A table fills gaps and never replaces what Xiaomi's export says.
- **Heart rate sensor** shows the live pulse of a chest strap, or of a watch that shares it.

## Assistant

Ask a question or say what to do. The button beside **Actions** shows what it can read and lets you change the day, notes or model.

| Say | To get |
|---|---|
| `plan my day`, `plan tomorrow evening` | Your tasks fitted into the free time, to look over and save |
| `gym tomorrow 7am to 8am`, `meeting friday at 3` | A time block, with a warning when something is there already |
| `remind me tomorrow at 9 to call the bank` | A reminder |
| `add tasks: slides, email Sam, read chapter 4` | Several tasks at once |
| `start 45 minutes on the compiler assignment`, `10 more minutes`, `stop the timer` | The timer |
| `break down the lab report` | Steps for that task |
| `how much time is left today`, `when is my next class`, `how much did I focus this week` | An answer from what is saved |

Questions about your tasks, dates and courses are answered from what is saved, without a model. So are questions about your [fitness](#fitness), such as "when am I most stressed", "steps in May against June" or "how did I sleep last night". For anything open, such as "how can I sleep better", the numbers go to the model on this PC and never to a cloud model. **Settings > Assistant > Fitness** turns that off.

A change always shows a card first, and nothing happens until you confirm it.

## Practice

Pick a set or a topic, start the timer and log how it went. A solved problem returns after 7 days, one with a hint after 3, and a failed one the next day. **Drills** has short games: flash sums, quick maths, binary and hex, encoding, and **My courses**.

**LeetCode and Codeforces** suggestions skip what you have solved and stay near your rating, with a reason on each. LeetCode only shows the last few solves of a profile, so choose **Read my list** once. Adret opens a page in your own browser, where you are signed in already, and you copy it. Nothing is read until you do. New solves are added by themselves, and the list stays if LeetCode signs you out. **Sign in inside Adret** is in the menu, but LeetCode's security check may refuse it.

**My courses** asks questions from your own syllabus. Choose a folder, or drop a syllabus and course plans (PDF, scanned PDF, Word, PowerPoint, Excel or text), check what was found, and tick the test dates you want as tasks. The local model writes each question and then answers it without seeing the key. Questions where the two disagree are dropped, but some mistakes can still get through. The same list is under **Settings > Schedule > Courses**. The files are read on this PC.

**Profiles** shows your LeetCode, Codeforces and CodeChef numbers. They update by themselves, or with **Refresh**. The menu beside it changes your accounts.

## Progress

**This week** compares focus, work apps, phone time and tasks with the week before. **Day** shows one day as a timeline, with work you did not time, tasks still open and plan areas not started. Save the time, finish or move the task, or start a timer from there. **Settings > Reminders** can tell you in the evening when something is left. **Wrapped** sums up a day, week or month. **Milestones** has your level, streaks and awards, and your daily goal beside today's points.

| Action                         | Points                                                                 |
| ------------------------------ | ---------------------------------------------------------------------- |
| Finish a task                  | 10, +5 if P1/P2, +5 if before its deadline                             |
| Habit tick                     | 6                                                                      |
| Focus timer                    | 2 per 10 productive minutes (+3 if it runs to the end), up to 60 a day |
| Journal entry (20+ words)      | 10, +5 at 150 words                                                    |
| Note created or edited         | 3 each, up to 15 a day                                                 |
| Note on someone's topic        | 5                                                                      |
| Follow-up done                 | 15                                                                     |
| LeetCode / Codeforces solve    | 10, +5 for hard / 1600+                                                |
| Journal or practice streak     | +2 per day of the streak, up to +10 a day                              |

## Network

- **People**: add friends by GitHub, LeetCode or Codeforces name. The menu has the leaderboard, import and export.
- **Follow-ups**: who to write to, what about and when. A notification at 9 am or a task due at 6 pm reminds you. **Done** logs that you spoke.
- **Activity**: what people you follow pushed. Pick a repository to see its changes, **Sum it up**, or start a project from it.
- **Explore**: repositories and topics from people you follow, and projects close to your own ideas.

**Study a repository**

1. **Network > Explore**: search a topic, or choose one of your projects to find similar public ones.
2. Open a result. **Overview** lists its main files in reading order. The menu on a project under **Continue studying** marks it as finished or removes it.
3. **Study** shows one section at a time with an explanation. Use **Simpler**, **Ask** or **Test me**, and add a note if you want. **Got it, next** saves your place.
4. **Ask** answers questions about the repository. Name a file and its code is read first.
5. **Similar** finds public repositories like it and compares it with one of yours.
6. At the end, add the suggested small version to your projects.

Explanations need Ollama. Reading, notes and progress work without it. AI text can be wrong, so check it against the code.

**Settings > Appearance** can hide Network from the sidebar. It also holds the four themes: Black for OLED screens, Dark, Light, and Paper, a warm page for reading. **Match system** switches between one dark and one light theme of your choice. The phone has the same four under **Settings > Theme**.

## Search or add

**Ctrl+K** in Adret, or **Ctrl+Shift+N** from anywhere, opens one box. The button is at the foot of the sidebar. Type a few words to find tasks, projects, topics, notes, people, classes, pages and settings. Ask a question to get an answer from the local model. Anything else can be added as a task or a note. Use the arrow keys and Enter. Esc closes it. The journal is never searched.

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

Right-click the tray icon to see the current timer or next class, start focus on a task, add ten minutes, or pause notifications for one hour, three hours or until tomorrow. **Settings > Appearance > Keep running when I close the window** keeps it there.

**Settings > Reminders** has a switch for each kind of notification and the hours they are allowed in. When notifications are off in Windows itself, Adret says so there and shows its own cards instead.

## Local AI

**Settings > AI & privacy > Local AI** looks at your graphics card and memory and shows which models fit. One button gets Ollama and the models you miss, with their size on it. Each can be had on its own too. Models you already have are kept.

The same page starts, stops, updates or removes Ollama. **Power saver** turns on by itself on battery and over full-screen apps, or by hand there, in the tray menu or in search. While it is on, models leave memory about 20 seconds after an answer, screen checks stop, recaps look at the screen once a minute and moving pictures stand still.

**Models** lists every model with its size and what Adret uses it for. Delete the ones you do not need, get another by name, or press **Move** to keep them all in a different folder. Adret checks the copies before it removes the old files. The folder shown is the one Ollama really reads. If a setting in Windows or in Ollama's own window names another one, a **Fix it** button corrects it. Models left behind in a folder Ollama no longer reads are listed too, so you can delete them.

- Leave the model on **Automatic** to use the best one you have for each job: chat, pictures, code and search.
- **About you** tells it your course, interests and goals.

Keep Ollama's models on an internal SSD if you can. From a USB hard disk, the first answer can wait half a minute for the model to load.

Adret starts Ollama when needed. Planning, timers, notes and tracking all work without it. Check important answers: small models make mistakes.

## Obsidian

**Settings > Connections > Obsidian**: choose your vault and switch it on. Adret follows Obsidian's own daily note settings and writes only these parts:

- **Captured**: lines you send with `d:`.
- **Focus**: one line for each finished focus block.
- **Day summary**: focus, top distractions, tasks done and goals. Running it again replaces it.
- **Weekly review** in `Reviews/`: a table for the week and totals. Your own sections are never overwritten.

## Phone

Install the app from [`mobile_android/`](../mobile_android/README.md), then choose how it connects:

- **On its own**: choose **Just this phone** the first time it opens. Tasks, notes, journal, alarms and focus all work without a PC. Link one later and what you wrote moves over, once.
- **Nearby, no server**: in **Settings > Phone** press **Show code**. On the phone open **Settings > Desktop > Scan the code**, or type the six digits. This works on the same Wi-Fi, on a hotspot from either device and over USB tethering. The phone finds the PC again when its address changes. Allow Adret through Windows Firewall if asked.
- **Any network**: run the [sync server](../sync_api/README.md) and enter its address in **Settings > Phone**. The same code then links the phone to your PC and to the server in one scan. When the PC is not nearby, the phone reaches it through the server, as long as Adret is open on the PC and both are online. **Phones on any network** turns this off.

Changes made without a connection wait on the phone and are sent when it returns.

The plan reaches the phone within 15 minutes, or at once with **Sync now** in the phone's settings. Phone screen time, tasks, notes, alarms and focus blocks come back the same way.

On the phone, swipe a task right to finish it or left to move it to tomorrow, and tap it for dates, steps, list, repeat, length, reminder and look. Every change can be undone. Long-press the app icon to start focus, add a task, search or write in the journal. The **+** button adds what fits the page. Hold it to choose: a task, an entry, a note, past time or a focus block.

**Schedule** on Today shows the classes, events and planned tasks still ahead, or tomorrow's once today is over. **Start** begins the block that is on.

The search button finds tasks, notes, pages and settings, and adds or moves tasks. While the PC is in reach it also answers questions, plans the day, adds to the schedule and changes the timer.

Hold the picture on Today to choose the scenery. Hold a task to select several, then finish, move, sort or delete them together. **Done** shows finished tasks.

While the PC is in reach, nearby or through your server, the phone also opens:

- **Notes**: read, edit, tick and ask your PC's notes. A note written on the phone is saved in a **Phone** folder.
- **Journal on your PC**: read and edit past days after you enter the journal passcode. One **Unlock** opens these and what you wrote on the phone. It locks again when you leave the app.
- **Your days**: focus sessions of any day, time you did not track, and tasks left open. **Add past time** logs work you forgot to time.
- **Protection on your PC**: what a focus block blocks there.
- **Recaps**: how each block went, its pages and pictures, and where to go on.
- **Fitness**: today's plan from your PC, what stands out, and four months of steps, sleep, pulse, stress or work as squares. Slide over them to read a day, tap one to open it. Without a PC it shows what Health Connect has. Alerts come here too when Adret may read in the background.

When the PC is off, the phone says so and keeps showing the last list of notes and days.

**Journal** starts an empty day with a question you can answer by typing or talking. Once unlocked it shows the month, what you wrote on this day before, and every earlier day.

**Activity > Focus** starts a block on the phone or, while it is in reach, on your PC. Add five minutes, take a break, go back to work or finish from there, from Today or from the notification. A **Focus** tile can be added to Android's quick settings. During a strict block, a short puzzle opens a blocked app for five minutes.

A locked block keeps blocked apps shut, and with them the settings that could open them: limits, app kinds and the guard itself.

**Sites in browsers**, under **Permissions** in the phone's settings, covers distracting sites in Chrome, Brave, Firefox, Edge, Samsung Internet and others, during a block and once a daily limit is used up. Android asks you to turn it on under Accessibility, because that is the only way to see which site is open. If it says “Restricted setting”, open **App info** for Adret, tap **⋮** and choose **Allow restricted settings**, then try again. Android does this for apps that did not come from a store. Adret reads the address and not the page, and keeps nothing. Without it, only apps are covered. Android itself can always stop an app or take a permission away, and Adret cannot prevent that.

## Answer Lens

An optional tool for self-study, off by default. Turn it on in **Settings > Connections > Answer Lens** and press **Ctrl+Alt+A**. It reads questions on your screen or on an Android phone and marks the answer beside them. Amber means unsure. Text is read and sums are worked out on this PC, and other questions go to your local model. Do not use it where outside help is not allowed.

A phone needs **USB debugging**, which Android keeps in its developer options. Connect the cable and allow this PC when the phone asks. It also works without the cable, on Android 11 and later:

- **Cable first**: with the phone still connected, press **Use without the cable** and allow it on the phone. Then unplug.
- **QR code**: press **Connect over Wi-Fi**. On the phone open **Developer options > Wireless debugging > Pair device with QR code** and scan the code. If that does not work, choose **Pair device with pairing code** there and type the address and six digits it shows.
- The phone and the PC must be on the same network. A PC that gets its internet from the phone's USB tethering is not on the phone's Wi-Fi, so connect it to that Wi-Fi first.
- A paired phone connects by itself the next time wireless debugging is on. Android turns it off when the phone leaves that Wi-Fi. With the cable in, Adret uses the cable, which is faster.
- **Turn off** ends the link. Leave wireless debugging off on networks you do not trust.

## Plugins

A plugin reads classes, day orders and assignments from your college's own site. **Settings > Connections > Plugins** lists them. Its menu adds one from a folder, after showing which sites it opens. You sign in on the college's own page: Adret keeps that session and neither Adret nor the plugin sees your password. A plugin has no access to your files or to anything else in Adret.

**SRM Academia** comes with Adret, for students of SRM Institute. Classes and day orders update twice a day. When a semester ends its classes stop showing, and the next ones load once Academia lists them.

For another college, see [Make a plugin](PLUGINS.md).

## Privacy

Everything is stored in `Documents\Adret\adret.sqlite`. If you used the app under its earlier name, version 1.43 renames the old folder and file the first time it starts. Nothing is copied or deleted.

- **That file is not encrypted.** Journal entries, voice notes, notes, tasks, app activity and screen recaps can be read by any program or person with access to your account on this PC. The journal passcode locks the page in Adret, not the file. Backups are plain copies too.
- Assistant chats, **About you** and your Gemini key are encrypted with your account on this PC.
- Fitness data stays in that file and on your phone. The key of a watch is encrypted with your account on this PC.
- App activity is kept until you clear it in Settings. It holds the app, the times and the window title, which can name the page or file you had open. Titles of private windows, mail, chats, banking and sign-in pages are left out from version 1.40 on. Rows from earlier versions may still have them.
- A recap keeps its text, the names and headings of the pages, and up to six pictures. **Show recaps on the phone**, on from the start, also keeps the text and four small pictures on your sync server if you use one.
- Your sync server receives data over HTTPS and stores it unencrypted. When the phone reaches the PC through it, those requests and answers are encrypted between the two. The server passes them on, cannot read them and does not store them. A phone that was linked through the server only, without a code from the PC, relies on the server being honest the first time.
- The nearby link is not encrypted, so use it on networks you trust. Journal pages you open on the phone are the exception: they are encrypted on the way, which stops someone listening but not someone who can change the traffic.

To protect the file if the PC is lost, turn on disk encryption: device encryption in Windows, FileVault on a Mac, LUKS on Linux.

Adret contacts these services, and only for the reason shown:

| Service | When | What is sent |
|---|---|---|
| LeetCode, Codeforces | Every few hours, for contest dates, and weekly for the problem list | Nothing about you |
| GitHub (zerotrac) | Weekly, for LeetCode problem ratings | Nothing about you |
| LeetCode | After you sign in | Your session with LeetCode |
| LeetCode, Codeforces, CodeChef | After you enter a username or add a person | That username |
| GitHub | When you look up people or repositories | Names, searches, and your token if you add one |
| Open-Meteo | After you turn on the weather, twice an hour | Your place rounded to about 10 km, or the city you typed |
| Spotify | After you connect it | Playback requests |
| Gemini | After you add a key and choose it | The question, screenshot or text you use it for |
| Your college's site, such as SRM Academia | After you turn on its plugin and sign in | Your session with that site |
| Your sync server | After you pair | Tasks, notes, alarms, today's and tomorrow's schedule, recaps, focus state, phone screen time, and encrypted requests between phone and PC |
| Ollama | On your PC | Models with `cloud` in their name send text to ollama.com |

The journal is not sent to any AI unless you allow it in **Settings > AI & privacy**. Entries you write on the phone pass through your sync server on their way to the PC.

The microphone is used only when you start it: for voice notes, for screen recaps with sound, and for the optional clip recorder. That recorder saves nearby speech as files on your PC, so tell people before you use it.

Make a copy in **Settings > Backups & about** before you move to another PC.

## macOS and Linux

Planner, tasks, focus timer, notes, journal, practice, Network, the local assistant, the phone link and fitness data from the phone are the same everywhere. These parts lean on the system:

| | Windows | macOS | Linux |
|---|---|---|---|
| App time, limits and protection | Yes | Yes. It asks once to read window titles, and without that it only knows the app | On X11, with `xprop` installed. On Wayland only apps that still use X11 are seen |
| Other apps that are visible but not in front | Yes | No | No |
| Reading a Xiaomi watch over Bluetooth | Yes | Through the phone | Through the phone |
| Answer Lens, scanned PDFs, folder lock | Yes | No | No |
| Getting Ollama from inside Adret | Yes | Download it yourself | Download it yourself |
| Weather | Your place or a city | A city | A city |
| Sound of the PC in a recap | Yes | No | No |

The versions for macOS and Linux are new. GitHub starts them after every change, but nobody uses them every day like the Windows one. [Tell us](https://github.com/JavaProgswing/adret/issues) what does not work.

## For developers

```
electron/main.cjs        windows, tray, IPC
electron/preload.cjs     the window.adret bridge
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

To draw a landscape of your own, read [SCENES.md](SCENES.md).

```powershell
npm install
npm run dev              # reload on change
npm test
npm run dist             # installer and portable build in release/
npm run desktop:install  # test, build and update an installed Adret, with a backup first
```

- If `better-sqlite3` fails to load, run `npm run rebuild`.
- Set `ADRET_DB_DIR` to an empty folder to try Adret without touching your own data.
- `npm run dist` builds for the system it runs on. A Mac can only be built for on a Mac. GitHub checks every push on Windows, macOS and Linux, and adds the macOS and Linux files when a release is published ([builds.yml](../.github/workflows/builds.yml)).
- `node tools/try-start.cjs <program>` starts a build with an empty folder and says whether its first page appears.

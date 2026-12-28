# Make a plugin for your college

A plugin reads your college's own site and gives Adret your classes, day orders and assignments. [`plugins/srm-academia`](../plugins/srm-academia/) is one, for SRM Institute. This page shows how to make one for yours.

You need some JavaScript and an account on the site. You do not need to build Adret.

## Start

1. Copy [`plugins/example`](../plugins/example/) to a new folder and rename it.
2. Open your timetable page in a browser, save it as HTML, and put it in the `pages` folder.
3. Change `plugin.json` and `plugin.js` until this prints your classes:

   ```powershell
   npm run plugin:check -- path\to\your-plugin
   ```

4. In Adret open **Settings > Connections > Plugins > Add from a folder**, then **Sign in**.

Adret copies `plugin.json` and `plugin.js`. After you change them, add the folder again.

**Saved pages hold your name, marks and more.** Replace them with made-up values before you share the folder.

## plugin.json

```json
{
  "api": 1,
  "id": "example-college",
  "name": "Example College",
  "institution": "Example College",
  "version": "1.0.0",
  "author": "Your name",
  "about": "Classes and assignments from the student portal",
  "gives": ["classes", "tasks"],
  "hosts": ["portal.example.edu"],
  "signIn": { "url": "https://portal.example.edu/login", "home": "portal.example.edu", "pages": ["/login"] },
  "options": [
    { "key": "group", "label": "Lab group", "choices": [["", "Not set"], ["a", "Group A"], ["b", "Group B"]] }
  ]
}
```

| Field | Meaning |
|---|---|
| `api` | Always `1` |
| `id` | 3 to 40 small letters, digits or dashes. Keep it the same between versions |
| `gives` | Any of `classes`, `days`, `tasks`. Anything else you return is ignored |
| `hosts` | Up to 12 sites it may open, https only. `*.example.edu` covers every site below `example.edu` |
| `signIn.url` | The page the sign-in window opens. Leave `signIn` out for a public page |
| `signIn.home` | The site a person lands on after signing in |
| `signIn.pages` | Paths on that site that still belong to signing in |
| `options` | Up to 8 choices shown in the plugin's menu |

## plugin.js

Export one function, `read`. Adret runs it after sign-in and then about twice a day.

```js
module.exports = {
  async read(adret) {
    const res = await adret.get('https://portal.example.edu/home');
    if (res.url.includes('/login')) adret.signedOut();
    const page = adret.page(res.text);
    return {
      classes: page.all('#timetable tr').map((row) => {
        const [day, start, end, name, room] = row.all('td').map((cell) => cell.text);
        return { weekday: Number(day), start, end, name, room };
      }),
    };
  },
};
```

| You get | What it does |
|---|---|
| `adret.get(url, options)` | Opens a page with the person's session. Returns `{ status, url, text }`. `options` can hold `method: 'POST'`, `headers` and `body` |
| `adret.page(html)` | Reads HTML. A part has `text`, `attr(name)`, `all(selector)` and `first(selector)` |
| `adret.signedOut()` | Stops and shows **Sign in**. Call it when the site sends you to its login page |
| `adret.options` | What the person chose, by `key` |
| `adret.today` | Today, like `2027-01-31` |

To report a problem, throw an error with a sentence a student understands. It is shown on the plugin's row.

## What to return

```js
{
  label: 'Semester 6',   // optional
  until: '2027-05-14',   // optional: the last day of these classes
  classes: [{ weekday: 1, start: '09:00', end: '09:50', name: 'Calculus', code: 'MA101', room: 'B12', teacher: 'A. Rao', kind: 'lecture' }],
  days: [{ date: '2027-01-31', dayOrder: 3 }],
  tasks: [{ key: 'a42', title: 'Problem set 3', due: '2027-02-01', course: 'MA101', link: 'https://portal.example.edu/a/42' }],
}
```

- **classes**: `weekday` from 1 (Monday) to 7, or `dayOrder` from 1 to 5 if your college rotates days. Times are 24 hour. `kind` is `lecture`, `lab` or `tutorial`. `subject` is a short name for small spaces. Up to 200.
- **days**: which day order a date has. A date without one is a holiday. Up to 800.
- **tasks**: `key` must stay the same for the same assignment, so it is added once. If `due` moves, the task moves, unless the person set another date. Up to 300.

A row that makes no sense stops the update and is named in the message. Nothing is guessed and nothing is half saved. Classes are written only when your college's data changed, so edits made in Adret stay until then.

## What a plugin can not do

It runs in a hidden page of its own. It has no files, no Node, no network besides `adret.get`, and no way to read tasks, notes, the journal or other plugins. `adret.get` opens only the sites in `hosts`. A run ends after 90 seconds.

It never sees the password: people sign in on the college's own page. It does use the session that follows, so it can open anything that account can open on those sites. **Read `plugin.js` before you add someone else's plugin.** That is also why Adret shows the list of sites first.

## Before you share it

- Read only what you return. Do not change anything on the site.
- Keep requests few. One or two pages are enough for most timetables.
- Check that your college allows this.
- Do not work around a captcha or a bot check. If the site asks for one, let the person answer it in the sign-in window.
- Keep `pages` with made-up data, so others can run the check.

Share it as a folder or a repository. To have it come with Adret, open a pull request that adds it to `plugins/`.

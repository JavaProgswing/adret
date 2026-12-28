// A starting point for your own college. Copy this folder, change plugin.json,
// and rewrite the two readers below for your portal's pages. See docs/PLUGINS.md.

const HOME = 'https://portal.example.edu';
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

// <table id="timetable"><tr><td>Monday</td><td>09:00</td><td>10:00</td><td>MA101</td><td>Calculus</td><td>B12</td><td>Group A</td></tr>…
function readClasses(page, group) {
  return page.all('#timetable tr').map((row) => row.all('td').map((cell) => cell.text))
    .filter((cells) => cells.length >= 6)
    .filter((cells) => !group || !cells[6] || cells[6].toLowerCase().endsWith(group))
    .map(([day, start, end, code, name, room]) => ({ weekday: WEEKDAYS.indexOf(day.toLowerCase()) + 1, start, end, code, name, room }));
}

// <ul id="assignments"><li data-id="42" data-due="2027-02-01"><a href="/a/42">Problem set 3</a></li>…
function readTasks(page) {
  return page.all('#assignments li').map((item) => ({
    key: item.attr('data-id'), title: item.text, due: item.attr('data-due'), link: HOME + item.first('a').attr('href'),
  }));
}

module.exports = {
  async read(adret) {
    const res = await adret.get(`${HOME}/home`);
    if (res.url.includes('/login')) adret.signedOut();
    if (res.status !== 200) throw new Error('The portal did not answer. Try again later.');
    const page = adret.page(res.text);
    return { classes: readClasses(page, adret.options.group), tasks: readTasks(page) };
  },
};

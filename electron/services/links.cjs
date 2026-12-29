// Which links may leave the app, and a window that stays on its own page. Text in notes, chats and
// other people's repositories can hold any link, and Windows starts programs from some of them.
const OUT = /^(https?:\/\/|mailto:|ms-settings:[a-z-]+$)/i;

const safe = (url) => (typeof url === "string" && OUT.test(url.trim()) ? url.trim() : "");

function open(url, shell = require("electron").shell) {
  const to = safe(url);
  if (!to) return Promise.reject(new Error("That link can't be opened."));
  return shell.openExternal(to);
}

/** The page can call into the app, so nothing else may ever be shown in its window. */
function keepHome(contents, go = open) {
  const out = (url) => { if (safe(url)) Promise.resolve(go(url)).catch(() => {}); };
  contents.setWindowOpenHandler(({ url }) => { out(url); return { action: "deny" }; });
  contents.on("will-navigate", (event, to) => {
    const url = to || event.url, bare = (u) => String(u).split("#")[0];
    if (bare(url) === bare(contents.getURL())) return;
    event.preventDefault();
    out(url);
  });
}

module.exports = { safe, open, keepHome };

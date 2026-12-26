// The Academia sign-in window. The user types their password on Academia's own
// page; Apex keeps only the session that page sets, apart from everything else.
const { BrowserWindow, session, shell } = require('electron');
const srm = require('./srm.cjs');

const SIGN_IN = `${srm.BASE_URL}/accounts/p/10002227248/signin?hide_fp=true&servicename=ZohoCreator&service_language=en`
  + `&serviceurl=${encodeURIComponent(`${srm.BASE_URL}/portal/academia-academic-services/redirectFromLogin`)}`;
const HOSTS = /(^|\.)(srmist\.edu\.in|zoho\.(com|in)|zohocdn\.com|zohostatic\.(com|in))$/;

let part = null;
function own() {
  if (part) return part;
  part = session.fromPartition('persist:srm');
  part.setUserAgent(part.getUserAgent().replace(/\s(Electron|Apex|apex)\/\S+/g, ''));
  part.setPermissionRequestHandler((_w, _p, done) => done(false));
  return part;
}

async function get(address) {
  const res = await own().fetch(address, {
    headers: { Accept: '*/*', 'Accept-Language': 'en-US,en;q=0.9', Referer: `${srm.BASE_URL}/`, 'X-Requested-With': 'XMLHttpRequest' },
    signal: AbortSignal.timeout(30_000),
  });
  return { status: res.status, url: res.url, text: await res.text() };
}

const sync = () => srm.sync(get);

let open = null;
// Resolves once the timetable was read, or the user closed the window.
function signIn(parent) {
  if (open) { open.window.focus(); return open.done; }
  const window = new BrowserWindow({
    width: 980, height: 760, title: 'Sign in to Academia', autoHideMenuBar: true, parent: parent || undefined,
    webPreferences: { session: own(), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const allowed = (url) => { try { const u = new URL(url); return u.protocol === 'https:' && HOSTS.test(u.hostname); } catch { return false; } };
  window.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  window.webContents.on('will-navigate', (e, url) => { if (!allowed(url)) e.preventDefault(); });

  const done = new Promise((resolve) => {
    let result = { ok: false, closed: true };
    let checking = false;
    const check = async () => {
      if (checking || window.isDestroyed()) return;
      checking = true;
      const r = await sync();
      checking = false;
      // Still on the way in: leave the window to the user.
      if (r.needsLogin || (!r.ok && !r.signedIn)) return;
      result = r;
      if (!window.isDestroyed()) window.close();
    };
    // Past the sign-in pages means Academia let the user in.
    window.webContents.on('did-navigate', (_e, url) => {
      if (url.startsWith(srm.BASE_URL) && !new URL(url).pathname.startsWith('/accounts/')) setTimeout(check, 1200);
    });
    window.on('closed', async () => {
      open = null;
      // Closed by hand after signing in still counts.
      if (!result.ok && !result.signedIn) { const r = await sync(); if (r.ok || r.signedIn) result = r; }
      resolve(result);
    });
  });
  open = { window, done };
  window.loadURL(SIGN_IN).catch(() => {});
  return done;
}

async function signOut() {
  await own().clearStorageData();
  return srm.forget();
}

module.exports = { signIn, signOut, sync };

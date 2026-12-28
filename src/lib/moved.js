// Settings kept in this window under the app's first name move to the new one, once.
const OLD = "apex.", NEW = "adret.";
try {
  for (const key of Object.keys(localStorage).filter((k) => k.startsWith(OLD))) {
    const now = NEW + key.slice(OLD.length);
    if (localStorage.getItem(now) === null) localStorage.setItem(now, localStorage.getItem(key));
    localStorage.removeItem(key);
  }
} catch { /* storage is off */ }

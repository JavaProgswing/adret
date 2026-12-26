// Drafts arrive before the autosave delay. Flush them before revoking access
// on app switch, so the final keystrokes survive a lock.
const { mergeAppended } = require('./journal-stamps.cjs');
function createJournalDrafts(db) {
  const drafts = new Map();
  return {
    stage(sender, draft) {
      if (!draft || !/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || typeof draft.body !== 'string') return;
      drafts.set(sender, { ...draft });
    },
    saved(sender, draft) {
      const staged = drafts.get(sender);
      if (staged?.date === draft.date && staged.body === draft.body) drafts.delete(sender);
    },
    flush() {
      const errors = [];
      for (const [sender, draft] of drafts) {
        try {
          const current = db.getDayNote(draft.date)?.body || '';
          const merged = mergeAppended(current, draft.base, draft.body);
          db.upsertDayNote({ ...draft, body: merged ?? draft.body });
          drafts.delete(sender);
        } catch (error) { errors.push(error); }
      }
      return errors;
    },
  };
}
module.exports = { createJournalDrafts };

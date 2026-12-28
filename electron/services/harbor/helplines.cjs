// Who to call, by the country this PC is set to. Somewhere unknown gets a directory that covers most countries.
const LINES = {
  IN: [{ name: "Tele-MANAS", number: "14416", note: "Free, any hour" }, { name: "KIRAN", number: "18005990019", display: "1800-599-0019", note: "Free, any hour" }],
  US: [{ name: "988 Lifeline", number: "988", note: "Call or text, any hour" }],
  CA: [{ name: "988 Helpline", number: "988", note: "Call or text, any hour" }],
  GB: [{ name: "Samaritans", number: "116123", display: "116 123", note: "Free, any hour" }],
  IE: [{ name: "Samaritans", number: "116123", display: "116 123", note: "Free, any hour" }],
  AU: [{ name: "Lifeline", number: "131114", display: "13 11 14", note: "Any hour" }],
};
const EMERGENCY = { US: "911", CA: "911", GB: "999", AU: "000" };
const country = () => { try { return String(require("electron").app.getLocaleCountryCode() || "").toUpperCase(); } catch { return ""; } };
function helplines(place = country()) {
  return [...(LINES[place] || [{ name: "findahelpline.com", note: "Free lines in your country" }]),
    { name: "Emergency", number: EMERGENCY[place] || "112", note: "If you might act on these thoughts" }];
}
const shown = (l) => l.display || l.number || "";
/** "Tele-MANAS 14416, KIRAN 1800-599-0019 or 112" */
const inWords = (list = helplines()) => list.map((l) => (l.name === "Emergency" ? shown(l) : `${l.name} ${shown(l)}`.trim())).join(", ").replace(/, ([^,]*)$/, " or $1");
module.exports = { helplines, inWords };

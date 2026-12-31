// Every setting worth finding, so search can jump straight to it. `find` is the
// on-screen heading text the search scrolls to after switching tab.
export const SETTINGS_INDEX = [
  {tab:'accountability',label:'Activity reminders & evening recap',find:'From your activity',section:'timing',keys:'recap ai return idle away leisure break overrun browsing reminder automatic night'},
  {tab:'tracking',label:'Automatic reviews',find:'Automatic reviews',keys:'screen vision detection focus task goals auto complete AI Brave alerts breaks idle'},
  {tab:"focus",label:"Weekly goals",find:"Weekly goals",keys:"targets progress weekly"},
  {tab:'general',label:'Sidebar',find:'Show Network',keys:'navigation network sidebar hide'},
  {tab:'accountability',label:'Reminders & focus checks',find:'Reminders',keys:'remind popup nudge work focus snooze accountability'},
  {tab:'accountability',label:'Pause reminders',find:'Pause reminders',keys:'exam break project leisure recovery snooze quiet later'},
  {tab:'assistant',label:'AI models and storage',find:'Models',keys:'ollama models storage folder move delete disk space download gb'},
  {tab:'assistant',label:'Local AI model',find:'Local AI',keys:'ollama model assistant local qwen ai chat speed'},
  {tab:'assistant',label:'Assistant permissions',find:'What the assistant can use',keys:'privacy ai assistant diary journal local cloud notes fitness health context recap overview'},
  {tab:'assistant',label:'Journal lock & recovery',find:'Journal lock',keys:'passcode password lock recovery private reset journal'},
  {tab:'assistant',label:'Conversation privacy',find:'Chats',keys:'delete save chats history privacy'},
  {tab:'integrations',label:'Plugins',find:'Plugins',keys:'college classes sync sign in batch day order srm academia add on extension portal assignments'},
  {tab:'schedule',label:'Import timetable from image',find:'Class schedule',keys:'college classes photo screenshot OCR timetable'},
  { tab: "general", label: "Theme presets", find: "Theme", keys: "appearance mode colour color dark light nord mocha midnight forest rose oled latte sand sky system windows" },
  { tab: "general", label: "High contrast", find: "High contrast", keys: "contrast readability oled" },
  { tab: "general", label: "Start when I sign in, tray", find: "Keep running", keys: "windows startup autostart tray minimize close window" },
  { tab: "accountability",section:"alerts", label: "Notifications", find: "Desktop notifications", keys: "notify reminders morning evening digest class deadline project practice alerts" },
  { tab: "focus", label: "Folder lock", find: "Folder lock", keys: "lock games folders unlock roadmap hold" },
  { tab: "focus", label: "Focus overlay", find: "Focus overlay", keys: "overlay hud pill always on top position fullscreen games video hide" },
  { tab: "focus", label: "Planning reminders", find: "Planning reminders", keys: "planner drift nudge auto arm llm" },
  { tab: "focus", label: "Screen recaps", find: "Screen recaps", keys: "recall screen capture check-in recap ai gemini" },
  { tab: "tracking", label: "Activity tracking", find: "Track app use", keys: "tracker foreground apps idle nudge break work target" },
  { tab: "tracking", label: "App categories (productive / distraction)", find: "App categories", keys: "category reclassify productive distraction app rules" },
  { tab: "mobile", label: "Phone pairing & sync", find: "Sync phone screen time", keys: "phone android pair sync cloud qr" },
  { tab: "integrations", label: "Obsidian daily notes & reviews", find: "Obsidian", keys: "obsidian vault daily notes weekly review markdown" },
  { tab: "integrations", label: "Answer Lens", find: "Answer Lens", keys: "overlay mcq questions answers screen phone adb wireless debugging wifi pair cable solve tick" },
  { tab: "assistant", label: "Power saver", find: "Power saver", keys: "battery performance game slow heat memory low power" },
  { tab: "assistant", label: "Ollama", find: "Local AI", keys: "ai llm model ollama host local auto-start" },
  { tab: "integrations", label: "Your name", find: "Your name", keys: "profile display name greeting personalize today" },
  { tab: "general", label: "Scenery", find: "Scenery", keys: "landscape picture banner mountain sea city balloon train personalize today holiday occasion birthday weekday weather snow rain festival diwali christmas" },
  { tab: "general", label: "Weather", find: "Weather", keys: "forecast temperature location city rain sunrise air quality outside" },
  { tab: "focus", label: "Daily focus goal", find: "Daily focus goal", keys: "hours minutes target personalize today" },
  { tab: "assistant", label: "Clean up voice notes", find: "Clean up voice notes", keys: "journal audio noise recording" },
  { tab: "schedule", label: "Day order", find: "Day order", keys: "rotation timetable anchor" },
  { tab: "assistant", label: "About you", find: "About you", keys: "profile college major interests goals tone" },
  { tab: "integrations", label: "Spotify focus music", find: "Spotify", keys: "music playlist spotify" },
  { tab: "integrations", label: "LeetCode and Codeforces names", find: "Competitive programming", keys: "leetcode codeforces codechef handle username cp stats" },
  { tab: "schedule", label: "Courses and syllabus", find: "Courses", keys: "course materials syllabus notes unit plan pdf quiz test dates" },
  { tab: "integrations", label: "GitHub", find: "GitHub", keys: "github token username repos" },
  { tab: "data", label: "Backup & restore", find: "Back up", keys: "backup restore export import database" },
  { tab: "data", label: "Clear data", find: "Delete data", keys: "delete clear reset wipe activity schedule" },
];

export function searchSettings(q, limit = 8) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return SETTINGS_INDEX
    .map((e) => {
      const hay = `${e.label} ${e.keys} ${e.tab}`.toLowerCase();
      const score = words.reduce((n, w) => n + (e.label.toLowerCase().includes(w) ? 3 : hay.includes(w) ? 1 : -100), 0);
      return { e, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.e);
}

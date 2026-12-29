import "./lib/moved.js";
import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import Overlay from "./components/Overlay.jsx";
import CapturePopup from "./components/CapturePopup.jsx";
import { applyTheme, followThemeChanges } from "./lib/theme.js";
import { installSelectMenu } from "./lib/select-menu.js";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "./styles/workspace.css";
import "./styles/index.css";
import "./styles/system.css";
import "./styles/refresh.css";
import "./styles/polish.css";
import "./styles/studios.css";
import "./styles/refinement.css";
import "./styles/time.css";
import "./styles/workflow.css";
import "./styles/desktop.css";
import "./styles/updates.css";
import "./styles/surfaces.css";
import "./styles/theme.css";
import "./styles/lively.css";
import "./styles/overlay.css";
import "./styles/quick.css";
import "./styles/tasks.css";
import "./styles/shield.css";
import "./styles/cards.css";
import "./styles/hello.css";
import "./styles/stack.css";
import "./styles/controls.css";
import "./styles/pages.css";
import "./styles/motion.css";
import "./styles/fitness.css";

// The focus HUD runs in its own transparent BrowserWindow loaded at
// index.html#overlay. Render the tiny <Overlay> there instead of the full app,
// and make the page background transparent so only the HUD pill paints.
const isOverlay = window.location.hash === "#overlay";
const isCapture = window.location.hash === "#capture";
if (isCapture) {
  document.documentElement.classList.add("capture-mode");
  document.body.classList.add("capture-mode");
}
if (isOverlay) {
  document.documentElement.classList.add("overlay-mode");
  document.body.classList.add("overlay-mode");
}

// The extra windows don't run <App>, so they apply (and follow) the appearance settings themselves.
if (isCapture || isOverlay) {
  applyTheme();
  followThemeChanges();
}

// Moving pictures stand still while Adret saves power.
const showSaver = (power) => document.documentElement.toggleAttribute("data-saver", !!power?.why);
window.adret?.power?.state().then(showSaver).catch(() => {});
window.adret?.power?.onChanged(showSaver);

if (!isOverlay) installSelectMenu();

createRoot(document.getElementById("root")).render(isOverlay ? <Overlay /> : isCapture ? <CapturePopup /> : <App />);

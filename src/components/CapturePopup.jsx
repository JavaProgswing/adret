import React from "react";
import api from "../lib/api.js";
import QuickBar from "./QuickBar.jsx";

// Root of the quick bar window (index.html#capture, main.cjs showCaptureWindow).
// The window stays loaded and hidden between uses, so the shortcut opens it at once.
export default function CapturePopup() {
  return (
    <div className="app capture-app">
      <QuickBar open popup onClose={() => api.capture.hide()} onOpen={(target) => api.quick.open(target)} />
    </div>
  );
}

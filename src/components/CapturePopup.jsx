import React, { useEffect, useState } from "react";
import api from "../lib/api.js";
import QuickCaptureModal from "./QuickCaptureModal.jsx";

// Root of the quick-capture popup window (index.html#capture, main.cjs
// showCaptureWindow). The window is kept hidden between uses; every
// "capture:open" remounts the palette so it starts empty and focused.
export default function CapturePopup() {
  const [session, setSession] = useState(0);

  useEffect(() => {
    const off = api?.capture?.onOpen?.(() => setSession((n) => n + 1));
    return () => off?.();
  }, []);

  const hide = () => api?.capture?.hide?.();

  return (
    <QuickCaptureModal
      key={session}
      open
      popup
      onClose={hide}
      onCreated={hide}
    />
  );
}

// The calls to the main process (window.adret, from the preload script), counted so that
// lib/swap.js knows when a new view has everything it asked for.
import {counted} from './swap.js';
export const api = typeof window !== "undefined" ? counted(window.adret) : null;
/** Answer Lens, folder lock and app blocking need Windows. */
export const onWindows = !api?.system || api.system === "win32";
export default api;

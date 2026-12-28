// The calls to the main process (window.adret, from the preload script), counted so that
// lib/swap.js knows when a new view has everything it asked for.
import {counted} from './swap.js';
export const api = typeof window !== "undefined" ? counted(window.adret) : null;
export default api;

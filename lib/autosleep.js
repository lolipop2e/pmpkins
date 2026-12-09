// When to close the launcher window by itself while a game runs. Closing the window frees the whole renderer process
// (the page, its JavaScript heap and its layout memory); Live Boost, overlays and the tray icon keep running without it.
// The window stays open while you are using it: only a window that is minimized, hidden or not focused, and untouched
// for IDLE_MS, is closed. Pure function so it can be tested without Electron.
const IDLE_MS = 20000;

function shouldClose({ enabled, boosting, hasWindow, focused, visible, minimized, lastTouch, now }) {
  if (!enabled || !boosting || !hasWindow) return false;
  if (focused && visible && !minimized) return false;       // you are looking at it
  return now - lastTouch >= IDLE_MS;
}

module.exports = { shouldClose, IDLE_MS };

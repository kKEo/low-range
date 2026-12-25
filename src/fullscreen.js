// Full screen: the whole page without the browser round it, held sideways where the phone can be told to.
// An iPhone has no full screen for a page. There the game is put on the home screen and opens without the browser
// (see manifest.webmanifest).

const root = document.documentElement;
const ask = root.requestFullscreen || root.webkitRequestFullscreen, leave = document.exitFullscreen || document.webkitExitFullscreen;

export const canFill = !!ask;
export const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
/** Opened from the home screen, so without the browser already? */
export const installed = () => navigator.standalone === true || ['fullscreen', 'standalone'].some((m) => window.matchMedia(`(display-mode: ${m})`).matches);

/** Fill the screen or go back. Only works from a press of a key or a button; returns false when the browser would not. */
export async function setFull(on) {
  if (!canFill || on === isFull()) return on === isFull();
  try {
    await (on ? ask.call(root, { navigationUI: 'hide' }) : leave.call(document));
    if (on) await screen.orientation?.lock?.('landscape').catch(() => {});   // desktops and iPads refuse, which is fine
    return true;
  } catch (e) { console.warn('Full screen:', e); return false; }
}

/** Call fn(full) when it changes, however it came about. */
export function onFull(fn) { for (const t of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(t, () => fn(isFull())); }

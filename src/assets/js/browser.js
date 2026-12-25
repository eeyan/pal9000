// What kind of browser this is, where it matters for keeping a student's work.

// Opened from the home screen, as an app of its own.
export function installed() {
  return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
}

export function isIos(ua = navigator.userAgent) {
  return /\b(iPhone|iPad|iPod)\b/.test(ua) || (/\bMacintosh\b/.test(ua) && navigator.maxTouchPoints > 1); // an iPad says it's a Mac
}

// A page opened inside another app (from a mail, chat or course app) has storage
// of its own, which the student won't find again from Safari or Chrome. It can
// only be guessed from the browser's name. A miss shows no notice; a false alarm
// shows one that wasn't needed.
export function embedded(ua) {
  // Apps that name themselves.
  if (/\b(FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Line\/|MicroMessenger|Snapchat|GSA\/)/.test(ua)) return true;
  // Android's embedded browser marks itself.
  if (/Android/.test(ua) && /;\s*wv\)/.test(ua)) return true;
  // On iOS every real browser says "Safari/"; one inside another app doesn't.
  return /\b(iPhone|iPad|iPod)\b/.test(ua) && /AppleWebKit/.test(ua) && !/Safari\//.test(ua);
}

export const embeddedHere = () => !installed() && embedded(navigator.userAgent);

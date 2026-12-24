/** Short vibrations on phones. Works in Android browsers and in the Android app (VIBRATE permission); iPhones ignore it. */
let enabled = true;
export const setHaptics = (on: boolean) => { enabled = on; };
export function buzz(pattern: number | number[]) {
  if (!enabled) return;
  try { navigator.vibrate?.(pattern); } catch { /* not supported */ }
}

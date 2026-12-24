/**
 * Even frame pacing. We may only draw on a screen refresh, so a cap must be "every n-th refresh":
 * skipping refreshes unevenly (e.g. 60 fps on a 90 Hz phone) looks like stutter even when the FPS number is fine.
 */
export function vsyncStep(refreshHz: number, capFps: number) {
  if (capFps <= 0 || refreshHz <= 0) return 1;
  return Math.max(1, Math.floor(refreshHz / capFps + 0.25));
}

/** Median refresh rate from requestAnimationFrame timestamps, re-measured all the time (phones switch between 60/90/120 Hz). */
export class RefreshMeter {
  hz = 60;
  private d: number[] = [];
  private last = 0;
  push(t: number) {
    const dt = t - this.last;
    this.last = t;
    if (dt <= 2 || dt > 100) return;
    this.d.push(dt);
    if (this.d.length >= 45) {
      this.d.sort((a, b) => a - b);
      this.hz = 1000 / this.d[Math.floor(this.d.length * 0.3)]; // slow frames of our own must not count
      this.d.length = 0;
    }
  }
}

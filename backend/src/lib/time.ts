export const HOUR_MS = 60 * 60 * 1000;

/** Start (epoch ms) of the UTC hour containing `now`. */
export function currentHourWindow(now: number = Date.now()): number {
  return Math.floor(now / HOUR_MS) * HOUR_MS;
}

export function nextHourWindow(now: number = Date.now()): number {
  return currentHourWindow(now) + HOUR_MS;
}

export function windowLabel(windowStart: number): string {
  const start = new Date(windowStart);
  const end = new Date(windowStart + HOUR_MS);
  const fmt = (d: Date) => `${String(d.getUTCHours()).padStart(2, "0")}:00`;
  return `${fmt(start)}–${fmt(end)} UTC`;
}

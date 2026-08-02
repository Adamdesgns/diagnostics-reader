// Input caps + a simple per-user rate limiter.
// Caps bound the Claude bill per request; the limiter bounds it per minute.
//
// NOTE: this limiter is in-memory — fine for one server / local dev, resets on
// redeploy and is per-instance if you scale out. Swap for Upstash/Redis before
// real multi-instance production traffic.

export const CAPS = {
  vehicle: 120,      // "VIN, or Year Make Model"
  mileage: 20,
  complaint: 2000,
  message: 2000,     // one test-result entry
  maxTurns: 60,      // messages per diagnosis (30 user turns) — bounds tokens
};

export function clip(value, max) {
  return String(value ?? "").slice(0, max);
}

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20; // diagnose calls per user per minute
const buckets = new Map();

export function rateLimitOk(userId) {
  const now = Date.now();
  const b = buckets.get(userId);
  if (!b || now - b.start > WINDOW_MS) {
    buckets.set(userId, { start: now, count: 1 });
    return true;
  }
  b.count += 1;
  if (buckets.size > 10_000) buckets.clear(); // crude memory guard
  return b.count <= MAX_PER_WINDOW;
}

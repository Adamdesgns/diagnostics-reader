// Input caps + IP-keyed rate limiting + a global spend ceiling.
//
// WHY IP-KEYED, NOT PER-USER: a client can start unlimited fresh guest sessions,
// so a per-user limit alone is bypassable (drop the cookie -> new user -> new
// quota). We key the paid endpoint's limiter on the client IP and ALSO enforce
// a global ceiling on total paid calls per day, so neither a single abuser nor a
// distributed one can run the Claude bill unbounded. Every check runs BEFORE the
// paid call — and before we even create a user row — so nothing costly or
// storage-consuming happens until the request is under the limits.
//
// This is a backstop, NOT a budget. The real hard spend cap must be set in the
// Anthropic console (see README) — a runaway loop should hit that ceiling too.
//
// BACKEND: durable (Upstash Redis REST) when UPSTASH_REDIS_REST_URL and
// UPSTASH_REDIS_REST_TOKEN are set — survives redeploys and is shared across
// instances. Otherwise in-memory: fine for a single instance / local dev, but it
// resets on redeploy and is per-instance if you scale out. If the durable store
// errors mid-request we fall back to an in-memory global backstop (fail-closed
// on spend) rather than letting calls through unmetered.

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

// --- tunables (env overridable) --------------------------------------------
const int = (v, d) => (Number.isFinite(+v) && +v > 0 ? Math.floor(+v) : d);
const IP_PER_MIN = int(process.env.DIAGNOSE_IP_PER_MIN, 20);       // burst per IP
const IP_PER_DAY = int(process.env.DIAGNOSE_IP_PER_DAY, 200);      // daily per IP
const GLOBAL_PER_DAY = int(process.env.DIAGNOSE_GLOBAL_PER_DAY, 5000); // whole app

// --- backend selection ------------------------------------------------------
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const DURABLE = !!(REDIS_URL && REDIS_TOKEN);

if (!DURABLE && process.env.NODE_ENV === "production") {
  console.warn(
    "[limits] No UPSTASH_REDIS_REST_URL/TOKEN set — rate limits are in-memory " +
    "(reset on redeploy, per-instance). Set them for a durable, shared limiter."
  );
}

// --- in-memory fixed-window store -------------------------------------------
const mem = new Map(); // key -> { n, exp }

function memIncr(key, ttlSeconds) {
  const now = Date.now();
  const e = mem.get(key);
  if (!e || e.exp <= now) {
    mem.set(key, { n: 1, exp: now + ttlSeconds * 1000 });
    if (mem.size > 50_000) {
      for (const [k, v] of mem) if (v.exp <= now) mem.delete(k);
    }
    return 1;
  }
  e.n += 1;
  return e.n;
}

// --- durable (Upstash Redis REST) -------------------------------------------
// INCR the counter and (re)set its TTL in one pipelined round-trip.
async function redisIncr(key, ttlSeconds) {
  const res = await fetch(`${REDIS_URL}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${REDIS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify([
      ["INCR", key],
      ["EXPIRE", key, ttlSeconds],
    ]),
    // Don't let a slow store hang the request path.
    signal: AbortSignal.timeout(2000),
  });
  if (!res.ok) throw new Error(`upstash ${res.status}`);
  const data = await res.json();
  const n = data?.[0]?.result;
  if (typeof n !== "number") throw new Error("upstash: unexpected response");
  return n;
}

async function incr(key, ttlSeconds) {
  return DURABLE ? redisIncr(key, ttlSeconds) : memIncr(key, ttlSeconds);
}

// --- client IP --------------------------------------------------------------
// Trusts the platform-set forwarded header. On Vercel/hosted Next the leftmost
// x-forwarded-for entry is the real client and is set by the platform. Behind
// an UNTRUSTED proxy this header is spoofable — the global ceiling is the
// backstop for that case.
export function getClientIp(req) {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "unknown";
}

// --- limit checks -----------------------------------------------------------
function windows(now) {
  return { min: Math.floor(now / 60_000), day: Math.floor(now / 86_400_000) };
}

// Full check for the paid diagnose endpoint. Returns { ok, reason }.
export async function checkDiagnoseLimits(ip) {
  const now = Date.now();
  const { min, day } = windows(now);
  try {
    if ((await incr(`ipm:${ip}:${min}`, 60)) > IP_PER_MIN) return { ok: false, reason: "ip-burst" };
    if ((await incr(`ipd:${ip}:${day}`, 86_400)) > IP_PER_DAY) return { ok: false, reason: "ip-daily" };
    if ((await incr(`g:${day}`, 86_400)) > GLOBAL_PER_DAY) return { ok: false, reason: "global-daily" };
    return { ok: true };
  } catch (e) {
    // Durable store unreachable. Don't fail open on a PAID endpoint — fall back
    // to an in-memory global backstop so total spend is still bounded.
    console.error("[limits] store error, using in-memory global backstop:", e?.message);
    if (memIncr(`fb:g:${day}`, 86_400) > GLOBAL_PER_DAY) return { ok: false, reason: "global-degraded" };
    return { ok: true, degraded: true };
  }
}

// Light per-IP burst check for cheap endpoints (e.g. history) — bounds guest
// user-row creation without counting against the paid global ceiling.
export async function ipRateOk(ip) {
  const { min } = windows(Date.now());
  try {
    return (await incr(`hit:${ip}:${min}`, 60)) <= IP_PER_MIN;
  } catch {
    return memIncr(`fb:hit:${ip}:${min}`, 60) <= IP_PER_MIN;
  }
}

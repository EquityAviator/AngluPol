// ============================================================================
// In-memory sliding-window rate limiter (requirement 40)
// ----------------------------------------------------------------------------
// Single-node deployment (documented): local memory cache, no Redis. For a
// multi-node production deployment swap the Map for a shared store — the
// interface (`hit(key)`) stays identical.
// Buckets: per (route class, IP). Configurable limits per route class.
// ============================================================================

interface Bucket {
  hits: number[]; // timestamps (ms)
}

const buckets = new Map<string, Bucket>();
let lastSweep = Date.now();

function sweep(now: number) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [key, bucket] of buckets) {
    bucket.hits = bucket.hits.filter((t) => now - t < 600_000);
    if (bucket.hits.length === 0) buckets.delete(key);
  }
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export function hit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
): RateLimitResult {
  sweep(now);
  const bucket = buckets.get(key) ?? { hits: [] };
  bucket.hits = bucket.hits.filter((t) => now - t < windowMs);
  if (bucket.hits.length >= limit) {
    buckets.set(key, bucket);
    const oldest = bucket.hits[0];
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000)),
    };
  }
  bucket.hits.push(now);
  buckets.set(key, bucket);
  return { allowed: true, remaining: limit - bucket.hits.length, retryAfterSec: 0 };
}

export const RATE_LIMITS = {
  // (limit, windowMs)
  "auth:login": [10, 60_000] as const, // brute-force protection
  "student:token": [30, 60_000] as const, // private-URL brute force
  "student:api": [240, 60_000] as const,
  "teacher:api": [600, 60_000] as const,
  "export:api": [12, 60_000] as const,
  "import:api": [6, 60_000] as const,
  "public:stats": [30, 60_000] as const, // landing-page aggregate counts
} as const;

export type RateLimitClass = keyof typeof RATE_LIMITS;

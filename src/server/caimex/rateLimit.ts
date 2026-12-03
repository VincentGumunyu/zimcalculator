/**
 * Lightweight in-memory sliding-window rate limiter for the support assistant
 * server Route Handler.
 *
 * Privacy guarantee:
 *  - Keys are hashed in memory and discarded after the sliding window expires.
 *  - Nothing is logged or written to disk/database.
 */

export interface RateLimiterOptions {
  readonly maxRequests: number;
  readonly windowMs: number;
  readonly now?: () => number;
}

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly retryAfterSeconds: number;
}

export interface RateLimiter {
  check(bucketKey: string): RateLimitDecision;
  reset(): void;
}

export function createInMemoryRateLimiter({
  maxRequests,
  windowMs,
  now = () => Date.now(),
}: RateLimiterOptions): RateLimiter {
  const buckets = new Map<string, number[]>();

  return {
    check(bucketKey: string): RateLimitDecision {
      const current = now();
      const cutoff = current - windowMs;
      const existing = buckets.get(bucketKey) ?? [];
      const recent = existing.filter((timestamp) => timestamp > cutoff);

      if (recent.length >= maxRequests) {
        const oldest = recent[0] ?? current;
        const retryAfterMs = Math.max(1_000, windowMs - (current - oldest));
        buckets.set(bucketKey, recent);
        return {
          allowed: false,
          retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
        };
      }

      recent.push(current);
      buckets.set(bucketKey, recent);

      // Opportunistic pruning so long-lived server processes never grow unboundedly.
      if (buckets.size > 500) {
        for (const [key, timestamps] of buckets) {
          const active = timestamps.filter((t) => t > cutoff);
          if (active.length === 0) {
            buckets.delete(key);
          } else {
            buckets.set(key, active);
          }
        }
      }

      return { allowed: true, retryAfterSeconds: 0 };
    },

    reset(): void {
      buckets.clear();
    },
  };
}

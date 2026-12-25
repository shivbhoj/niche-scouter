/**
 * Fixed-window rate limiter.
 *
 * NOTE ON SCOPE: this is in-process memory. It correctly protects a
 * single server instance, which is what a small deployment runs. If you
 * scale to multiple instances or a serverless platform that spins up
 * many isolates, each one keeps its own counter and the effective limit
 * multiplies by the instance count — move the same interface to Redis
 * (or Upstash / Vercel KV) at that point. The call sites don't change.
 */

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  /** Seconds until the current window resets. */
  retryAfter: number;
}

interface Window {
  count: number;
  resetAt: number;
}

export const DEFAULT_MAX_ENTRIES = 10_000;

export class RateLimiter {
  private windows = new Map<string, Window>();
  private lastSweep = 0;
  private readonly maxEntries: number;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    maxEntries: number = DEFAULT_MAX_ENTRIES
  ) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  check(key: string, now: number = Date.now()): RateLimitResult {
    this.sweep(now);

    const existing = this.windows.get(key);
    if (!existing || now >= existing.resetAt) {
      if (existing) {
        this.windows.delete(key);
      }
      if (this.windows.size >= this.maxEntries) {
        this.sweepExpired(now);
        while (this.windows.size >= this.maxEntries) {
          const oldestKey = this.windows.keys().next().value;
          if (oldestKey === undefined) break;
          this.windows.delete(oldestKey);
        }
      }
      this.windows.set(key, { count: 1, resetAt: now + this.windowMs });
      return { ok: true, remaining: this.limit - 1, retryAfter: 0 };
    }

    existing.count += 1;
    const retryAfter = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    if (existing.count > this.limit) {
      return { ok: false, remaining: 0, retryAfter };
    }
    return { ok: true, remaining: this.limit - existing.count, retryAfter };
  }

  /** Drop expired windows periodically so the map can't grow without bound. */
  private sweep(now: number) {
    if (now - this.lastSweep < this.windowMs) return;
    this.sweepExpired(now);
  }

  /** Unconditionally drop all expired windows. */
  private sweepExpired(now: number) {
    this.lastSweep = now;
    for (const [key, win] of this.windows) {
      if (now >= win.resetAt) this.windows.delete(key);
    }
  }

  /** Testing helper. */
  reset() {
    this.windows.clear();
    this.lastSweep = 0;
  }
}

/**
 * Resolve the client IP only from an explicitly configured trusted proxy
 * source:
 *  1. `TRUSTED_PROXY_HEADER`: a single-value header set and overwritten by
 *     the edge proxy (e.g. `cf-connecting-ip` or `x-vercel-forwarded-for`).
 *  2. `TRUSTED_PROXY_HOPS`: positive integer count of trusted reverse proxies
 *     appending to `x-forwarded-for`; selects `hops[hops.length - trustedHops]`,
 *     ignoring any client-spoofed leftmost entries.
 *
 * Defaults to `TRUSTED_PROXY_HOPS=0` with no trusted header, in which case
 * forwarded headers (`x-forwarded-for`, `x-real-ip`) are ignored and requests
 * fall back to `"unknown"`.
 */
export function clientKey(req: Request): string {
  const trustedHeader = process.env.TRUSTED_PROXY_HEADER?.trim();
  if (trustedHeader) {
    const val = req.headers.get(trustedHeader)?.trim();
    if (val) return val;
  }

  const rawHops = process.env.TRUSTED_PROXY_HOPS?.trim() ?? "";
  const trustedHops = /^\d+$/.test(rawHops) ? Number(rawHops) : 0;
  if (trustedHops > 0) {
    const fwd = req.headers.get("x-forwarded-for");
    if (fwd) {
      const hops = fwd
        .split(",")
        .map((h) => h.trim())
        .filter(Boolean);
      const idx = hops.length - trustedHops;
      if (idx >= 0) return hops[idx];
    }
  }

  return "unknown";
}

// A scout is a billable AI call with live web search, so this is
// deliberately tight for anonymous callers.
export const searchLimiter = new RateLimiter(10, 60 * 60 * 1000);
export const authLimiter = new RateLimiter(10, 15 * 60 * 1000);
export const checkoutLimiter = new RateLimiter(20, 60 * 60 * 1000);

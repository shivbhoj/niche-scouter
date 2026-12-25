import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { RateLimiter, clientKey } from "@/lib/rate-limit";

describe("RateLimiter", () => {
  it("allows up to the limit then rejects", () => {
    const rl = new RateLimiter(3, 60_000);
    expect(rl.check("a").ok).toBe(true);
    expect(rl.check("a").ok).toBe(true);
    expect(rl.check("a").ok).toBe(true);
    expect(rl.check("a").ok).toBe(false);
  });

  it("counts each key independently", () => {
    const rl = new RateLimiter(1, 60_000);
    expect(rl.check("a").ok).toBe(true);
    expect(rl.check("a").ok).toBe(false);
    expect(rl.check("b").ok).toBe(true);
  });

  it("reports remaining budget", () => {
    const rl = new RateLimiter(3, 60_000);
    expect(rl.check("a").remaining).toBe(2);
    expect(rl.check("a").remaining).toBe(1);
    expect(rl.check("a").remaining).toBe(0);
  });

  it("resets after the window elapses", () => {
    const rl = new RateLimiter(2, 1_000);
    const t0 = 1_000_000;
    expect(rl.check("a", t0).ok).toBe(true);
    expect(rl.check("a", t0).ok).toBe(true);
    expect(rl.check("a", t0).ok).toBe(false);
    expect(rl.check("a", t0 + 1_001).ok).toBe(true);
  });

  it("surfaces a sane Retry-After", () => {
    const rl = new RateLimiter(1, 60_000);
    const t0 = 1_000_000;
    rl.check("a", t0);
    const denied = rl.check("a", t0 + 10_000);
    expect(denied.ok).toBe(false);
    expect(denied.retryAfter).toBeGreaterThan(0);
    expect(denied.retryAfter).toBeLessThanOrEqual(60);
  });

  it("stays bounded — expired windows are swept", () => {
    const rl = new RateLimiter(1, 1_000);
    let t = 1_000_000;
    for (let i = 0; i < 500; i++) {
      rl.check(`key-${i}`, t);
      t += 2_000;
    }
    // @ts-expect-error reaching into private state to assert no leak
    expect(rl.windows.size).toBeLessThan(50);
  });

  it("bounds windows.size to maxEntries within a single window", () => {
    const rl = new RateLimiter(2, 60_000, 5);
    const t0 = 1_000_000;
    for (let i = 0; i < 50; i++) {
      rl.check(`flood-${i}`, t0);
    }
    // @ts-expect-error reaching into private state to assert cap
    expect(rl.windows.size).toBe(5);
  });

  it("sweeps expired entries before evicting active entries at maxEntries", () => {
    const rl = new RateLimiter(1, 10_000, 2);
    const t0 = 1_000_000;
    rl.check("expired-key", t0);
    rl.check("active-key", t0 + 6_000);
    // At t0 + 11_000, "expired-key" is expired while "active-key" is still active.
    rl.check("new-key", t0 + 11_000);
    // @ts-expect-error reaching into private state to assert active key survived
    expect(rl.windows.size).toBe(2);
    // "active-key" should still be rate-limited because it was not evicted
    expect(rl.check("active-key", t0 + 11_000).ok).toBe(false);
  });
});

describe("clientKey", () => {
  const originalHeader = process.env.TRUSTED_PROXY_HEADER;
  const originalHops = process.env.TRUSTED_PROXY_HOPS;

  beforeEach(() => {
    delete process.env.TRUSTED_PROXY_HEADER;
    delete process.env.TRUSTED_PROXY_HOPS;
  });

  afterEach(() => {
    if (originalHeader === undefined) {
      delete process.env.TRUSTED_PROXY_HEADER;
    } else {
      process.env.TRUSTED_PROXY_HEADER = originalHeader;
    }
    if (originalHops === undefined) {
      delete process.env.TRUSTED_PROXY_HOPS;
    } else {
      process.env.TRUSTED_PROXY_HOPS = originalHops;
    }
  });

  it("ignores forwarded headers by default (TRUSTED_PROXY_HOPS=0)", () => {
    const req = new Request("http://x/", {
      headers: {
        "x-forwarded-for": "203.0.113.7, 198.51.100.10",
        "x-real-ip": "203.0.113.9",
      },
    });
    expect(clientKey(req)).toBe("unknown");

    process.env.TRUSTED_PROXY_HOPS = "0";
    expect(clientKey(req)).toBe("unknown");
  });

  it("ignores spoofed leftmost x-forwarded-for entries when TRUSTED_PROXY_HOPS=1", () => {
    process.env.TRUSTED_PROXY_HOPS = "1";
    const req = new Request("http://x/", {
      headers: { "x-forwarded-for": "203.0.113.1, 198.51.100.10" },
    });
    expect(clientKey(req)).toBe("198.51.100.10");
  });

  it("selects the rightmost untrusted hop for multiple trusted proxies", () => {
    process.env.TRUSTED_PROXY_HOPS = "2";
    const req = new Request("http://x/", {
      headers: { "x-forwarded-for": "203.0.113.1, 198.51.100.10, 10.0.0.1" },
    });
    expect(clientKey(req)).toBe("198.51.100.10");
  });

  it("falls back to unknown when fewer hops than TRUSTED_PROXY_HOPS are present", () => {
    process.env.TRUSTED_PROXY_HOPS = "2";
    const req = new Request("http://x/", {
      headers: { "x-forwarded-for": "198.51.100.10" },
    });
    expect(clientKey(req)).toBe("unknown");
  });

  it("uses TRUSTED_PROXY_HEADER when configured", () => {
    process.env.TRUSTED_PROXY_HEADER = "cf-connecting-ip";
    const req = new Request("http://x/", {
      headers: {
        "cf-connecting-ip": "198.51.100.42",
        "x-forwarded-for": "203.0.113.1, 198.51.100.10",
      },
    });
    expect(clientKey(req)).toBe("198.51.100.42");
  });

  it("degrades to a constant rather than throwing", () => {
    expect(clientKey(new Request("http://x/"))).toBe("unknown");
  });
});

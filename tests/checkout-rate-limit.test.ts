import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { checkoutLimiter } from "@/lib/rate-limit";

const mockGetCurrentUser = vi.fn();
const mockSessionCreate = vi.fn();

vi.mock("@/lib/current-user", () => ({
  getCurrentUser: () => mockGetCurrentUser(),
}));

vi.mock("@/lib/stripe", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/stripe")>();
  return {
    ...actual,
    getStripe: () => ({
      checkout: {
        sessions: {
          create: mockSessionCreate,
        },
      },
    }),
  };
});

import { POST } from "@/app/api/checkout/route";

function makeCheckoutRequest() {
  return new NextRequest("http://localhost/api/checkout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ plan: "pack5" }),
  });
}

describe("POST /api/checkout rate limiting", () => {
  beforeEach(() => {
    checkoutLimiter.reset();
    mockGetCurrentUser.mockReset();
    mockSessionCreate.mockReset();
    mockSessionCreate.mockResolvedValue({ url: "https://checkout.stripe.test/session" });
  });

  it("returns 429 with Retry-After on the 21st request for the same user", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-1", email: "user1@example.com" });

    for (let i = 0; i < 20; i++) {
      const res = await POST(makeCheckoutRequest());
      expect(res.status).toBe(200);
    }

    const throttled = await POST(makeCheckoutRequest());
    expect(throttled.status).toBe(429);
    const retryAfter = Number(throttled.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThan(0);
    expect(mockSessionCreate).toHaveBeenCalledTimes(20);
  });

  it("throttles users independently", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-a", email: "a@example.com" });
    for (let i = 0; i < 20; i++) {
      expect((await POST(makeCheckoutRequest())).status).toBe(200);
    }
    expect((await POST(makeCheckoutRequest())).status).toBe(429);

    mockGetCurrentUser.mockResolvedValue({ id: "user-b", email: "b@example.com" });
    expect((await POST(makeCheckoutRequest())).status).toBe(200);
  });
});

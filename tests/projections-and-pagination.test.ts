import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import { resetDb, makeUser } from "./helpers";
import { DASHBOARD_PAGE_SIZE, parsePageParam } from "@/lib/pagination";

const url =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://postgres:devpass@127.0.0.1:5432/nichescouter_test?schema=public";

const loggedQueries: string[] = [];
const loggingDb = new PrismaClient({
  datasources: { db: { url } },
  log: [{ emit: "event", level: "query" }],
});
loggingDb.$on("query", (e) => {
  loggedQueries.push(e.query);
});

let mockSessionUserId: string | null = null;
let mockStripeSession: {
  payment_status: string;
  metadata?: Record<string, string>;
} | null = null;

vi.mock("@/lib/db", () => ({ db: loggingDb }));
vi.mock("@/lib/auth", () => ({
  auth: async () => (mockSessionUserId ? { user: { id: mockSessionUserId } } : null),
}));
vi.mock("@/lib/current-user", () => ({
  getCurrentUser: async () =>
    mockSessionUserId ? { id: mockSessionUserId, email: "test@example.com", credits: 10 } : null,
}));
vi.mock("@/lib/stripe", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/stripe")>();
  return {
    ...actual,
    getStripe: () => ({
      checkout: {
        sessions: {
          retrieve: async () => mockStripeSession,
        },
      },
    }),
  };
});

const { GET: getSearchStatus } = await import("@/app/api/search/status/route");
const { GET: getCheckoutConfirm } = await import("@/app/api/checkout/confirm/route");

beforeEach(async () => {
  await resetDb();
  loggedQueries.length = 0;
  mockSessionUserId = null;
  mockStripeSession = null;
});

afterAll(async () => {
  await loggingDb.$disconnect();
});

describe("parsePageParam", () => {
  it("defaults missing, invalid, zero, negative, float, or overflow values to 1", () => {
    expect(parsePageParam(undefined)).toBe(1);
    expect(parsePageParam("")).toBe(1);
    expect(parsePageParam("0")).toBe(1);
    expect(parsePageParam("-1")).toBe(1);
    expect(parsePageParam("-99")).toBe(1);
    expect(parsePageParam("1.5")).toBe(1);
    expect(parsePageParam("abc")).toBe(1);
    expect(parsePageParam("1e3")).toBe(1);
    expect(parsePageParam("99999999999999")).toBe(1);
    expect(parsePageParam(["invalid", "2"])).toBe(1);
  });

  it("parses valid positive integer page numbers", () => {
    expect(parsePageParam("1")).toBe(1);
    expect(parsePageParam("2")).toBe(2);
    expect(parsePageParam("42")).toBe(42);
    expect(parsePageParam(["3", "4"])).toBe(3);
  });
});

describe("SQL select projections on API routes", () => {
  it("GET /api/search/status omits reportJson from SQL and preserves response shape", async () => {
    const user = await makeUser(2);
    const market = await loggingDb.market.create({
      data: { query: "eco pet toys", status: "ready" },
    });
    const niche1 = await loggingDb.niche.create({
      data: {
        marketId: market.id,
        rank: 1,
        name: "Hemp Tug Ropes",
        teaser: "Durable hemp ropes for large breeds",
        demand: 82,
        revenue: "$4k–$8k/mo",
        revenueNote: "estimated",
        reportJson: JSON.stringify({ payload: "x".repeat(8192) }),
      },
    });
    const niche2 = await loggingDb.niche.create({
      data: {
        marketId: market.id,
        rank: 2,
        name: "Biodegradable Cat Litter",
        teaser: "Low-dust walnut pellets",
        demand: 75,
        revenue: "$3k–$6k/mo",
        revenueNote: "estimated",
        reportJson: JSON.stringify({ payload: "y".repeat(8192) }),
      },
    });
    await loggingDb.unlock.create({ data: { userId: user.id, nicheId: niche1.id } });

    mockSessionUserId = user.id;
    loggedQueries.length = 0;

    const req = new NextRequest(`http://localhost/api/search/status?marketId=${market.id}`);
    const res = await getSearchStatus(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toEqual({
      status: "ready",
      query: "eco pet toys",
      errorMsg: null,
      niches: [
        {
          id: niche1.id,
          rank: 1,
          name: "Hemp Tug Ropes",
          teaser: "Durable hemp ropes for large breeds",
          demand: 82,
          revenue: "$4k–$8k/mo",
          revenueNote: "estimated",
          owned: true,
        },
        {
          id: niche2.id,
          rank: 2,
          name: "Biodegradable Cat Litter",
          teaser: "Low-dust walnut pellets",
          demand: 75,
          revenue: "$3k–$6k/mo",
          revenueNote: "estimated",
          owned: false,
        },
      ],
    });

    expect(loggedQueries.length).toBeGreaterThan(0);
    for (const sql of loggedQueries) {
      expect(sql).not.toContain("reportJson");
    }
  });

  it("GET /api/checkout/confirm omits reportJson from SQL and redirects to report", async () => {
    const user = await makeUser(0);
    const market = await loggingDb.market.create({
      data: { query: "standing desk mats", status: "ready" },
    });
    await loggingDb.niche.create({
      data: {
        marketId: market.id,
        rank: 3,
        name: "Cork Balance Boards",
        teaser: "Ergonomic desk balance board",
        demand: 79,
        revenue: "$5k/mo",
        revenueNote: "estimated",
        reportJson: JSON.stringify({ payload: "z".repeat(8192) }),
      },
    });

    mockSessionUserId = user.id;
    mockStripeSession = {
      payment_status: "paid",
      metadata: {
        userId: user.id,
        plan: "single",
        credits: "1",
        marketId: market.id,
        rank: "3",
      },
    };
    loggedQueries.length = 0;

    const req = new NextRequest("http://localhost/api/checkout/confirm?session_id=cs_proj_1");
    const res = await getCheckoutConfirm(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`http://localhost/report/${market.id}/3`);

    expect(loggedQueries.length).toBeGreaterThan(0);
    for (const sql of loggedQueries) {
      expect(sql).not.toContain("reportJson");
    }
  });
});

describe("Dashboard unlock pagination and Unlock(userId, createdAt) index", () => {
  it("omits reportJson, bounds page size, and uses Unlock_userId_createdAt_idx", async () => {
    const targetUser = await makeUser(200);
    const noiseUser = await makeUser(200);
    const market = await loggingDb.market.create({
      data: { query: "smart home sensors", status: "ready" },
    });

    const bigReport = JSON.stringify({ summary: "s".repeat(12 * 1024) });
    const nicheData = Array.from({ length: 120 }, (_, i) => ({
      marketId: market.id,
      rank: i + 1,
      name: `Sensor Niche ${i + 1}`,
      teaser: "teaser",
      demand: 60,
      revenue: "$2k/mo",
      revenueNote: "note",
      reportJson: bigReport,
    }));
    await loggingDb.niche.createMany({ data: nicheData });
    const niches = await loggingDb.niche.findMany({
      where: { marketId: market.id },
      orderBy: { rank: "asc" },
      select: { id: true },
    });

    const baseTime = Date.now() - 1_000_000;
    await loggingDb.unlock.createMany({
      data: [
        ...niches.map((n, i) => ({
          userId: targetUser.id,
          nicheId: n.id,
          createdAt: new Date(baseTime + i * 1000),
        })),
        ...niches.map((n, i) => ({
          userId: noiseUser.id,
          nicheId: n.id,
          createdAt: new Date(baseTime + i * 1000),
        })),
      ],
    });

    await loggingDb.$executeRawUnsafe('ANALYZE "Unlock"');

    // Verify the index exists in pg_indexes
    const indexes = await loggingDb.$queryRawUnsafe<Array<{ indexname: string }>>(
      `SELECT indexname FROM pg_indexes WHERE tablename = 'Unlock' AND indexname = 'Unlock_userId_createdAt_idx'`
    );
    expect(indexes).toHaveLength(1);

    // Verify EXPLAIN uses Unlock_userId_createdAt_idx without a full user-history sort
    const explainRows = await loggingDb.$queryRawUnsafe<Array<{ "QUERY PLAN": string }>>(
      `EXPLAIN SELECT "id", "createdAt", "nicheId" FROM "Unlock" WHERE "userId" = '${targetUser.id}' ORDER BY "createdAt" DESC LIMIT ${DASHBOARD_PAGE_SIZE} OFFSET 0`
    );
    const planText = explainRows.map((r) => r["QUERY PLAN"]).join("\n");
    expect(planText).toContain("Unlock_userId_createdAt_idx");
    expect(planText).not.toContain("Sort");

    // Verify paginated query omits reportJson and keeps payload constant across pages
    loggedQueries.length = 0;
    const [page1, total] = await Promise.all([
      loggingDb.unlock.findMany({
        where: { userId: targetUser.id },
        orderBy: { createdAt: "desc" },
        skip: 0,
        take: DASHBOARD_PAGE_SIZE,
        select: {
          id: true,
          createdAt: true,
          niche: {
            select: {
              marketId: true,
              rank: true,
              name: true,
              market: { select: { query: true } },
            },
          },
        },
      }),
      loggingDb.unlock.count({ where: { userId: targetUser.id } }),
    ]);

    expect(total).toBe(120);
    expect(page1).toHaveLength(DASHBOARD_PAGE_SIZE);
    expect(page1[0].niche.rank).toBe(120);
    expect(page1[DASHBOARD_PAGE_SIZE - 1].niche.rank).toBe(96);

    for (const sql of loggedQueries) {
      expect(sql).not.toContain("reportJson");
    }

    const page1Bytes = Buffer.byteLength(JSON.stringify(page1), "utf8");
    // Unbounded include would be >1.4 MB (120 * 12 KB); projected page is only a few KB.
    expect(page1Bytes).toBeLessThan(10 * 1024);
  });
});

import { describe, it, expect } from "vitest";
import { getInMemoryDb } from "@/lib/mock-db";

describe("InMemoryDatabase select projections, pagination, and count", () => {
  it("supports market.findUnique with nested select and omits reportJson", async () => {
    const mockDb = getInMemoryDb();
    const market = await mockDb.market.create({
      data: { query: `mock-status-${Date.now()}`, status: "ready" },
    });
    await mockDb.niche.create({
      data: {
        marketId: market.id,
        rank: 2,
        name: "Second Niche",
        teaser: "Second teaser",
        demand: 70,
        revenue: "$2k/mo",
        revenueNote: "note 2",
        reportJson: JSON.stringify({ huge: "x".repeat(4096) }),
      },
    });
    await mockDb.niche.create({
      data: {
        marketId: market.id,
        rank: 1,
        name: "First Niche",
        teaser: "First teaser",
        demand: 90,
        revenue: "$5k/mo",
        revenueNote: "note 1",
        reportJson: JSON.stringify({ huge: "y".repeat(4096) }),
      },
    });

    const result = (await mockDb.market.findUnique({
      where: { id: market.id },
      select: {
        status: true,
        query: true,
        errorMsg: true,
        updatedAt: true,
        niches: {
          orderBy: { rank: "asc" },
          select: {
            id: true,
            rank: true,
            name: true,
            teaser: true,
            demand: true,
            revenue: true,
            revenueNote: true,
          },
        },
      },
    })) as Record<string, unknown> | null;

    expect(result).not.toBeNull();
    expect(Object.keys(result!).sort()).toEqual(["errorMsg", "niches", "query", "status", "updatedAt"]);
    expect("id" in result!).toBe(false);
    expect("createdAt" in result!).toBe(false);

    const niches = result!.niches as Array<Record<string, unknown>>;
    expect(niches).toHaveLength(2);
    expect(niches.map((n) => n.rank)).toEqual([1, 2]);
    for (const niche of niches) {
      expect(Object.keys(niche).sort()).toEqual([
        "demand",
        "id",
        "name",
        "rank",
        "revenue",
        "revenueNote",
        "teaser",
      ]);
      expect("reportJson" in niche).toBe(false);
      expect("marketId" in niche).toBe(false);
    }
  });

  it("supports niche.findUnique with select: { id: true } and omits reportJson", async () => {
    const mockDb = getInMemoryDb();
    const market = await mockDb.market.create({
      data: { query: `mock-confirm-${Date.now()}`, status: "ready" },
    });
    const created = await mockDb.niche.create({
      data: {
        marketId: market.id,
        rank: 1,
        name: "Checkout Niche",
        teaser: "teaser",
        demand: 80,
        revenue: "$3k/mo",
        revenueNote: "note",
        reportJson: JSON.stringify({ huge: "z".repeat(4096) }),
      },
    });

    const found = (await mockDb.niche.findUnique({
      where: { marketId_rank: { marketId: market.id, rank: 1 } },
      select: { id: true },
    })) as Record<string, unknown> | null;

    expect(found).toEqual({ id: created.id });
    expect("reportJson" in found!).toBe(false);
    expect("name" in found!).toBe(false);
  });

  it("supports unlock.findMany with nested select, skip/take pagination, and unlock.count", async () => {
    const mockDb = getInMemoryDb();
    const user = await mockDb.user.create({
      data: {
        email: `mock-dashboard-${Date.now()}@example.com`,
        passwordHash: "hash",
        credits: 100,
      },
    });
    const otherUser = await mockDb.user.create({
      data: {
        email: `mock-other-${Date.now()}@example.com`,
        passwordHash: "hash",
        credits: 10,
      },
    });
    const market = await mockDb.market.create({
      data: { query: `mock-market-${Date.now()}`, status: "ready" },
    });

    const createdUnlocks = [];
    for (let i = 1; i <= 7; i++) {
      const niche = await mockDb.niche.create({
        data: {
          marketId: market.id,
          rank: i,
          name: `Niche ${i}`,
          teaser: `teaser ${i}`,
          demand: 60 + i,
          revenue: "$1k/mo",
          revenueNote: "note",
          reportJson: JSON.stringify({ blob: "a".repeat(8192) }),
        },
      });
      const unlock = await mockDb.unlock.create({
        data: { userId: user.id, nicheId: niche.id },
      });
      // Assign distinct deterministic timestamps so desc ordering is unambiguous.
      const stored = mockDb.unlocks.get(unlock.id)!;
      stored.createdAt = new Date(1_700_000_000_000 + i * 1000);
      createdUnlocks.push(stored);
    }

    // Add one unlock for another user to verify count/findMany isolation.
    const firstNiche = Array.from(mockDb.niches.values()).find(
      (n) => n.marketId === market.id && n.rank === 1
    )!;
    await mockDb.unlock.create({
      data: { userId: otherUser.id, nicheId: firstNiche.id },
    });

    expect(await mockDb.unlock.count({ where: { userId: user.id } })).toBe(7);
    expect(await mockDb.unlock.count({ where: { userId: otherUser.id } })).toBe(1);
    expect(
      await mockDb.unlock.count({ where: { userId: user.id, niche: { marketId: market.id } } })
    ).toBe(7);

    const select = {
      id: true,
      createdAt: true,
      niche: {
        select: {
          marketId: true,
          rank: true,
          name: true,
          market: {
            select: {
              query: true,
            },
          },
        },
      },
    };

    const page1 = (await mockDb.unlock.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      skip: 0,
      take: 3,
      select,
    })) as Array<Record<string, unknown>>;

    const page2 = (await mockDb.unlock.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      skip: 3,
      take: 3,
      select,
    })) as Array<Record<string, unknown>>;

    const page3 = (await mockDb.unlock.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      skip: 6,
      take: 3,
      select,
    })) as Array<Record<string, unknown>>;

    expect(page1).toHaveLength(3);
    expect(page2).toHaveLength(3);
    expect(page3).toHaveLength(1);

    const names = [...page1, ...page2, ...page3].map(
      (u) => (u.niche as Record<string, unknown>).name
    );
    expect(names).toEqual([
      "Niche 7",
      "Niche 6",
      "Niche 5",
      "Niche 4",
      "Niche 3",
      "Niche 2",
      "Niche 1",
    ]);

    for (const row of page1) {
      expect(Object.keys(row).sort()).toEqual(["createdAt", "id", "niche"]);
      expect("userId" in row).toBe(false);
      expect("nicheId" in row).toBe(false);

      const niche = row.niche as Record<string, unknown>;
      expect(Object.keys(niche).sort()).toEqual(["market", "marketId", "name", "rank"]);
      expect("reportJson" in niche).toBe(false);
      expect("teaser" in niche).toBe(false);

      const m = niche.market as Record<string, unknown>;
      expect(Object.keys(m)).toEqual(["query"]);
      expect(m.query).toBe(market.query);
    }
  });
});

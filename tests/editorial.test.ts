import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import {
  canTransitionEditorialStatus,
  transitionEditorialStatus,
  markEditorialEdited,
  isApprovedForUnlock,
  applyEditorialEditsToContent,
} from "@/lib/editorial";
import { db, resetDb, makeUser, makeMarketWithNiches } from "./helpers";

vi.mock("@/lib/db", async () => {
  const { db } = await import("./helpers");
  return { db };
});

const { unlockNiche } = await import("@/lib/credits");

describe("editorial review state machine", () => {
  it("allows DRAFT -> IN_REVIEW -> APPROVED and APPROVED -> IN_REVIEW", () => {
    expect(canTransitionEditorialStatus("DRAFT", "IN_REVIEW")).toBe(true);
    expect(canTransitionEditorialStatus("IN_REVIEW", "APPROVED")).toBe(true);
    expect(canTransitionEditorialStatus("APPROVED", "IN_REVIEW")).toBe(true);
  });

  it("rejects jumping directly from DRAFT to APPROVED", () => {
    expect(canTransitionEditorialStatus("DRAFT", "APPROVED")).toBe(false);
    expect(() =>
      transitionEditorialStatus("DRAFT", "APPROVED", "editor@example.com")
    ).toThrow(/Invalid editorial transition/);
  });

  it("sets reviewerId and reviewedAt on approval and clears reviewedAt on edit", () => {
    const now = new Date("2026-12-25T12:00:00.000Z");
    const inReview = transitionEditorialStatus("DRAFT", "IN_REVIEW", "editor@example.com", now);
    expect(inReview).toEqual({
      editorialStatus: "IN_REVIEW",
      reviewerId: "editor@example.com",
      reviewedAt: null,
    });

    const approved = transitionEditorialStatus("IN_REVIEW", "APPROVED", "editor@example.com", now);
    expect(approved).toEqual({
      editorialStatus: "APPROVED",
      reviewerId: "editor@example.com",
      reviewedAt: now,
    });

    const edited = markEditorialEdited("editor@example.com");
    expect(edited).toEqual({
      editorialStatus: "IN_REVIEW",
      reviewerId: "editor@example.com",
      reviewedAt: null,
    });
  });

  it("only allows unlock when status is APPROVED", () => {
    expect(isApprovedForUnlock("DRAFT")).toBe(false);
    expect(isApprovedForUnlock("IN_REVIEW")).toBe(false);
    expect(isApprovedForUnlock("APPROVED")).toBe(true);
  });

  it("merges inline edits into report content cleanly", () => {
    const base = {
      name: "Original Name",
      teaser: "Original teaser",
      demand: 80,
      revenue: "$10k/mo",
      revenueNote: "note",
      thesis: "Original thesis",
      metrics: [{ label: "Demand", value: "80" }],
      trend: [10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 98, 100],
      trendStart: "Jan",
      trendEnd: "Dec",
      trendNote: "+50%",
      audience: "Original audience",
      audienceFacts: [{ k: "Spend", v: "$50" }],
      keywords: [{ term: "coffee", vol: "1k", kd: "10", growth: "+10%" }],
      competitors: [{ name: "Comp A", scale: "Small", gap: "Old gap" }],
      playbook: [{ num: "01", title: "Move", body: "Old body", margin: "50%" }],
      ideas: ["Idea 1"],
      sourcing: ["Source 1"],
      risks: [{ level: "Low", body: "Old risk" }],
      sources: [{ title: "Src", when: "today" }],
    };

    const updated = applyEditorialEditsToContent(base, {
      thesis: "Verified thesis",
      audience: "Verified audience",
    });

    expect(updated.thesis).toBe("Verified thesis");
    expect(updated.audience).toBe("Verified audience");
    expect(updated.name).toBe("Original Name");
  });
});

describe("unlockNiche editorial gating", () => {
  beforeEach(resetDb);
  afterAll(async () => {
    await db.$disconnect();
  });

  it("blocks paid unlock of DRAFT and IN_REVIEW niches without spending credits", async () => {
    const user = await makeUser(3);
    const { niches: draftNiches } = await makeMarketWithNiches(1, undefined, "DRAFT");
    const { niches: reviewNiches } = await makeMarketWithNiches(1, undefined, "IN_REVIEW");

    const draftResult = await unlockNiche(user.id, draftNiches[0].id);
    expect(draftResult).toEqual({ ok: false, reason: "not_approved" });

    const reviewResult = await unlockNiche(user.id, reviewNiches[0].id);
    expect(reviewResult).toEqual({ ok: false, reason: "not_approved" });

    const after = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.credits).toBe(3);
    expect(await db.unlock.count({ where: { userId: user.id } })).toBe(0);
  });

  it("allows paid unlock once a niche reaches APPROVED and keeps existing unlocks readable if re-edited", async () => {
    const user = await makeUser(2);
    const { niches } = await makeMarketWithNiches(1, undefined, "DRAFT");

    expect(await unlockNiche(user.id, niches[0].id)).toEqual({
      ok: false,
      reason: "not_approved",
    });

    await db.niche.update({
      where: { id: niches[0].id },
      data: {
        editorialStatus: "APPROVED",
        reviewerId: "editor@example.com",
        reviewedAt: new Date(),
      },
    });

    expect(await unlockNiche(user.id, niches[0].id)).toEqual({
      ok: true,
      alreadyOwned: false,
    });

    // Simulate an editor returning an already-unlocked niche to IN_REVIEW.
    // The user who already paid must retain read access.
    await db.niche.update({
      where: { id: niches[0].id },
      data: {
        editorialStatus: "IN_REVIEW",
        reviewedAt: null,
      },
    });

    expect(await unlockNiche(user.id, niches[0].id)).toEqual({
      ok: true,
      alreadyOwned: true,
    });
  });
});

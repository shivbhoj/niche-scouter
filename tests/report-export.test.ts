import { describe, expect, it } from "vitest";
import {
  areAllVerificationItemsChecked,
  createInitialVerificationState,
  formatReportForCopy,
} from "@/lib/format-report";
import type { NicheReport } from "@/lib/types";

const sampleReport: NicheReport = {
  id: "niche-1",
  rank: 1,
  name: "Adaptive Kitchen Utensils",
  teaser: "Ergonomic cooking tools for arthritis sufferers",
  demand: 82,
  revenue: "$18k/mo",
  revenueNote: "Estimated D2C margin",
  thesis: "Specialty ergonomic kitchenware has underserved modern aesthetics.",
  metrics: [{ label: "Search Demand", value: "82 / 100" }],
  trend: [40, 55, 70, 82],
  trendStart: "Q1 2025",
  trendEnd: "Q4 2025",
  trendNote: "+45% YoY",
  audience: "Adults 55+ and caregivers shopping for accessible homeware.",
  audienceFacts: [{ k: "Primary Channel", v: "Search & OT referrals" }],
  keywords: [{ term: "arthritis kitchen tools", vol: "14,200", kd: "24", growth: "+38%" }],
  competitors: [{ name: "Legacy Aid Co", scale: "$4M/yr", gap: "Clinical look and feel" }],
  playbook: [{ num: "01", title: "Starter Kit Bundle", body: "Sell 4-piece utensil set", margin: "68%" }],
  ideas: ["Weighted ceramic mug with wide grip"],
  sourcing: ["Silicone overmolding suppliers in Taiwan"],
  risks: [{ level: "Medium", body: "Tooling upfront cost for custom grips" }],
  sources: [{ title: "Google Trends Q4", when: "Dec 2025" }],
};

describe("pre-export verification checklist helpers", () => {
  it("starts with all checklist items unchecked", () => {
    const initial = createInitialVerificationState();
    expect(Object.values(initial).every((v) => v === false)).toBe(true);
    expect(areAllVerificationItemsChecked(initial)).toBe(false);
  });

  it("requires every checklist item to be checked before confirming", () => {
    const partial = {
      ...createInitialVerificationState(),
      "factual-sources": true,
      "data-accuracy": true,
    };
    expect(areAllVerificationItemsChecked(partial)).toBe(false);

    const complete = {
      ...partial,
      "brand-voice": true,
    };
    expect(areAllVerificationItemsChecked(complete)).toBe(true);
  });

  it("formats report sections for clipboard copy", () => {
    const text = formatReportForCopy(sampleReport, "accessible home goods");
    expect(text).toContain("# Adaptive Kitchen Utensils");
    expect(text).toContain("Market query: accessible home goods");
    expect(text).toContain("- Search Demand: 82 / 100");
    expect(text).toContain("- arthritis kitchen tools | Vol: 14,200 | KD: 24 | Growth: +38%");
    expect(text).toContain("- Legacy Aid Co ($4M/yr): Clinical look and feel");
    expect(text).toContain("01. Starter Kit Bundle (68%) — Sell 4-piece utensil set");
    expect(text).toContain("- Google Trends Q4 (Dec 2025)");
  });
});

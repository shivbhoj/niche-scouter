import { describe, it, expect, vi } from "vitest";
import {
  BRAND_VOICE_LIMITS,
  brandVoiceInputSchema,
  computeVoiceFingerprint,
  lintMarketNiches,
  type BrandVoiceProfileData,
} from "@/lib/brand-voice";
import {
  BrandVoiceLintError,
  buildSystemPrompt,
  executeGenerationLoop,
} from "@/lib/ai/generate-market";
import { fromSeed } from "@/lib/ai/from-seed";
import type { TupleNiche } from "@/lib/types";

function makeTupleNiche(over: Partial<TupleNiche> = {}): TupleNiche {
  return {
    name: "Precision Pour-Over Kettle",
    teaser: "A quiet, temperature-accurate kettle built for small apartments.",
    demand: 78,
    revenue: "$14k/mo",
    revenueNote: "top-quartile store",
    thesis: "Home brewers want tight thermal stability without bulky bases.",
    metrics: [
      ["Demand", "78"],
      ["Competition", "29"],
      ["Rev. potential", "$14k/mo"],
      ["Confidence", "High"],
    ],
    trend: [30, 34, 38, 41, 45, 49, 52, 58, 61, 66, 70, 75],
    trendStart: "Sep 2025",
    trendEnd: "Aug 2026",
    trendNote: "+80% search interest, 12 mo",
    audience: "Daily specialty coffee drinkers with compact kitchen counters.",
    audienceFacts: [
      ["Median spend", "$68 / order"],
      ["Repeat rate", "2.4 orders / yr"],
      ["Where they are", "Reddit, YouTube"],
    ],
    keywords: [
      ["compact gooseneck kettle", "9k/mo", "KD 11", "+64%"],
      ["small pour over kettle", "5k/mo", "KD 8", "+41%"],
    ],
    competitors: [["Two Etsy makers", "small", "Slow shipping and no PID control."]],
    playbook: [["01", "Launch compact SKU", "Ship a 600ml Matte Black unit.", "62% margin"]],
    ideas: ["600ml travel-ready electric gooseneck", "Countertop cord-wrap dock"],
    sourcing: ["Shenzhen OEM with 300-unit MOQ."],
    risks: [["Medium", "UL certification lead time."]],
    sources: [["Reddit r/coffee threads", "today"]],
    ...over,
  };
}

const SAMPLE_VOICE: BrandVoiceProfileData = {
  name: "Editorial Studio",
  toneDescriptors: ["Candid", "Evidence-led", "Crisp"],
  audienceVoice: "Independent hardware founders evaluating unit economics",
  styleRules: ["Lead with concrete numbers", "Keep sentences concise"],
  visualStyleCues: "Warm natural light, matte stoneware, minimal studio backdrop",
  bannedTerms: ["game-changer", "synergy"],
};

describe("brandVoiceInputSchema", () => {
  it("accepts and sanitizes a valid profile", () => {
    const parsed = brandVoiceInputSchema.parse({
      name: "  Editorial\n\tVoice  ",
      toneDescriptors: ["Candid", "candid", "  Direct "],
      audienceVoice: "Indie founders\r\nwho care about margins",
      styleRules: ["Use short sentences", ""],
      visualStyleCues: "Matte ceramics, soft daylight",
      bannedTerms: ["Synergy", "synergy", "game-changer"],
    });

    expect(parsed.name).toBe("Editorial Voice");
    expect(parsed.toneDescriptors).toEqual(["Candid", "Direct"]);
    expect(parsed.audienceVoice).toBe("Indie founders who care about margins");
    expect(parsed.styleRules).toEqual(["Use short sentences"]);
    expect(parsed.bannedTerms).toEqual(["Synergy", "game-changer"]);
  });

  it("enforces field length limits to guard against prompt injection and token bloat", () => {
    expect(() =>
      brandVoiceInputSchema.parse({
        name: "a".repeat(BRAND_VOICE_LIMITS.nameMax + 1),
      })
    ).toThrow();

    expect(() =>
      brandVoiceInputSchema.parse({
        name: "Valid",
        audienceVoice: "x".repeat(BRAND_VOICE_LIMITS.audienceVoiceMax + 1),
      })
    ).toThrow();

    expect(() =>
      brandVoiceInputSchema.parse({
        name: "Valid",
        bannedTerms: Array.from(
          { length: BRAND_VOICE_LIMITS.bannedTermsMaxItems + 1 },
          (_, i) => `term-${i}`
        ),
      })
    ).toThrow();
  });
});

describe("computeVoiceFingerprint", () => {
  it("returns empty string for null or empty profiles so default cache is preserved", () => {
    expect(computeVoiceFingerprint(null)).toBe("");
    expect(computeVoiceFingerprint(undefined)).toBe("");
    expect(
      computeVoiceFingerprint({
        name: "Empty",
        toneDescriptors: [],
        audienceVoice: "   ",
        styleRules: [],
        visualStyleCues: "",
        bannedTerms: [],
      })
    ).toBe("");
  });

  it("is deterministic across ordering and casing, and changes when directives change", () => {
    const fp1 = computeVoiceFingerprint(SAMPLE_VOICE);
    const fp2 = computeVoiceFingerprint({
      ...SAMPLE_VOICE,
      name: "Renamed Profile",
      toneDescriptors: ["crisp", "CANDID", "Evidence-led"],
      bannedTerms: ["SYNERGY", "game-changer"],
    });
    const fp3 = computeVoiceFingerprint({
      ...SAMPLE_VOICE,
      bannedTerms: ["game-changer", "synergy", "disruptive"],
    });

    expect(fp1).toHaveLength(16);
    expect(fp1).toBe(fp2);
    expect(fp1).not.toBe(fp3);
  });
});

describe("buildSystemPrompt", () => {
  it("returns the default prompt unchanged when no profile is supplied", () => {
    const base = buildSystemPrompt(null);
    expect(base).toBe(buildSystemPrompt(undefined));
    expect(base).not.toContain("BRAND VOICE & TERMINOLOGY GUIDELINES");
  });

  it("injects tone, audience voice, style rules, visual cues, and banned terms", () => {
    const prompt = buildSystemPrompt(SAMPLE_VOICE);
    expect(prompt).toContain("BRAND VOICE & TERMINOLOGY GUIDELINES");
    expect(prompt).toContain("Candid, Evidence-led, Crisp");
    expect(prompt).toContain("Independent hardware founders");
    expect(prompt).toContain("Lead with concrete numbers");
    expect(prompt).toContain("Warm natural light");
    expect(prompt).toContain('"game-changer"');
    expect(prompt).toContain('"synergy"');
  });
});

describe("lintMarketNiches", () => {
  it("flags banned terms across nested fields using case-insensitive word boundaries", () => {
    const clean = [fromSeed(makeTupleNiche())];
    expect(lintMarketNiches(clean, ["game-changer", "synergy"])).toEqual([]);

    const dirty = [
      fromSeed(
        makeTupleNiche({
          teaser: "A true Game-Changer for home brewers.",
          ideas: ["Cross-brand synergy bundle"],
        })
      ),
    ];
    const violations = lintMarketNiches(dirty, ["game-changer", "synergy"]);
    expect(violations).toHaveLength(2);
    expect(violations.map((v) => v.term)).toEqual(["game-changer", "synergy"]);
    expect(violations[0].locations).toContain("niches[0].teaser");
    expect(violations[1].locations).toContain("niches[0].ideas[0]");
  });

  it("avoids substring false positives on partial words", () => {
    const clean = [fromSeed(makeTupleNiche({ teaser: "Built for product managers." }))];
    expect(lintMarketNiches(clean, ["pro"])).toEqual([]);
  });
});

describe("executeGenerationLoop brand voice lint & repair", () => {
  it("repairs banned-term violations within the bounded retry loop", async () => {
    const dirtyJson = JSON.stringify({
      niches: [makeTupleNiche({ thesis: "This is a true game-changer for small kitchens." })],
    });
    const cleanJson = JSON.stringify({
      niches: [makeTupleNiche({ thesis: "This solves tight counter space with precise heat." })],
    });

    const runner = vi
      .fn()
      .mockResolvedValueOnce(dirtyJson)
      .mockResolvedValueOnce(cleanJson);

    const niches = await executeGenerationLoop("home coffee equipment", runner, SAMPLE_VOICE);

    expect(runner).toHaveBeenCalledTimes(2);
    expect(niches[0].thesis).toContain("tight counter space");

    // Second call should include a targeted repair instruction mentioning the banned term
    // and disable web_search tools.
    const secondCallArgs = runner.mock.calls[1];
    const messages = secondCallArgs[0];
    const tools = secondCallArgs[1];
    expect(tools).toEqual([]);
    const lastUserMessage = messages[messages.length - 1];
    expect(String(lastUserMessage.content)).toContain("game-changer");
  });

  it("bounds repair attempts so banned-term failures do not loop indefinitely", async () => {
    const alwaysDirty = JSON.stringify({
      niches: [makeTupleNiche({ teaser: "Unmatched synergy for every brewer." })],
    });

    const runner = vi.fn().mockResolvedValue(alwaysDirty);

    await expect(
      executeGenerationLoop("home coffee equipment", runner, SAMPLE_VOICE)
    ).rejects.toBeInstanceOf(BrandVoiceLintError);

    // 1 initial attempt + 2 repair attempts = 3 total calls
    expect(runner).toHaveBeenCalledTimes(3);
  });
});

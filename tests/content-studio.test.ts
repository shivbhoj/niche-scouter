import crypto from "node:crypto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { NicheReport } from "@/lib/types";
import {
  buildMarkdownExport,
  formatForChannel,
  htmlToMarkdown,
  sanitizeRichHtml,
  seedDraftFromReport,
  splitIntoXPosts,
  switchDraftChannel,
  validateChannelContent,
} from "@/lib/content-studio/formatters";
import {
  canTransitionApproval,
  getApprovalTransitionError,
  getPublishGateError,
  isPublishableStatus,
} from "@/lib/content-studio/workflow";
import {
  buildGhostAdminJwt,
  getAdapterStatuses,
  publishToCms,
  publishToWebhook,
  signWebhookPayload,
} from "@/lib/content-studio/publishers";
import type { SerializedDraft, SourceSeed } from "@/lib/content-studio/types";

const SAMPLE_REPORT: NicheReport = {
  id: "niche_1",
  rank: 1,
  name: "Home Espresso Dial-In Tools",
  teaser: "Precision accessories for prosumer home baristas.",
  demand: 88,
  revenue: "$18k/mo",
  revenueNote: "Estimated from search & D2C margins",
  thesis: "Home espresso hobbyists spend heavily on workflow repeatability.",
  metrics: [{ label: "Demand", value: "88/100" }],
  trend: [40, 55, 70, 88],
  trendStart: "2023",
  trendEnd: "2026",
  trendNote: "+120% YoY",
  audience: "Prosumer coffee enthusiasts upgrading from entry-level machines.",
  audienceFacts: [
    { k: "Spending", v: "$150-$400/yr on accessories" },
    { k: "Pain point", v: "Inconsistent extraction and channeling" },
  ],
  keywords: [
    { term: "wdt espresso tool", vol: "14,800", kd: "KD 24", growth: "+62%" },
    { term: "calibrated espresso tamper", vol: "9,200", kd: "KD 29", growth: "+41%" },
    { term: "espresso puck screen guide", vol: "5,400", kd: "KD 18", growth: "+84%" },
  ],
  competitors: [
    {
      name: "Generic Amazon Bundles",
      scale: "High volume",
      gap: "No dial-in instructions or grind calibration guides for beginners.",
    },
  ],
  playbook: [
    {
      num: "01",
      title: "Comparison + Email Course Funnel",
      body: "Publish side-by-side extraction tests and capture leads with a 5-day dial-in course.",
      margin: "68% margin",
    },
  ],
  ideas: [
    "Why 90% of home espresso channeling happens before you tamp",
    "The $40 WDT tool vs $180 magnetic distributor blind taste test",
  ],
  sourcing: ["Machined aluminum needles from Shenzhen"],
  risks: [{ level: "Medium", body: "Copycat listings on marketplaces" }],
  sources: [{ title: "Google Trends", when: "Q4 2026" }],
};

const SAMPLE_SEED: SourceSeed = {
  sourceType: "idea",
  sourceLabel: SAMPLE_REPORT.ideas[0],
  sourceDetail: "Deep dive on puck prep and WDT technique.",
  targetKeywords: ["wdt espresso tool", "calibrated espresso tamper"],
  checkedKeywords: [],
};

function makeDraft(overrides: Partial<SerializedDraft> = {}): SerializedDraft {
  return {
    id: "draft_test_1",
    userId: "user_1",
    nicheId: "niche_1",
    title: "Stop Espresso Channeling Before You Tamp",
    channelType: "blog",
    body: "<h2>Why puck prep matters</h2><p>Use a <strong>wdt espresso tool</strong> to break clumps.</p><ul><li>Distribute evenly</li><li>Tamp level</li></ul>",
    channelVariants: {},
    sourceSeed: SAMPLE_SEED,
    approvalStatus: "approved",
    approvedAt: "2026-12-24T12:00:00.000Z",
    publishedAt: null,
    publishHistory: [],
    createdAt: "2026-12-24T11:00:00.000Z",
    updatedAt: "2026-12-24T12:00:00.000Z",
    ...overrides,
  };
}

describe("Content Studio formatters & seeding", () => {
  it("seeds drafts from keyword, playbook, and idea sources", () => {
    const kwDraft = seedDraftFromReport(
      SAMPLE_REPORT,
      {
        sourceType: "keyword",
        sourceLabel: "wdt espresso tool",
        sourceDetail: "14,800 searches/mo",
        targetKeywords: ["wdt espresso tool"],
        checkedKeywords: [],
      },
      "blog"
    );
    expect(kwDraft.title).toContain("wdt espresso tool");
    expect(kwDraft.body).toContain("<h2>");
    expect(kwDraft.body).toContain("wdt espresso tool");

    const pbDraft = seedDraftFromReport(
      SAMPLE_REPORT,
      {
        sourceType: "playbook",
        sourceLabel: SAMPLE_REPORT.playbook[0].title,
        sourceDetail: SAMPLE_REPORT.playbook[0].body,
        targetKeywords: ["wdt espresso tool"],
        checkedKeywords: [],
      },
      "newsletter"
    );
    expect(pbDraft.body).toContain("Subject:");
    expect(pbDraft.body).toContain("Preview text:");

    const ideaDraft = seedDraftFromReport(SAMPLE_REPORT, SAMPLE_SEED, "video_script");
    expect(ideaDraft.body).toContain("[HOOK 0:00–0:15]");
    expect(ideaDraft.body).toContain("[CTA 3:00–3:30]");
  });

  it("formats a concept into all 5 channels with appropriate structure and limits", () => {
    const baseBody =
      "<p>Most espresso channeling starts with clumps in the portafilter.</p><p>Using a 0.35mm WDT tool fixes extraction yield immediately.</p>";

    const blog = formatForChannel("Puck Prep Guide", baseBody, SAMPLE_REPORT, SAMPLE_SEED, "blog");
    expect(blog.body).toContain("<h2>Puck Prep Guide</h2>");
    expect(blog.body).toContain("<ul>");

    const newsletter = formatForChannel("Puck Prep Guide", baseBody, SAMPLE_REPORT, SAMPLE_SEED, "newsletter");
    expect(newsletter.body).toContain("Subject:");
    expect(newsletter.body).toContain("Key takeaways");

    const linkedin = formatForChannel("Puck Prep Guide", baseBody, SAMPLE_REPORT, SAMPLE_SEED, "linkedin");
    const linkedinCheck = validateChannelContent("linkedin", linkedin.body);
    expect(linkedinCheck.withinLimits).toBe(true);
    expect(linkedin.body).toContain("#WdtEspressoTool");

    const xThread = formatForChannel("Puck Prep Guide", baseBody, SAMPLE_REPORT, SAMPLE_SEED, "x");
    const xCheck = validateChannelContent("x", xThread.body);
    expect(xCheck.withinLimits).toBe(true);
    expect(xCheck.xPosts?.length).toBeGreaterThanOrEqual(2);
    for (const post of xCheck.xPosts ?? []) {
      expect(post.length).toBeLessThanOrEqual(280);
    }

    const video = formatForChannel("Puck Prep Guide", baseBody, SAMPLE_REPORT, SAMPLE_SEED, "video_script");
    expect(video.body).toContain("[HOOK 0:00–0:15]");
    expect(video.body).toContain("B-Roll:");
  });

  it("splits long paragraphs into <= 280 character numbered X posts", () => {
    const longPara =
      "This is a very long explanation about espresso extraction dynamics that goes on and on with multiple detailed sentences about grind size, water temperature, pre-infusion pressure, puck resistance, channeling pathways, and taste balance so that it clearly exceeds two hundred and eighty characters by a wide margin.";
    const posts = splitIntoXPosts([longPara], 280);
    expect(posts.length).toBeGreaterThan(1);
    for (const [idx, post] of posts.entries()) {
      expect(post.startsWith(`${idx + 1}/${posts.length} `)).toBe(true);
      expect(post.length).toBeLessThanOrEqual(280);
    }
  });

  it("preserves user edits when switching between channels and returning", () => {
    const editedBlogBody = "<p>My custom handcrafted blog intro that must never be lost.</p>";
    const toLinkedin = switchDraftChannel({
      variants: {},
      currentChannel: "blog",
      currentTitle: "Custom Blog Title",
      currentBody: editedBlogBody,
      targetChannel: "linkedin",
      report: SAMPLE_REPORT,
      seed: SAMPLE_SEED,
    });

    expect(toLinkedin.channelType).toBe("linkedin");
    expect(toLinkedin.channelVariants.blog?.body).toBe(editedBlogBody);

    const editedLinkedinBody = "<p>My custom LinkedIn hook! #Espresso</p>";
    const backToBlog = switchDraftChannel({
      variants: toLinkedin.channelVariants,
      currentChannel: "linkedin",
      currentTitle: "Custom LinkedIn Title",
      currentBody: editedLinkedinBody,
      targetChannel: "blog",
      report: SAMPLE_REPORT,
      seed: SAMPLE_SEED,
    });

    expect(backToBlog.channelType).toBe("blog");
    expect(backToBlog.title).toBe("Custom Blog Title");
    expect(backToBlog.body).toBe(editedBlogBody);
    expect(backToBlog.channelVariants.linkedin?.body).toBe(editedLinkedinBody);
  });

  it("sanitizes unsafe HTML and exports clean Markdown with frontmatter", () => {
    const dirty =
      '<h2 onclick="alert(1)">Hello</h2><script>evil()</script><p>Read <a href="javascript:alert(1)">bad</a> and <a href="https://example.com">good</a>.</p>';
    const clean = sanitizeRichHtml(dirty);
    expect(clean).not.toContain("<script>");
    expect(clean).not.toContain("onclick");
    expect(clean).not.toContain("javascript:");

    const md = htmlToMarkdown(
      '<h2>Heading</h2><p><strong>Bold</strong> and <em>italic</em> with <a href="https://example.com">link</a>.</p><ul><li>One</li><li>Two</li></ul>'
    );
    expect(md).toContain("## Heading");
    expect(md).toContain("**Bold**");
    expect(md).toContain("*italic*");
    expect(md).toContain("[link](https://example.com)");
    expect(md).toContain("- One\n- Two");

    const exported = buildMarkdownExport(makeDraft(), SAMPLE_REPORT.name);
    expect(exported).toContain("---");
    expect(exported).toContain('niche: "Home Espresso Dial-In Tools"');
    expect(exported).toContain("# Stop Espresso Channeling Before You Tamp");
  });
});

describe("Content Studio human approval workflow", () => {
  it("enforces draft -> in_review -> approved before publishing", () => {
    expect(canTransitionApproval("draft", "in_review")).toBe(true);
    expect(canTransitionApproval("draft", "approved")).toBe(false);
    expect(canTransitionApproval("in_review", "approved")).toBe(true);
    expect(canTransitionApproval("in_review", "draft")).toBe(true);
    expect(getApprovalTransitionError("draft", "approved")).toContain("In Review");

    expect(isPublishableStatus("draft")).toBe(false);
    expect(isPublishableStatus("in_review")).toBe(false);
    expect(isPublishableStatus("approved")).toBe(true);
    expect(isPublishableStatus("published")).toBe(true);

    expect(getPublishGateError("draft")).toContain("blocked");
    expect(getPublishGateError("in_review")).toContain("blocked");
    expect(getPublishGateError("approved")).toBeNull();
  });
});

describe("Content Studio server-only publishing adapters", () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    delete process.env.CONTENT_WEBHOOK_URL;
    delete process.env.CONTENT_WEBHOOK_SECRET;
    delete process.env.GHOST_API_URL;
    delete process.env.GHOST_ADMIN_API_KEY;
    delete process.env.CMS_API_URL;
    delete process.env.CMS_API_TOKEN;
    delete process.env.CMS_PROVIDER;
  });

  afterEach(() => {
    process.env = { ...envBackup };
  });

  it("never exposes secrets or URLs in adapter status summaries", () => {
    process.env.CONTENT_WEBHOOK_URL = "https://hooks.secret.internal/publish";
    process.env.CONTENT_WEBHOOK_SECRET = "super-secret-hmac-key";
    process.env.CMS_API_URL = "https://cms.secret.internal/posts";
    process.env.CMS_API_TOKEN = "super-secret-cms-token";

    const statuses = getAdapterStatuses();
    const serialized = JSON.stringify(statuses);
    expect(statuses.webhook.configured).toBe(true);
    expect(statuses.cms.configured).toBe(true);
    expect(serialized).not.toContain("super-secret");
    expect(serialized).not.toContain("hooks.secret.internal");
    expect(serialized).not.toContain("cms.secret.internal");
  });

  it("signs webhook payloads with HMAC-SHA256 and records successful delivery", async () => {
    process.env.CONTENT_WEBHOOK_URL = "https://hooks.example.com/content";
    process.env.CONTENT_WEBHOOK_SECRET = "whsec_test_123";

    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      const timestamp = headers["X-NicheScouter-Timestamp"];
      const expectedSig = signWebhookPayload(String(init?.body), "whsec_test_123", timestamp);
      expect(headers["X-NicheScouter-Signature"]).toBe(expectedSig);
      return new Response(JSON.stringify({ id: "ext_42", url: "https://blog.example.com/p/42" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const record = await publishToWebhook(makeDraft(), SAMPLE_REPORT.name, mockFetch as unknown as typeof fetch);
    expect(record.status).toBe("succeeded");
    expect(record.statusCode).toBe(200);
    expect(record.externalId).toBe("ext_42");
    expect(record.target).toBe("hooks.example.com");
  });

  it("fails safely with actionable error on webhook network error", async () => {
    process.env.CONTENT_WEBHOOK_URL = "https://hooks.example.com/content";
    const failingFetch = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });

    const record = await publishToWebhook(makeDraft(), SAMPLE_REPORT.name, failingFetch as unknown as typeof fetch);
    expect(record.status).toBe("failed");
    expect(record.statusCode).toBeNull();
    expect(record.message).toContain("ECONNREFUSED");
    expect(record.message).toContain("local draft was preserved");
  });

  it("publishes to Ghost CMS with a valid HS256 JWT and handles custom CMS errors safely", async () => {
    const keyId = "64ab12cd34ef";
    const hexSecret = crypto.randomBytes(16).toString("hex");
    const jwt = buildGhostAdminJwt(`${keyId}:${hexSecret}`, 1700000000);
    expect(jwt.split(".")).toHaveLength(3);

    process.env.GHOST_API_URL = "https://demo.ghost.io";
    process.env.GHOST_ADMIN_API_KEY = `${keyId}:${hexSecret}`;

    const mockGhostFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("https://demo.ghost.io/ghost/api/admin/posts/?source=html");
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toMatch(/^Ghost /);
      return new Response(JSON.stringify({ posts: [{ id: "ghost_1", url: "https://demo.ghost.io/p/1" }] }), {
        status: 201,
      });
    });

    const okRecord = await publishToCms(makeDraft(), SAMPLE_REPORT.name, mockGhostFetch as unknown as typeof fetch);
    expect(okRecord.status).toBe("succeeded");
    expect(okRecord.externalId).toBe("ghost_1");

    // Test generic CMS HTTP 500 failure path
    delete process.env.GHOST_API_URL;
    delete process.env.GHOST_ADMIN_API_KEY;
    process.env.CMS_API_URL = "https://cms.example.com/api/posts";
    process.env.CMS_API_TOKEN = "tok_123";

    const failingCmsFetch = vi.fn(async () => new Response("Internal CMS Error", { status: 500 }));
    const failRecord = await publishToCms(makeDraft(), SAMPLE_REPORT.name, failingCmsFetch as unknown as typeof fetch);
    expect(failRecord.status).toBe("failed");
    expect(failRecord.statusCode).toBe(500);
    expect(failRecord.message).toContain("HTTP 500");
    expect(failRecord.message).toContain("local draft was preserved");
  });
});

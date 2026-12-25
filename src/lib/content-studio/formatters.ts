import type { NicheReport } from "@/lib/types";
import type {
  ChannelType,
  ChannelVariantsMap,
  SerializedDraft,
  SourceSeed,
} from "./types";

export interface ChannelConfig {
  id: ChannelType;
  label: string;
  shortLabel: string;
  description: string;
  maxChars: number | null;
  perPostMaxChars?: number;
  structureRules: string[];
}

export const CHANNEL_CONFIGS: Record<ChannelType, ChannelConfig> = {
  blog: {
    id: "blog",
    label: "Blog Post",
    shortLabel: "Blog",
    description: "Long-form SEO article with H2/H3 headings, keyword coverage, and CTA.",
    maxChars: null,
    structureRules: [
      "Open with a hook addressing the audience pain point",
      "Use H2/H3 subheadings targeting primary keywords",
      "Highlight competitor gaps with concrete examples",
      "Close with a clear call to action",
    ],
  },
  newsletter: {
    id: "newsletter",
    label: "Newsletter Issue",
    shortLabel: "Newsletter",
    description: "Scannable email issue with subject line, preview text, takeaways, and sign-off.",
    maxChars: 12000,
    structureRules: [
      "Include Subject Line and Preview Text at the top",
      "Keep paragraphs short (2-3 sentences) for mobile readers",
      "Include a bulleted Key Takeaways section",
      "End with a single reply or link CTA",
    ],
  },
  linkedin: {
    id: "linkedin",
    label: "LinkedIn Post",
    shortLabel: "LinkedIn",
    description: "High-retention feed post with hook line, concise bullets, and 3,000-char limit.",
    maxChars: 3000,
    structureRules: [
      "Lead with a 1-2 line hook before the fold",
      "Use single-sentence paragraphs and bullet points",
      "Stay within LinkedIn's 3,000 character limit",
      "Close with a discussion question and 3-5 relevant hashtags",
    ],
  },
  x: {
    id: "x",
    label: "X Thread",
    shortLabel: "X Thread",
    description: "Numbered thread where each post stays within the 280-character limit.",
    maxChars: null,
    perPostMaxChars: 280,
    structureRules: [
      "Format as numbered posts (1/N, 2/N, ...)",
      "Keep every individual post <= 280 characters",
      "Make post 1/N a standalone hook",
      "End the final post with a summary and CTA",
    ],
  },
  video_script: {
    id: "video_script",
    label: "Video Script",
    shortLabel: "Video Script",
    description: "Timestamped script with [HOOK], [INTRO], [BODY / B-ROLL], and [CTA] cues.",
    maxChars: 15000,
    structureRules: [
      "Open with a 15-second [HOOK 0:00-0:15]",
      "Include visual/B-roll cues alongside spoken copy",
      "Break body into 2-3 crisp teaching beats",
      "End with a spoken [CTA] and subscribe/link prompt",
    ],
  },
};

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Strip unsafe tags, event handler attributes, and javascript: URLs so
 * rich-text HTML is safe to persist and render in contentEditable / previews.
 */
export function sanitizeRichHtml(html: string): string {
  return html
    .replace(/<\s*(script|style|iframe|object|embed|form)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|style|iframe|object|embed|form)[^>]*\/?\s*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h1|h2|h3|h4|li|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function splitParagraphsFromHtml(html: string): string[] {
  const text = stripHtmlToText(html);
  return text
    .split(/\n+/)
    .map((line) => line.replace(/^\d+\/\d+\s*/, "").trim())
    .filter(Boolean);
}

/**
 * Splits arbitrary text into X posts that each fit cleanly within `maxLen`
 * (280 chars), accounting for the `i/N ` prefix.
 */
export function splitIntoXPosts(paragraphs: string[], maxLen = 280): string[] {
  const rawChunks: string[] = [];
  const budget = maxLen - 8; // reserve space for "12/12 "

  for (const para of paragraphs) {
    const clean = para.replace(/\s+/g, " ").trim();
    if (!clean) continue;
    if (clean.length <= budget) {
      rawChunks.push(clean);
      continue;
    }

    const sentences = clean.match(/[^.!?]+[.!?]*\s*/g) ?? [clean];
    let current = "";
    for (const sentence of sentences) {
      const s = sentence.trim();
      if (!s) continue;
      if (!current) {
        if (s.length <= budget) {
          current = s;
        } else {
          // Hard-wrap long sentence by words
          const words = s.split(/\s+/);
          let line = "";
          for (const w of words) {
            const candidate = line ? `${line} ${w}` : w;
            if (candidate.length <= budget) {
              line = candidate;
            } else {
              if (line) rawChunks.push(line);
              line = w.slice(0, budget);
            }
          }
          current = line;
        }
      } else if (`${current} ${s}`.length <= budget) {
        current = `${current} ${s}`;
      } else {
        rawChunks.push(current);
        current = s.length <= budget ? s : s.slice(0, budget);
      }
    }
    if (current) rawChunks.push(current);
  }

  if (rawChunks.length === 0) {
    return ["1/1 Start drafting your thread here."];
  }

  const total = rawChunks.length;
  return rawChunks.map((chunk, idx) => {
    const prefix = `${idx + 1}/${total} `;
    const allowed = maxLen - prefix.length;
    const trimmed = chunk.length > allowed ? `${chunk.slice(0, allowed - 1).trimEnd()}…` : chunk;
    return `${prefix}${trimmed}`;
  });
}

function makeHashtags(keywords: string[]): string {
  const tags = keywords
    .slice(0, 4)
    .map((k) =>
      k
        .replace(/[^a-zA-Z0-9\s]/g, "")
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join("")
    )
    .filter(Boolean)
    .map((t) => `#${t}`);
  return tags.length > 0 ? tags.join(" ") : "#ContentStrategy #NicheMarketing";
}

export function seedDraftFromReport(
  report: NicheReport,
  seed: SourceSeed,
  channel: ChannelType = "blog"
): { title: string; body: string } {
  const topKeywords =
    seed.targetKeywords.length > 0
      ? seed.targetKeywords
      : report.keywords.slice(0, 5).map((k) => k.term);
  const primaryKeyword = topKeywords[0] ?? report.name;
  const firstGap = report.competitors[0]
    ? `${report.competitors[0].name} leaves a clear gap: ${report.competitors[0].gap}`
    : "Existing players miss practical, audience-specific guidance.";
  const firstFact = report.audienceFacts[0]
    ? `${report.audienceFacts[0].k}: ${report.audienceFacts[0].v}`
    : report.audience;

  const baseTitle =
    seed.sourceType === "keyword"
      ? `${seed.sourceLabel}: Complete Guide for ${report.name}`
      : seed.sourceType === "playbook"
        ? `${seed.sourceLabel} — ${report.name}`
        : seed.sourceLabel;

  const paragraphs: string[] = [
    seed.sourceDetail || `How to win in ${report.name} by focusing on "${primaryKeyword}".`,
    `Audience context: ${report.audience}`,
    `Key signal — ${firstFact}`,
    `Competitor gap: ${firstGap}`,
    `Target keywords to weave in naturally: ${topKeywords.join(", ")}.`,
  ];

  return formatForChannel(baseTitle, paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n"), report, seed, channel);
}

/**
 * Formats existing user content into the target channel's structure WITHOUT
 * discarding user-authored paragraphs.
 */
export function formatForChannel(
  title: string,
  existingBodyHtml: string,
  report: NicheReport,
  seed: SourceSeed,
  targetChannel: ChannelType
): { title: string; body: string } {
  const userParagraphs = splitParagraphsFromHtml(existingBodyHtml);
  const keywords =
    seed.targetKeywords.length > 0
      ? seed.targetKeywords
      : report.keywords.slice(0, 4).map((k) => k.term);
  const safeTitle = title.trim() || `${report.name}: ${seed.sourceLabel}`;
  const intro = userParagraphs[0] ?? `Practical breakdown of ${seed.sourceLabel} for ${report.name}.`;
  const rest = userParagraphs.slice(1);

  switch (targetChannel) {
    case "blog": {
      const sectionsHtml =
        rest.length > 0
          ? rest.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n")
          : `<p>${escapeHtml(report.audience)}</p>`;
      const kwList = keywords.map((k) => `<li>${escapeHtml(k)}</li>`).join("");
      const body = [
        `<h2>${escapeHtml(safeTitle)}</h2>`,
        `<p>${escapeHtml(intro)}</p>`,
        `<h3>Why this matters right now</h3>`,
        sectionsHtml,
        `<h3>Actionable checklist</h3>`,
        `<ul>${kwList || `<li>${escapeHtml(seed.sourceLabel)}</li>`}</ul>`,
        `<h3>Next step</h3>`,
        `<p>Pick one angle above and ship your first asset for ${escapeHtml(report.name)} this week.</p>`,
      ].join("\n");
      return { title: safeTitle, body };
    }

    case "newsletter": {
      const preview = intro.slice(0, 110);
      const bodyParagraphs =
        rest.length > 0
          ? rest.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n")
          : `<p>${escapeHtml(report.thesis)}</p>`;
      const takeaways = (keywords.slice(0, 3).length > 0 ? keywords.slice(0, 3) : [seed.sourceLabel])
        .map((k) => `<li><strong>${escapeHtml(k)}</strong> — focus on the buyer problem first.</li>`)
        .join("");
      const body = [
        `<p><strong>Subject:</strong> ${escapeHtml(safeTitle)}</p>`,
        `<p><strong>Preview text:</strong> ${escapeHtml(preview)}</p>`,
        `<p>Hey there,</p>`,
        `<p>${escapeHtml(intro)}</p>`,
        `<h3>The breakdown</h3>`,
        bodyParagraphs,
        `<h3>Key takeaways</h3>`,
        `<ul>${takeaways}</ul>`,
        `<p>Hit reply and let me know which part you're testing first.</p>`,
      ].join("\n");
      return { title: safeTitle, body };
    }

    case "linkedin": {
      const hashtags = makeHashtags(keywords);
      const lines = [
        intro,
        ...rest.slice(0, 4),
        `What's your take on ${seed.sourceLabel}?`,
        hashtags,
      ];
      // Enforce 3,000 char ceiling gracefully without dropping early user lines
      const kept: string[] = [];
      let total = 0;
      for (const line of lines) {
        const addition = line.length + (kept.length > 0 ? 2 : 0);
        if (total + addition <= 2950) {
          kept.push(line);
          total += addition;
        }
      }
      const body = kept.map((l) => `<p>${escapeHtml(l)}</p>`).join("\n");
      return { title: safeTitle, body };
    }

    case "x": {
      const threadInputs = [
        `${safeTitle} — a quick thread:`,
        ...userParagraphs,
        `Bookmark this thread if you're building in ${report.name}.`,
      ];
      const posts = splitIntoXPosts(threadInputs, 280);
      const body = posts.map((post) => `<p>${escapeHtml(post)}</p>`).join("\n");
      return { title: safeTitle, body };
    }

    case "video_script": {
      const beat1 = rest[0] ?? report.audience;
      const beat2 =
        rest[1] ??
        (report.competitors[0]
          ? `Most competitors like ${report.competitors[0].name} miss this: ${report.competitors[0].gap}`
          : report.thesis);
      const extraBeats = rest
        .slice(2)
        .map((p) => `<p>${escapeHtml(p)}</p>`)
        .join("\n");
      const body = [
        `<h3>[HOOK 0:00–0:15]</h3>`,
        `<p>${escapeHtml(intro)}</p>`,
        `<h3>[INTRO 0:15–0:45]</h3>`,
        `<p><em>B-Roll:</em> Show search demand &amp; audience pain points for ${escapeHtml(report.name)}.</p>`,
        `<p>${escapeHtml(beat1)}</p>`,
        `<h3>[BODY / WALKTHROUGH 0:45–3:00]</h3>`,
        `<p>${escapeHtml(beat2)}</p>`,
        extraBeats,
        `<h3>[CTA 3:00–3:30]</h3>`,
        `<p>If you want the full ${escapeHtml(seed.sourceLabel)} breakdown, grab the link below and subscribe for the next teardown.</p>`,
      ]
        .filter(Boolean)
        .join("\n");
      return { title: safeTitle, body };
    }
  }
}

/**
 * Non-destructively switches between channel variants:
 * 1. Saves current channel's title & body into `variants[currentChannel]`.
 * 2. If `variants[targetChannel]` already exists, restores it verbatim (preserving user edits).
 * 3. Otherwise formats from the current content into `targetChannel`.
 */
export function switchDraftChannel(params: {
  variants: ChannelVariantsMap;
  currentChannel: ChannelType;
  currentTitle: string;
  currentBody: string;
  targetChannel: ChannelType;
  report: NicheReport;
  seed: SourceSeed;
}): {
  channelType: ChannelType;
  title: string;
  body: string;
  channelVariants: ChannelVariantsMap;
} {
  const now = new Date().toISOString();
  const nextVariants: ChannelVariantsMap = {
    ...params.variants,
    [params.currentChannel]: {
      title: params.currentTitle,
      body: params.currentBody,
      userEdited: true,
      updatedAt: now,
    },
  };

  const existingTarget = nextVariants[params.targetChannel];
  if (existingTarget) {
    return {
      channelType: params.targetChannel,
      title: existingTarget.title,
      body: existingTarget.body,
      channelVariants: nextVariants,
    };
  }

  const formatted = formatForChannel(
    params.currentTitle,
    params.currentBody,
    params.report,
    params.seed,
    params.targetChannel
  );
  nextVariants[params.targetChannel] = {
    title: formatted.title,
    body: formatted.body,
    userEdited: false,
    updatedAt: now,
  };

  return {
    channelType: params.targetChannel,
    title: formatted.title,
    body: formatted.body,
    channelVariants: nextVariants,
  };
}

export interface ChannelValidationResult {
  charCount: number;
  wordCount: number;
  maxChars: number | null;
  withinLimits: boolean;
  warnings: string[];
  xPosts?: { index: number; text: string; length: number; overLimit: boolean }[];
}

export function validateChannelContent(
  channel: ChannelType,
  bodyHtml: string
): ChannelValidationResult {
  const config = CHANNEL_CONFIGS[channel];
  const plain = stripHtmlToText(bodyHtml);
  const charCount = plain.length;
  const wordCount = plain ? plain.split(/\s+/).filter(Boolean).length : 0;
  const warnings: string[] = [];

  if (channel === "x") {
    const rawPosts = plain
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean);
    const xPosts = rawPosts.map((text, idx) => ({
      index: idx + 1,
      text,
      length: text.length,
      overLimit: text.length > 280,
    }));
    const overCount = xPosts.filter((p) => p.overLimit).length;
    if (overCount > 0) {
      warnings.push(`${overCount} post${overCount === 1 ? "" : "s"} exceed the 280-character X limit.`);
    }
    return {
      charCount,
      wordCount,
      maxChars: 280,
      withinLimits: overCount === 0,
      warnings,
      xPosts,
    };
  }

  let withinLimits = true;
  if (config.maxChars !== null && charCount > config.maxChars) {
    withinLimits = false;
    warnings.push(
      `Exceeds ${config.label} limit (${charCount.toLocaleString()} / ${config.maxChars.toLocaleString()} characters).`
    );
  }

  return {
    charCount,
    wordCount,
    maxChars: config.maxChars,
    withinLimits,
    warnings,
  };
}

/**
 * Converts rich-text HTML produced by the inline editor into clean Markdown.
 */
export function htmlToMarkdown(html: string): string {
  let md = sanitizeRichHtml(html);

  // Headings
  md = md.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (_, inner) => `# ${inlineHtmlToMd(inner)}\n\n`);
  md = md.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_, inner) => `## ${inlineHtmlToMd(inner)}\n\n`);
  md = md.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_, inner) => `### ${inlineHtmlToMd(inner)}\n\n`);

  // Blockquotes
  md = md.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner) => {
    const lines = inlineHtmlToMd(inner)
      .split("\n")
      .map((l) => `> ${l.trim()}`)
      .join("\n");
    return `${lines}\n\n`;
  });

  // Ordered lists
  md = md.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (_, inner) => {
    let idx = 1;
    const items = inner.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m: string, li: string) => {
      return `${idx++}. ${inlineHtmlToMd(li)}\n`;
    });
    return `${items}\n`;
  });

  // Unordered lists
  md = md.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, (_, inner) => {
    const items = inner.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m: string, li: string) => {
      return `- ${inlineHtmlToMd(li)}\n`;
    });
    return `${items}\n`;
  });

  // Paragraphs & divs
  md = md.replace(/<(p|div)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag, inner) => {
    const text = inlineHtmlToMd(inner).trim();
    return text ? `${text}\n\n` : "";
  });

  // Remaining inline markup
  md = inlineHtmlToMd(md);

  return md.replace(/\n{3,}/g, "\n\n").trim();
}

function inlineHtmlToMd(html: string): string {
  return html
    .replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, text) => {
      const cleanText = text.replace(/<[^>]+>/g, "").trim();
      return `[${cleanText || href}](${href})`;
    })
    .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t, inner) => `**${inner.trim()}**`)
    .replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t, inner) => `*${inner.trim()}*`)
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, inner) => `\`${inner.trim()}\``)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

export function buildMarkdownExport(draft: SerializedDraft, nicheName: string): string {
  const safeYaml = (v: string) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  const keywords = draft.sourceSeed.targetKeywords;
  const frontmatter = [
    "---",
    `title: ${safeYaml(draft.title)}`,
    `niche: ${safeYaml(nicheName)}`,
    `channel: ${safeYaml(draft.channelType)}`,
    `status: ${safeYaml(draft.approvalStatus)}`,
    `source_type: ${safeYaml(draft.sourceSeed.sourceType)}`,
    `source_seed: ${safeYaml(draft.sourceSeed.sourceLabel)}`,
    `keywords: [${keywords.map(safeYaml).join(", ")}]`,
    `updated_at: ${safeYaml(draft.updatedAt)}`,
    "---",
  ].join("\n");

  const markdownBody = htmlToMarkdown(draft.body);
  return `${frontmatter}\n\n# ${draft.title}\n\n${markdownBody}\n`;
}

export function slugifyFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "content-draft";
}

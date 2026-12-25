import Anthropic from "@anthropic-ai/sdk";
import { db } from "@/lib/db";
import { SEED_DATA } from "./seed-data";
import { fromSeed } from "./from-seed";
import { aiMarketSchema, normalizeNiche, MAX_NICHES } from "./schema";
import { extractJson } from "./extract-json";
import { addUsage, emptyUsage, formatUsage, type GenerationUsage } from "./cost";
import {
  buildBrandVoicePromptSection,
  lintMarketNiches,
  type BannedTermViolation,
  type BrandVoiceProfileData,
} from "@/lib/brand-voice";
import type { NicheReportContent } from "@/lib/types";

/**
 * How many times to hand a validation failure back to the model and ask
 * it to correct its own output before giving up. Research runs are slow
 * and billable, so re-prompting with the specific error is far cheaper
 * than discarding the work and starting over.
 */
const MAX_REPAIR_ATTEMPTS = 2;

export const MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5";

/**
 * A turn that uses server-side web search runs an internal loop; when it
 * reaches its iteration limit the turn comes back with
 * `stop_reason: "pause_turn"` and must be re-sent to continue. Without
 * this the research is silently truncated mid-flight and we try to parse
 * an incomplete answer.
 */
const MAX_PAUSE_RESUMES = 4;

/**
 * `max_tokens` bounds thinking *and* visible output together, and the
 * default model thinks. The report body alone is several thousand
 * tokens, so a tight cap truncates the JSON mid-object. Anything this
 * large must stream, or the request hits the SDK's HTTP timeout.
 */
const MAX_OUTPUT_TOKENS = 32_000;

/**
 * Per-request ceiling. Live research is genuinely slow — a measured run
 * with ten web searches took ~4 minutes of wall clock across its calls —
 * but it must not hang forever, or the market stays "pending" and the
 * client polls it indefinitely. Sized well above observed runtimes so a
 * normal generation is never killed mid-flight.
 */
const GENERATION_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * A market still "pending" after this long has almost certainly lost its
 * generation task (process restart, deploy, crash between the DB write
 * and the AI call finishing). Treat it as retryable rather than letting
 * it hang forever.
 */
export const STALE_PENDING_MS = 8 * 60 * 1000;

const SYSTEM_PROMPT = `You are Niche Scouter's research engine. Given a broad industry or hobby topic, you use live web search to find real, underserved sub-niches within it — small, specific opportunities where demand outpaces the quality or attention of existing sellers/creators/businesses.

For each niche you report on, ground your scoring and evidence in what you actually find through search: real competitor names or types, real keyword-shaped search phrases, plausible pricing and sourcing informed by what's genuinely available. Do not fabricate specific company names you have no basis for — prefer descriptive competitor categories ("Two Etsy makers", "One regional roaster") unless you found a real, named company via search.

Return ONLY a single JSON object (no markdown fences, no commentary before or after) matching exactly this shape:

{
  "niches": [
    {
      "name": string,                          // short niche name
      "teaser": string,                         // one sentence, no jargon
      "demand": number,                         // 1-100
      "revenue": string,                        // e.g. "$14k/mo"
      "revenueNote": string,                    // e.g. "top-quartile store"
      "thesis": string,                         // 1-2 sentences, the core insight
      "metrics": [["Demand","78"],["Competition","31"],["Rev. potential","$14k/mo"],["Confidence","High"]],
      "trend": [12 numbers 0-100, oldest to newest, relative search interest],
      "trendStart": string,                     // e.g. "Sep 2025"
      "trendEnd": string,                       // e.g. "Aug 2026"
      "trendNote": string,                      // e.g. "+118% search interest, 12 mo"
      "audience": string,                       // 2-3 sentences describing the buyer
      "audienceFacts": [["Median spend","$68 / order"],["Repeat rate","2.4 orders / yr"],["Where they are","Reddit, YouTube"]],
      "keywords": [["term","9.4k/mo","KD 11","+64%"], ... 4 rows],
      "competitors": [["Who","Scale","One-sentence gap in what they offer"], ... 3 rows],
      "playbook": [["01","Move title","1-2 sentence tactic","62% margin"], ... exactly 3 rows, numbered 01/02/03],
      "ideas": [6 short product/content idea strings],
      "sourcing": [3 sentences on realistic sourcing/supply/production],
      "risks": [["Low"|"Medium"|"High","1 sentence risk"], ... 3 rows],
      "sources": [["What was checked","today"|"yesterday"|"N days ago"], ... 5 rows]
    }
  ]
}

Return exactly 4 niches, ranked best-first by how underserved and viable they are. All numbers must be realistic and internally consistent (a niche with demand 80+ and competition under 20 is a strong pick; be honest, not uniformly optimistic).`;

/** Raised for problems whose text is safe to show an end user. */
class UserFacingError extends Error {}

/** Raised when generated report copy contains terms forbidden by the brand voice profile. */
export class BrandVoiceLintError extends Error {
  violations: BannedTermViolation[];

  constructor(violations: BannedTermViolation[]) {
    const summary = violations
      .map((v) => `"${v.term}" (in ${v.locations.join(", ")})`)
      .join("; ");
    super(`Brand voice lint failed — banned terms detected: ${summary}`);
    this.name = "BrandVoiceLintError";
    this.violations = violations;
  }
}

/**
 * Build the system prompt for market research.
 * When no brandVoice profile is provided, returns the exact default SYSTEM_PROMPT.
 */
export function buildSystemPrompt(
  brandVoice?: BrandVoiceProfileData | null
): string {
  const voiceSection = buildBrandVoicePromptSection(brandVoice);
  return voiceSection ? `${SYSTEM_PROMPT}\n${voiceSection}` : SYSTEM_PROMPT;
}

function textOf(response: Anthropic.Message): string {
  return response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");
}

/** Parse + validate + coerce to the layout's shape. */
export function parseMarketResponse(text: string): NicheReportContent[] {
  const parsed = aiMarketSchema.parse(extractJson(text));
  return parsed.niches
    .slice(0, MAX_NICHES)
    .map((n) => fromSeed(normalizeNiche(n)));
}

/** Parse, validate, and run post-generation banned-term linting when a brand voice profile is active. */
export function parseAndLintMarketResponse(
  text: string,
  brandVoice?: BrandVoiceProfileData | null
): NicheReportContent[] {
  const niches = parseMarketResponse(text);
  if (brandVoice?.bannedTerms?.length) {
    const violations = lintMarketNiches(niches, brandVoice.bannedTerms);
    if (violations.length > 0) {
      throw new BrandVoiceLintError(violations);
    }
  }
  return niches;
}

/**
 * Run one turn to completion, resuming across `pause_turn` boundaries.
 *
 * A turn using server-side web search pauses when its internal loop hits
 * the iteration limit. Resuming is just re-sending with the paused
 * assistant turn appended — deliberately *without* a new user message,
 * which is what tells the server to continue rather than start over.
 */
async function runTurn(
  client: Anthropic,
  messages: Anthropic.MessageParam[],
  tools: Anthropic.ToolUnion[],
  usage: GenerationUsage,
  systemPrompt: string
): Promise<Anthropic.Message> {
  for (let resume = 0; resume <= MAX_PAUSE_RESUMES; resume++) {
    const stream = client.messages.stream(
      {
        model: MODEL,
        max_tokens: MAX_OUTPUT_TOKENS,
        system: systemPrompt,
        tools,
        messages,
      },
      { timeout: GENERATION_TIMEOUT_MS }
    );
    const message = await stream.finalMessage();
    addUsage(usage, message.usage);

    if (message.stop_reason === "refusal") {
      throw new UserFacingError(
        "This topic was declined by the research model's safety filters. Try a different market."
      );
    }
    if (message.stop_reason !== "pause_turn") return message;

    messages.push({ role: "assistant", content: message.content });
  }
  throw new Error(`Research did not converge after ${MAX_PAUSE_RESUMES} resumes`);
}

export interface ResearchResult {
  niches: NicheReportContent[];
  usage: GenerationUsage;
}

/**
 * Research a topic and return both the niches and what they cost to
 * produce. Exported so the validation script can report real economics
 * without reimplementing the pipeline.
 */
export async function researchMarket(
  query: string,
  brandVoice?: BrandVoiceProfileData | null
): Promise<ResearchResult> {
  const usage = emptyUsage();
  const niches = await generateViaAi(query, usage, brandVoice);
  return { niches, usage };
}

export type TextTurnRunner = (
  messages: Anthropic.MessageParam[],
  tools: Anthropic.ToolUnion[],
  systemPrompt: string
) => Promise<string>;

/**
 * Execute the bounded generation + repair loop (handles both JSON schema
 * validation errors and brand-voice banned-term lint failures).
 */
export async function executeGenerationLoop(
  query: string,
  runTextTurn: TextTurnRunner,
  brandVoice?: BrandVoiceProfileData | null
): Promise<NicheReportContent[]> {
  const systemPrompt = buildSystemPrompt(brandVoice);
  const messages: Anthropic.MessageParam[] = [
    {
      role: "user",
      content: `Broad topic: "${query}"\n\nResearch this live and return the JSON object described in your instructions.`,
    },
  ];

  let lastError: unknown;

  for (let attempt = 0; attempt <= MAX_REPAIR_ATTEMPTS; attempt++) {
    // Only the first pass searches; repair turns reshape text the
    // model has already produced, so they need no tools.
    const tools: Anthropic.ToolUnion[] =
      attempt === 0
        ? [{ type: "web_search_20260209", name: "web_search", max_uses: 10 }]
        : [];

    const text = await runTextTurn(messages, tools, systemPrompt);

    try {
      return parseAndLintMarketResponse(text, brandVoice);
    } catch (err) {
      lastError = err;
      if (attempt === MAX_REPAIR_ATTEMPTS) break;

      const isLintFailure = err instanceof BrandVoiceLintError;
      // Show the model exactly what was wrong with its own output and
      // ask for a corrected body. Cheaper and far more reliable than
      // throwing away a completed research run.
      console.warn(
        `[generateMarket] attempt ${attempt + 1} failed ${isLintFailure ? "brand voice lint" : "validation"} for ${JSON.stringify(query)}; asking model to repair`,
        err instanceof Error ? err.message : err
      );
      messages.push({ role: "assistant", content: text.slice(0, 20000) });
      messages.push({
        role: "user",
        content: isLintFailure
          ? `That response violated the brand voice banned-terms policy: ${err.message}\n\n` +
            `Rewrite every offending phrase to completely remove all banned terms while preserving the research findings, tone, and exact JSON schema. ` +
            `Return the corrected JSON object only — no commentary, no markdown fences.`
          : `That response did not validate: ${err instanceof Error ? err.message : String(err)}\n\n` +
            `Return the corrected JSON object only — no commentary, no markdown fences. ` +
            `Keep the research findings identical; fix only the structure.`,
      });
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Model output failed validation");
}

async function generateViaAi(
  query: string,
  usage: GenerationUsage = emptyUsage(),
  brandVoice?: BrandVoiceProfileData | null
): Promise<NicheReportContent[]> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY not configured");
  const client = new Anthropic({ apiKey });

  try {
    return await executeGenerationLoop(
      query,
      async (messages, tools, systemPrompt) => {
        const response = await runTurn(client, messages, tools, usage, systemPrompt);
        return textOf(response);
      },
      brandVoice
    );
  } finally {
    // Log even on failure — a failed generation still costs money, and
    // that is exactly the case worth noticing.
    console.info(`[generateMarket] ${JSON.stringify(query)} — ${formatUsage(usage, MODEL)}`);
  }
}

function generateViaSeed(query: string): NicheReportContent[] | null {
  const seed = SEED_DATA[query];
  if (!seed) return null;
  return seed.map((n) => fromSeed(n));
}

export async function generateMarket(
  marketId: string,
  query: string,
  brandVoice?: BrandVoiceProfileData | null
) {
  try {
    let niches: NicheReportContent[] | null = null;

    if (process.env.ANTHROPIC_API_KEY) {
      niches = await generateViaAi(query, emptyUsage(), brandVoice);
    } else {
      niches = generateViaSeed(query);
      if (!niches) {
        throw new UserFacingError(
          "Live search isn't configured on this deployment, so only the example topics are available."
        );
      }
    }

    await db.$transaction([
      ...niches.map((n, i) =>
        db.niche.create({
          data: {
            marketId,
            rank: i + 1,
            name: n.name,
            teaser: n.teaser,
            demand: n.demand,
            revenue: n.revenue,
            revenueNote: n.revenueNote,
            reportJson: JSON.stringify(n),
          },
        })
      ),
      db.market.update({ where: { id: marketId }, data: { status: "ready" } }),
    ]);
  } catch (err) {
    // `errorMsg` is served to anonymous clients by /api/search/status, so
    // only deliberately-written copy goes in it. Raw provider errors and
    // Zod parse dumps can carry request details and internal shape, so
    // they stay in the server log.
    console.error(`[generateMarket] failed for query=${JSON.stringify(query)}`, err);
    await db.market.update({
      where: { id: marketId },
      data: {
        status: "error",
        errorMsg:
          err instanceof UserFacingError
            ? err.message
            : "We couldn't finish scouting this market. Try again in a moment.",
      },
    });
  }
}

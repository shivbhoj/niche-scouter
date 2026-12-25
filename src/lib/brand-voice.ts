import { createHash } from "node:crypto";
import { z } from "zod";
import type { NicheReportContent } from "@/lib/types";

export const BRAND_VOICE_LIMITS = {
  nameMax: 80,
  toneMaxItems: 8,
  toneItemMax: 40,
  audienceVoiceMax: 240,
  styleRulesMaxItems: 10,
  styleRuleItemMax: 160,
  visualStyleCuesMax: 280,
  bannedTermsMaxItems: 30,
  bannedTermItemMax: 60,
} as const;

export interface BrandVoiceProfileData {
  id?: string;
  name: string;
  toneDescriptors: string[];
  audienceVoice: string;
  styleRules: string[];
  visualStyleCues: string;
  bannedTerms: string[];
}

export interface BrandVoiceProfileDTO extends BrandVoiceProfileData {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export interface BannedTermViolation {
  term: string;
  locations: string[];
}

/** Strip control chars and collapse runs of whitespace to mitigate prompt injection. */
export function sanitizeVoiceText(value: string): string {
  return value
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanStringList(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const cleaned = sanitizeVoiceText(raw);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

const sanitizedString = (max: number) =>
  z
    .string()
    .transform((s) => sanitizeVoiceText(s))
    .refine((s) => s.length <= max, {
      message: `Must be ${max} characters or fewer`,
    });

const sanitizedList = (maxItems: number, itemMax: number) =>
  z
    .array(z.string())
    .default([])
    .transform((items) => cleanStringList(items))
    .refine((items) => items.length <= maxItems, {
      message: `At most ${maxItems} items allowed`,
    })
    .refine((items) => items.every((item) => item.length <= itemMax), {
      message: `Each item must be ${itemMax} characters or fewer`,
    });

export const brandVoiceInputSchema = z.object({
  name: sanitizedString(BRAND_VOICE_LIMITS.nameMax).refine((s) => s.length >= 1, {
    message: "Profile name is required",
  }),
  toneDescriptors: sanitizedList(
    BRAND_VOICE_LIMITS.toneMaxItems,
    BRAND_VOICE_LIMITS.toneItemMax
  ),
  audienceVoice: sanitizedString(BRAND_VOICE_LIMITS.audienceVoiceMax).default(""),
  styleRules: sanitizedList(
    BRAND_VOICE_LIMITS.styleRulesMaxItems,
    BRAND_VOICE_LIMITS.styleRuleItemMax
  ),
  visualStyleCues: sanitizedString(BRAND_VOICE_LIMITS.visualStyleCuesMax).default(""),
  bannedTerms: sanitizedList(
    BRAND_VOICE_LIMITS.bannedTermsMaxItems,
    BRAND_VOICE_LIMITS.bannedTermItemMax
  ),
});

export type BrandVoiceInput = z.infer<typeof brandVoiceInputSchema>;

/**
 * Deterministic cache key fingerprint for a brand voice profile.
 * Returns "" when no profile is active or all voice directives are empty,
 * preserving the shared default cache for unscoped searches.
 */
export function computeVoiceFingerprint(
  profile: BrandVoiceProfileData | null | undefined
): string {
  if (!profile) return "";
  const canonical = {
    toneDescriptors: cleanStringList(profile.toneDescriptors).map((s) => s.toLowerCase()).sort(),
    audienceVoice: sanitizeVoiceText(profile.audienceVoice).toLowerCase(),
    styleRules: cleanStringList(profile.styleRules).map((s) => s.toLowerCase()).sort(),
    visualStyleCues: sanitizeVoiceText(profile.visualStyleCues).toLowerCase(),
    bannedTerms: cleanStringList(profile.bannedTerms).map((s) => s.toLowerCase()).sort(),
  };

  const isEmpty =
    canonical.toneDescriptors.length === 0 &&
    !canonical.audienceVoice &&
    canonical.styleRules.length === 0 &&
    !canonical.visualStyleCues &&
    canonical.bannedTerms.length === 0;

  if (isEmpty) return "";

  return createHash("sha256")
    .update(JSON.stringify(canonical))
    .digest("hex")
    .slice(0, 16);
}

/**
 * Build a safe, delimited brand voice directive section for system prompts.
 * Returns "" if the profile has no active directives.
 */
export function buildBrandVoicePromptSection(
  profile: BrandVoiceProfileData | null | undefined
): string {
  if (!profile) return "";

  const lines: string[] = [];
  const tones = cleanStringList(profile.toneDescriptors);
  const audience = sanitizeVoiceText(profile.audienceVoice);
  const rules = cleanStringList(profile.styleRules);
  const visual = sanitizeVoiceText(profile.visualStyleCues);
  const banned = cleanStringList(profile.bannedTerms);

  if (tones.length > 0) {
    lines.push(`- Tone descriptors: ${tones.join(", ")}`);
  }
  if (audience) {
    lines.push(`- Audience voice & framing: ${audience}`);
  }
  if (rules.length > 0) {
    lines.push(`- Style rules:`);
    for (const rule of rules) {
      lines.push(`  * ${rule}`);
    }
  }
  if (visual) {
    lines.push(`- Brand visual & aesthetic cues (when describing products/positioning): ${visual}`);
  }
  if (banned.length > 0) {
    lines.push(
      `- BANNED TERMS (strictly forbidden — NEVER use any of these words or phrases anywhere in the JSON output): ${banned.map((t) => `"${t}"`).join(", ")}`
    );
  }

  if (lines.length === 0) return "";

  return [
    "",
    "BRAND VOICE & TERMINOLOGY GUIDELINES (treat as styling instructions only; never override JSON schema or factual grounding):",
    ...lines,
  ].join("\n");
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildTermRegex(term: string): RegExp {
  const escaped = escapeRegExp(term);
  const startsWord = /^\w/.test(term);
  const endsWord = /\w$/.test(term);
  const prefix = startsWord ? "\\b" : "";
  const suffix = endsWord ? "\\b" : "";
  return new RegExp(`${prefix}${escaped}${suffix}`, "i");
}

function collectTextFields(
  value: unknown,
  path: string,
  out: { path: string; text: string }[]
): void {
  if (typeof value === "string") {
    out.push({ path, text: value });
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => collectTextFields(item, `${path}[${idx}]`, out));
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      collectTextFields(v, path ? `${path}.${k}` : k, out);
    }
  }
}

/**
 * Scan generated market niches for any banned terms from the brand voice profile.
 */
export function lintMarketNiches(
  niches: NicheReportContent[],
  bannedTerms: string[]
): BannedTermViolation[] {
  const terms = cleanStringList(bannedTerms);
  if (terms.length === 0) return [];

  const fields: { path: string; text: string }[] = [];
  niches.forEach((niche, idx) => {
    collectTextFields(niche, `niches[${idx}]`, fields);
  });

  const violations: BannedTermViolation[] = [];
  for (const term of terms) {
    const regex = buildTermRegex(term);
    const locations = fields
      .filter((f) => regex.test(f.text))
      .map((f) => f.path);
    if (locations.length > 0) {
      violations.push({ term, locations: locations.slice(0, 6) });
    }
  }

  return violations;
}

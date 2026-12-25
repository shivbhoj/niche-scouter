import type { NicheReport } from "@/lib/types";

export const VERIFICATION_CHECKLIST_ITEMS = [
  {
    id: "factual-sources",
    title: "Factual claims & sources verified",
    description:
      "I have checked key factual claims and cited sources against primary references.",
  },
  {
    id: "data-accuracy",
    title: "Numerical claims & metrics checked",
    description:
      "I have reviewed demand trends, revenue estimates, keyword volumes, and margins for accuracy.",
  },
  {
    id: "brand-voice",
    title: "Brand voice & messaging reviewed",
    description:
      "I have confirmed the tone and recommendations match our brand voice before external sharing.",
  },
] as const;

export type VerificationItemId = (typeof VERIFICATION_CHECKLIST_ITEMS)[number]["id"];

export function createInitialVerificationState(): Record<VerificationItemId, boolean> {
  return {
    "factual-sources": false,
    "data-accuracy": false,
    "brand-voice": false,
  };
}

export function areAllVerificationItemsChecked(
  state: Record<VerificationItemId, boolean>
): boolean {
  return VERIFICATION_CHECKLIST_ITEMS.every((item) => Boolean(state[item.id]));
}

export function formatReportForCopy(report: NicheReport, query: string): string {
  const lines: string[] = [
    `# ${report.name}`,
    `Market query: ${query}`,
    "",
    report.thesis,
    "",
    "## Key Metrics",
    ...report.metrics.map((m) => `- ${m.label}: ${m.value}`),
    "",
    "## Demand Trend",
    `${report.trendStart} → ${report.trendEnd} (${report.trendNote})`,
    "",
    "## Audience Profile",
    report.audience,
    ...report.audienceFacts.map((a) => `- ${a.k}: ${a.v}`),
    "",
    "## Keyword Clusters",
    ...report.keywords.map((k) => `- ${k.term} | Vol: ${k.vol} | KD: ${k.kd} | Growth: ${k.growth}`),
    "",
    "## Competitor Breakdown",
    ...report.competitors.map((c) => `- ${c.name} (${c.scale}): ${c.gap}`),
    "",
    "## Monetization Playbook",
    ...report.playbook.map((p) => `${p.num}. ${p.title} (${p.margin}) — ${p.body}`),
    "",
    "## Product & Content Ideas",
    ...report.ideas.map((idea) => `- ${idea}`),
    "",
    "## Sourcing Notes",
    ...report.sourcing.map((note) => `- ${note}`),
    "",
    "## Risk Factors",
    ...report.risks.map((r) => `- [${r.level}] ${r.body}`),
    "",
    "## Sources",
    ...report.sources.map((s) => `- ${s.title} (${s.when})`),
  ];

  return lines.join("\n");
}

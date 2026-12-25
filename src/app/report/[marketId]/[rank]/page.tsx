import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { unlockNiche } from "@/lib/credits";
import type { NicheReport, NicheReportContent } from "@/lib/types";
import { ReportView } from "@/components/report-view";
import { serializeDraft } from "@/lib/content-studio/types";
import { getAdapterStatuses } from "@/lib/content-studio/publishers";

export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ marketId: string; rank: string }>;
  searchParams: Promise<{ draft?: string }>;
}) {
  const { marketId, rank: rankStr } = await params;
  const { draft: initialDraftId } = await searchParams;
  const rank = Number(rankStr);
  if (!Number.isInteger(rank)) redirect("/");

  const market = await db.market.findUnique({ where: { id: marketId } });
  if (!market) redirect("/");

  const niche = await db.niche.findUnique({ where: { marketId_rank: { marketId, rank } } });
  if (!niche) redirect(`/results?market=${marketId}`);

  const user = await getCurrentUser();
  if (!user) redirect(`/results?market=${marketId}&reveal=${rank}`);

  const result = await unlockNiche(user.id, niche.id);
  if (!result.ok) redirect(`/results?market=${marketId}&reveal=${rank}&paywall=1`);

  let content: NicheReportContent;
  try {
    content = JSON.parse(niche.reportJson) as NicheReportContent;
  } catch (err) {
    // Corrupt stored payload shouldn't 500 a user who just paid for it.
    // The unlock above already succeeded, so the credit isn't lost —
    // re-opening from the dashboard works once the row is repaired.
    console.error(`[report] unparseable reportJson for niche=${niche.id}`, err);
    redirect(`/results?market=${marketId}`);
  }
  const report: NicheReport = { id: niche.id, rank: niche.rank, ...content };

  const savedDraftRows = await db.contentDraft.findMany({
    where: { userId: user.id, nicheId: niche.id },
    orderBy: { updatedAt: "desc" },
  });

  return (
    <ReportView
      report={report}
      query={market.query}
      marketId={marketId}
      initialDrafts={savedDraftRows.map(serializeDraft)}
      initialDraftId={initialDraftId ?? null}
      adapters={getAdapterStatuses()}
    />
  );
}

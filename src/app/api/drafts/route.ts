import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import type { NicheReport, NicheReportContent } from "@/lib/types";
import { hasUnlockedNiche } from "@/lib/content-studio/authz";
import { sanitizeRichHtml, seedDraftFromReport } from "@/lib/content-studio/formatters";
import { getAdapterStatuses } from "@/lib/content-studio/publishers";
import { CreateDraftInputSchema, serializeDraft } from "@/lib/content-studio/types";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const nicheId = req.nextUrl.searchParams.get("nicheId") ?? undefined;
  if (nicheId) {
    const unlocked = await hasUnlockedNiche(user.id, nicheId);
    if (!unlocked) {
      return NextResponse.json(
        { error: "Unlock this niche report to access its content drafts." },
        { status: 403 }
      );
    }
  }

  const rows = await db.contentDraft.findMany({
    where: nicheId ? { userId: user.id, nicheId } : { userId: user.id },
    orderBy: { updatedAt: "desc" },
  });

  return NextResponse.json({
    drafts: rows.map(serializeDraft),
    adapters: getAdapterStatuses(),
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const rawBody = await req.json().catch(() => null);
  const parsed = CreateDraftInputSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid draft payload.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { nicheId, channelType, sourceSeed } = parsed.data;

  const unlocked = await hasUnlockedNiche(user.id, nicheId);
  if (!unlocked) {
    return NextResponse.json(
      { error: "Only users with an active unlock for this niche can create drafts." },
      { status: 403 }
    );
  }

  const niche = await db.niche.findUnique({ where: { id: nicheId } });
  if (!niche) {
    return NextResponse.json({ error: "Niche not found." }, { status: 404 });
  }

  let report: NicheReport;
  try {
    const content = JSON.parse(niche.reportJson) as NicheReportContent;
    report = { id: niche.id, rank: niche.rank, ...content };
  } catch {
    return NextResponse.json({ error: "Niche report data is unavailable." }, { status: 500 });
  }

  const seeded = seedDraftFromReport(report, sourceSeed, channelType);
  const title = parsed.data.title?.trim() || seeded.title;
  const body = sanitizeRichHtml(parsed.data.body ?? seeded.body);
  const now = new Date().toISOString();

  const initialVariants = {
    [channelType]: {
      title,
      body,
      userEdited: Boolean(parsed.data.body),
      updatedAt: now,
    },
  };

  const created = await db.contentDraft.create({
    data: {
      userId: user.id,
      nicheId: niche.id,
      title,
      channelType,
      body,
      channelVariantsJson: JSON.stringify(initialVariants),
      sourceSeedJson: JSON.stringify(sourceSeed),
      approvalStatus: "draft",
      publishHistoryJson: "[]",
    },
  });

  return NextResponse.json(
    {
      draft: serializeDraft(created),
      adapters: getAdapterStatuses(),
    },
    { status: 201 }
  );
}

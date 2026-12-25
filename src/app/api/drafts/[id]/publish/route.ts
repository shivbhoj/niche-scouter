import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { hasUnlockedNiche } from "@/lib/content-studio/authz";
import { getAdapterStatuses, publishToCms, publishToWebhook } from "@/lib/content-studio/publishers";
import { PublishDraftInputSchema, serializeDraft } from "@/lib/content-studio/types";
import { getPublishGateError } from "@/lib/content-studio/workflow";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { id } = await context.params;
  const existing = await db.contentDraft.findUnique({
    where: { id },
    include: { niche: true },
  });

  if (!existing || existing.userId !== user.id) {
    return NextResponse.json({ error: "Draft not found." }, { status: 404 });
  }

  const unlocked = await hasUnlockedNiche(user.id, existing.nicheId);
  if (!unlocked) {
    return NextResponse.json(
      { error: "Only users with an active unlock for this niche can publish drafts." },
      { status: 403 }
    );
  }

  const rawBody = await req.json().catch(() => null);
  const parsed = PublishDraftInputSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid publish request. Specify adapter: 'webhook' or 'cms'." },
      { status: 400 }
    );
  }

  const draft = serializeDraft(existing);
  const gateError = getPublishGateError(draft.approvalStatus);
  if (gateError) {
    return NextResponse.json({ error: gateError }, { status: 409 });
  }

  const nicheName = existing.niche?.name ?? "Unlocked Niche";
  const record =
    parsed.data.adapter === "webhook"
      ? await publishToWebhook(draft, nicheName)
      : await publishToCms(draft, nicheName);

  // Prepend newest attempt; keep last 25 attempts so payload stays bounded
  const nextHistory = [record, ...draft.publishHistory].slice(0, 25);

  const updated = await db.contentDraft.update({
    where: { id: existing.id },
    data: {
      publishHistoryJson: JSON.stringify(nextHistory),
      ...(record.status === "succeeded"
        ? {
            approvalStatus: "published",
            publishedAt: new Date(record.attemptedAt),
          }
        : {}),
    },
  });

  return NextResponse.json(
    {
      draft: serializeDraft(updated),
      delivery: record,
      adapters: getAdapterStatuses(),
    },
    { status: record.status === "succeeded" ? 200 : 502 }
  );
}

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { hasUnlockedNiche } from "@/lib/content-studio/authz";
import { buildMarkdownExport, slugifyFilename } from "@/lib/content-studio/formatters";
import { serializeDraft } from "@/lib/content-studio/types";

export async function GET(
  _req: NextRequest,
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
      { error: "Only users with an active unlock for this niche can export drafts." },
      { status: 403 }
    );
  }

  const draft = serializeDraft(existing);
  const nicheName = existing.niche?.name ?? "Unlocked Niche";
  const markdown = buildMarkdownExport(draft, nicheName);
  const filename = `${slugifyFilename(draft.title)}-${draft.channelType}.md`;

  return new NextResponse(markdown, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

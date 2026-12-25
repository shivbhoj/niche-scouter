import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import {
  applyEditorialEditsToContent,
  editorialEditsSchema,
  markEditorialEdited,
  normalizeEditorialStatus,
  transitionEditorialStatus,
} from "@/lib/editorial";
import type { NicheReportContent } from "@/lib/types";

const patchBodySchema = z.object({
  action: z.enum(["start_review", "approve"]).optional(),
  edits: editorialEditsSchema.optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ nicheId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { nicheId } = await context.params;
  const niche = await db.niche.findUnique({ where: { id: nicheId } });
  if (!niche) {
    return NextResponse.json({ error: "Niche not found" }, { status: 404 });
  }

  const rawBody = await req.json().catch(() => null);
  const parsed = patchBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid editorial update payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { action, edits } = parsed.data;
  if (!action && !edits) {
    return NextResponse.json(
      { error: "Provide an editorial action or inline edits" },
      { status: 400 }
    );
  }

  const currentStatus = normalizeEditorialStatus(niche.editorialStatus);
  const reviewerId = user.email;

  // If inline edits are submitted, apply them and force status to IN_REVIEW
  // while clearing any prior approval timestamp.
  if (edits) {
    let existingContent: NicheReportContent;
    try {
      existingContent = JSON.parse(niche.reportJson) as NicheReportContent;
    } catch {
      return NextResponse.json({ error: "Stored report payload is invalid" }, { status: 500 });
    }

    const updatedContent = applyEditorialEditsToContent(existingContent, edits);
    const nextMeta = markEditorialEdited(reviewerId);

    const updated = await db.niche.update({
      where: { id: niche.id },
      data: {
        name: updatedContent.name,
        teaser: updatedContent.teaser,
        reportJson: JSON.stringify(updatedContent),
        editorialStatus: nextMeta.editorialStatus,
        reviewerId: nextMeta.reviewerId,
        reviewedAt: nextMeta.reviewedAt,
      },
    });

    return NextResponse.json({
      id: updated.id,
      editorialStatus: normalizeEditorialStatus(updated.editorialStatus),
      reviewerId: updated.reviewerId,
      reviewedAt: updated.reviewedAt ? updated.reviewedAt.toISOString() : null,
      content: updatedContent,
    });
  }

  // Otherwise perform an explicit state machine transition.
  const targetStatus = action === "approve" ? "APPROVED" : "IN_REVIEW";
  let nextMeta;
  try {
    nextMeta = transitionEditorialStatus(currentStatus, targetStatus, reviewerId);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid editorial transition" },
      { status: 400 }
    );
  }

  const updated = await db.niche.update({
    where: { id: niche.id },
    data: {
      editorialStatus: nextMeta.editorialStatus,
      reviewerId: nextMeta.reviewerId,
      reviewedAt: nextMeta.reviewedAt,
    },
  });

  return NextResponse.json({
    id: updated.id,
    editorialStatus: normalizeEditorialStatus(updated.editorialStatus),
    reviewerId: updated.reviewerId,
    reviewedAt: updated.reviewedAt ? updated.reviewedAt.toISOString() : null,
  });
}

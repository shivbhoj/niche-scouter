import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { hasUnlockedNiche } from "@/lib/content-studio/authz";
import { sanitizeRichHtml } from "@/lib/content-studio/formatters";
import { getAdapterStatuses } from "@/lib/content-studio/publishers";
import {
  CHANNEL_TYPES,
  UpdateDraftInputSchema,
  serializeDraft,
  type ApprovalStatus,
  type ChannelVariantsMap,
} from "@/lib/content-studio/types";
import { getApprovalTransitionError } from "@/lib/content-studio/workflow";

async function loadAuthorizedDraft(userId: string, draftId: string) {
  const existing = await db.contentDraft.findUnique({ where: { id: draftId } });
  if (!existing || existing.userId !== userId) {
    return { error: NextResponse.json({ error: "Draft not found." }, { status: 404 }) };
  }
  const unlocked = await hasUnlockedNiche(userId, existing.nicheId);
  if (!unlocked) {
    return {
      error: NextResponse.json(
        { error: "An active unlock for this niche is required to access this draft." },
        { status: 403 }
      ),
    };
  }
  return { existing };
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
  const { id } = await context.params;
  const loaded = await loadAuthorizedDraft(user.id, id);
  if ("error" in loaded) return loaded.error;

  return NextResponse.json({
    draft: serializeDraft(loaded.existing),
    adapters: getAdapterStatuses(),
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
  const { id } = await context.params;
  const loaded = await loadAuthorizedDraft(user.id, id);
  if ("error" in loaded) return loaded.error;

  const rawBody = await req.json().catch(() => null);
  const parsed = UpdateDraftInputSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid update payload.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const current = serializeDraft(loaded.existing);
  const updates: {
    title?: string;
    channelType?: string;
    body?: string;
    channelVariantsJson?: string;
    sourceSeedJson?: string;
    approvalStatus?: string;
    approvedAt?: Date | null;
  } = {};

  if (parsed.data.approvalStatus !== undefined) {
    const nextStatus: ApprovalStatus = parsed.data.approvalStatus;
    if (nextStatus === "published" && current.approvalStatus !== "published") {
      return NextResponse.json(
        { error: "Use the publish endpoint to publish an approved draft." },
        { status: 409 }
      );
    }
    const transitionError = getApprovalTransitionError(current.approvalStatus, nextStatus);
    if (transitionError) {
      return NextResponse.json({ error: transitionError }, { status: 409 });
    }
    updates.approvalStatus = nextStatus;
    if (nextStatus === "approved") {
      updates.approvedAt = new Date();
    } else if (nextStatus === "draft" || nextStatus === "in_review") {
      updates.approvedAt = null;
    }
  }

  const nextTitle = parsed.data.title?.trim() ?? current.title;
  const nextChannel = parsed.data.channelType ?? current.channelType;
  const nextBody =
    parsed.data.body !== undefined ? sanitizeRichHtml(parsed.data.body) : current.body;

  if (parsed.data.title !== undefined) updates.title = nextTitle;
  if (parsed.data.channelType !== undefined) updates.channelType = nextChannel;
  if (parsed.data.body !== undefined) updates.body = nextBody;

  const mergedVariants: ChannelVariantsMap = { ...current.channelVariants };
  if (parsed.data.channelVariants) {
    for (const ch of CHANNEL_TYPES) {
      const incoming = parsed.data.channelVariants[ch];
      if (incoming) {
        mergedVariants[ch] = {
          title: incoming.title,
          body: sanitizeRichHtml(incoming.body),
          userEdited: incoming.userEdited,
          updatedAt: incoming.updatedAt,
        };
      }
    }
  }

  // Always snapshot the active channel's latest title/body so edits are preserved
  mergedVariants[nextChannel] = {
    title: nextTitle,
    body: nextBody,
    userEdited: true,
    updatedAt: new Date().toISOString(),
  };
  updates.channelVariantsJson = JSON.stringify(mergedVariants);

  if (parsed.data.sourceSeed !== undefined) {
    updates.sourceSeedJson = JSON.stringify(parsed.data.sourceSeed);
  }

  const updated = await db.contentDraft.update({
    where: { id: loaded.existing.id },
    data: updates,
  });

  return NextResponse.json({
    draft: serializeDraft(updated),
    adapters: getAdapterStatuses(),
  });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
  const { id } = await context.params;
  const loaded = await loadAuthorizedDraft(user.id, id);
  if ("error" in loaded) return loaded.error;

  await db.contentDraft.delete({ where: { id: loaded.existing.id } });
  return NextResponse.json({ ok: true });
}

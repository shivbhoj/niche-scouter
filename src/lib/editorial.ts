import { z } from "zod";
import type { EditorialStatus, NicheReportContent } from "@/lib/types";

export const EDITORIAL_STATUSES = ["DRAFT", "IN_REVIEW", "APPROVED"] as const;

export function normalizeEditorialStatus(status: string | null | undefined): EditorialStatus {
  if (status === "IN_REVIEW" || status === "APPROVED" || status === "DRAFT") {
    return status;
  }
  return "DRAFT";
}

/**
 * Editorial transitions strictly follow:
 *   DRAFT -> IN_REVIEW -> APPROVED
 *   APPROVED -> IN_REVIEW (on edit or re-review)
 * Direct jumps from DRAFT -> APPROVED are disallowed so every AI draft
 * goes through human review first.
 */
export function canTransitionEditorialStatus(
  from: EditorialStatus,
  to: EditorialStatus
): boolean {
  if (from === to) return true;
  if (from === "DRAFT" && to === "IN_REVIEW") return true;
  if (from === "IN_REVIEW" && to === "APPROVED") return true;
  if (from === "APPROVED" && to === "IN_REVIEW") return true;
  return false;
}

export interface EditorialTransitionResult {
  editorialStatus: EditorialStatus;
  reviewerId: string | null;
  reviewedAt: Date | null;
}

export function transitionEditorialStatus(
  current: EditorialStatus,
  target: EditorialStatus,
  reviewerId: string,
  now: Date = new Date()
): EditorialTransitionResult {
  if (!canTransitionEditorialStatus(current, target)) {
    throw new Error(`Invalid editorial transition from ${current} to ${target}`);
  }

  if (target === "APPROVED") {
    return {
      editorialStatus: "APPROVED",
      reviewerId,
      reviewedAt: now,
    };
  }

  return {
    editorialStatus: target,
    reviewerId,
    reviewedAt: null,
  };
}

/**
 * Any inline edit to a report moves it to IN_REVIEW and clears any prior
 * approval timestamp until the reviewer approves the updated version.
 */
export function markEditorialEdited(reviewerId: string): EditorialTransitionResult {
  return {
    editorialStatus: "IN_REVIEW",
    reviewerId,
    reviewedAt: null,
  };
}

export function isApprovedForUnlock(status: string | null | undefined): boolean {
  return status === "APPROVED";
}

export const editorialEditsSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  teaser: z.string().trim().min(1).max(500).optional(),
  thesis: z.string().trim().min(1).max(2000).optional(),
  audience: z.string().trim().min(1).max(2000).optional(),
  audienceFacts: z
    .array(z.object({ k: z.string().trim().min(1), v: z.string().trim().min(1) }))
    .max(6)
    .optional(),
  competitors: z
    .array(
      z.object({
        name: z.string().trim().min(1),
        scale: z.string().trim().min(1),
        gap: z.string().trim().min(1),
      })
    )
    .max(8)
    .optional(),
  playbook: z
    .array(
      z.object({
        num: z.string().trim().min(1),
        title: z.string().trim().min(1),
        body: z.string().trim().min(1),
        margin: z.string().trim().min(1),
      })
    )
    .max(6)
    .optional(),
  ideas: z.array(z.string().trim().min(1)).max(12).optional(),
  sourcing: z.array(z.string().trim().min(1)).max(8).optional(),
  risks: z
    .array(
      z.object({
        level: z.string().trim().min(1),
        body: z.string().trim().min(1),
      })
    )
    .max(8)
    .optional(),
});

export type EditorialEdits = z.infer<typeof editorialEditsSchema>;

export function applyEditorialEditsToContent(
  existing: NicheReportContent,
  edits: EditorialEdits
): NicheReportContent {
  return {
    ...existing,
    ...(edits.name !== undefined ? { name: edits.name } : {}),
    ...(edits.teaser !== undefined ? { teaser: edits.teaser } : {}),
    ...(edits.thesis !== undefined ? { thesis: edits.thesis } : {}),
    ...(edits.audience !== undefined ? { audience: edits.audience } : {}),
    ...(edits.audienceFacts !== undefined ? { audienceFacts: edits.audienceFacts } : {}),
    ...(edits.competitors !== undefined ? { competitors: edits.competitors } : {}),
    ...(edits.playbook !== undefined ? { playbook: edits.playbook } : {}),
    ...(edits.ideas !== undefined ? { ideas: edits.ideas } : {}),
    ...(edits.sourcing !== undefined ? { sourcing: edits.sourcing } : {}),
    ...(edits.risks !== undefined ? { risks: edits.risks } : {}),
  };
}

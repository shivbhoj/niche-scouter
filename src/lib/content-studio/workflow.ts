import type { ApprovalStatus } from "./types";

const ALLOWED_TRANSITIONS: Record<ApprovalStatus, readonly ApprovalStatus[]> = {
  draft: ["draft", "in_review"],
  in_review: ["in_review", "draft", "approved"],
  approved: ["approved", "in_review", "draft", "published"],
  published: ["published", "draft", "in_review", "approved"],
};

export const APPROVAL_LABELS: Record<ApprovalStatus, string> = {
  draft: "Draft",
  in_review: "In Review",
  approved: "Approved",
  published: "Published",
};

export function canTransitionApproval(from: ApprovalStatus, to: ApprovalStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function isPublishableStatus(status: ApprovalStatus): boolean {
  return status === "approved" || status === "published";
}

export function getApprovalTransitionError(from: ApprovalStatus, to: ApprovalStatus): string | null {
  if (canTransitionApproval(from, to)) return null;
  if (from === "draft" && to === "approved") {
    return "Drafts must move to In Review before being marked Approved.";
  }
  if (to === "published") {
    return "Draft must be explicitly moved to Approved before publishing.";
  }
  return `Cannot transition draft from "${from}" to "${to}".`;
}

export function getPublishGateError(status: ApprovalStatus): string | null {
  if (isPublishableStatus(status)) return null;
  if (status === "draft") {
    return "Publishing is blocked: move this draft to In Review and then explicitly approve it before publishing.";
  }
  return "Publishing is blocked: review and explicitly mark this draft as Approved before publishing.";
}

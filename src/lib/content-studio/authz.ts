import { db } from "@/lib/db";

/**
 * Verifies that `userId` holds an active Unlock record for `nicheId`.
 * Enforces the guardrail that only users who unlocked a niche can create,
 * read, edit, export, or publish drafts for it.
 */
export async function hasUnlockedNiche(userId: string, nicheId: string): Promise<boolean> {
  const unlock = await db.unlock.findUnique({
    where: { userId_nicheId: { userId, nicheId } },
  });
  return Boolean(unlock);
}

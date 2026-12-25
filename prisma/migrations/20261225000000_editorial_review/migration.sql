-- AlterTable
ALTER TABLE "Niche"
ADD COLUMN "editorialStatus" TEXT NOT NULL DEFAULT 'DRAFT',
ADD COLUMN "reviewerId" TEXT,
ADD COLUMN "reviewedAt" TIMESTAMP(3);

-- Preserve readability for niches that paying users have already unlocked.
UPDATE "Niche"
SET
  "editorialStatus" = 'APPROVED',
  "reviewerId" = 'system:migration',
  "reviewedAt" = CURRENT_TIMESTAMP
WHERE EXISTS (
  SELECT 1
  FROM "Unlock"
  WHERE "Unlock"."nicheId" = "Niche"."id"
);

-- CreateTable
CREATE TABLE "BrandVoiceProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "toneDescriptors" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "audienceVoice" TEXT NOT NULL DEFAULT '',
    "styleRules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "visualStyleCues" TEXT NOT NULL DEFAULT '',
    "bannedTerms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrandVoiceProfile_pkey" PRIMARY KEY ("id")
);

-- DropIndex
DROP INDEX "Market_query_key";

-- AlterTable
ALTER TABLE "Market" ADD COLUMN     "brandVoiceProfileId" TEXT,
ADD COLUMN     "voiceFingerprint" TEXT NOT NULL DEFAULT '';

-- CreateIndex
CREATE INDEX "BrandVoiceProfile_userId_idx" ON "BrandVoiceProfile"("userId");

-- CreateIndex
CREATE INDEX "Market_query_idx" ON "Market"("query");

-- CreateIndex
CREATE UNIQUE INDEX "Market_query_voiceFingerprint_key" ON "Market"("query", "voiceFingerprint");

-- AddForeignKey
ALTER TABLE "BrandVoiceProfile" ADD CONSTRAINT "BrandVoiceProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Market" ADD CONSTRAINT "Market_brandVoiceProfileId_fkey" FOREIGN KEY ("brandVoiceProfileId") REFERENCES "BrandVoiceProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "Poll" ADD COLUMN     "publicVotes" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Template" ADD COLUMN     "ownerId" TEXT;

-- CreateIndex
CREATE INDEX "Template_ownerId_createdAt_idx" ON "Template"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "Template_isPublic_category_idx" ON "Template"("isPublic", "category");

-- AddForeignKey
ALTER TABLE "Template" ADD CONSTRAINT "Template_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "Poll" ADD COLUMN     "allowUpvotes" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "answersLocked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "blockedTerms" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "maxEntries" INTEGER NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "VoteChoice" ADD COLUMN     "isHidden" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "upvoteCount" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "text" SET DATA TYPE VARCHAR(280);

-- CreateTable
CREATE TABLE "AnswerVote" (
    "id" TEXT NOT NULL,
    "answerId" TEXT NOT NULL,
    "voterId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnswerVote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AnswerVote_answerId_idx" ON "AnswerVote"("answerId");

-- CreateIndex
CREATE UNIQUE INDEX "AnswerVote_answerId_voterId_key" ON "AnswerVote"("answerId", "voterId");

-- AddForeignKey
ALTER TABLE "AnswerVote" ADD CONSTRAINT "AnswerVote_answerId_fkey" FOREIGN KEY ("answerId") REFERENCES "VoteChoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

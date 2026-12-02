-- DropIndex
DROP INDEX "Vote_pollId_voterId_key";

-- AlterTable
ALTER TABLE "Option" ADD COLUMN     "isCorrect" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Poll" ADD COLUMN     "quizMode" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "revealDelaySec" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "roundDurationSec" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "roundsMode" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Round" ADD COLUMN     "points" INTEGER NOT NULL DEFAULT 1000;

-- AlterTable
ALTER TABLE "Vote" ADD COLUMN     "roundId" TEXT;

-- CreateTable
CREATE TABLE "Score" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "voterId" TEXT NOT NULL,
    "displayName" VARCHAR(40) NOT NULL DEFAULT 'Player',
    "points" INTEGER NOT NULL DEFAULT 0,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "streak" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "Score_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Score_pollId_points_idx" ON "Score"("pollId", "points" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Score_pollId_voterId_key" ON "Score"("pollId", "voterId");

-- CreateIndex
CREATE INDEX "Round_status_endsAt_idx" ON "Round"("status", "endsAt");

-- CreateIndex
CREATE INDEX "Vote_pollId_voterId_idx" ON "Vote"("pollId", "voterId");

-- CreateIndex
CREATE INDEX "Vote_roundId_voterId_idx" ON "Vote"("roundId", "voterId");

-- AddForeignKey
ALTER TABLE "Vote" ADD CONSTRAINT "Vote_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "Round"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Score" ADD CONSTRAINT "Score_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "Poll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Partial unique indexes so single-round polls keep (pollId, voterId) uniqueness
-- and timed-round polls enforce (pollId, roundId, voterId) uniqueness.
CREATE UNIQUE INDEX "Vote_pollId_voterId_single_key" ON "Vote"("pollId", "voterId") WHERE "roundId" IS NULL;
CREATE UNIQUE INDEX "Vote_pollId_roundId_voterId_key" ON "Vote"("pollId", "roundId", "voterId") WHERE "roundId" IS NOT NULL;

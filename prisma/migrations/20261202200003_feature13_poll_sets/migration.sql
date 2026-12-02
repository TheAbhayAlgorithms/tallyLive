-- CreateTable
CREATE TABLE "PollSet" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "pollIds" TEXT[],
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "PollSet_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PollSet_ownerId_createdAt_idx" ON "PollSet"("ownerId", "createdAt");

-- AddForeignKey
ALTER TABLE "PollSet" ADD CONSTRAINT "PollSet_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

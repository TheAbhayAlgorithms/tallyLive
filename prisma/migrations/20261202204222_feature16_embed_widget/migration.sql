-- AlterTable
ALTER TABLE "Poll" ADD COLUMN     "allowedOrigins" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "embedEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "hideBranding" BOOLEAN NOT NULL DEFAULT false;

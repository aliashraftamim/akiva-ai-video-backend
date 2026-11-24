-- AlterTable
ALTER TABLE "boxes" ADD COLUMN     "accentColor" VARCHAR(16),
ADD COLUMN     "ctaLabel" VARCHAR(24),
ADD COLUMN     "highlights" TEXT[] DEFAULT ARRAY[]::TEXT[];

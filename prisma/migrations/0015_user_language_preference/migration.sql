-- Preserve the existing English experience for current accounts.
-- New accounts use Khmer by default via the schema default below.
ALTER TABLE "User"
ADD COLUMN "preferredLanguage" TEXT NOT NULL DEFAULT 'en';

ALTER TABLE "User"
ALTER COLUMN "preferredLanguage" SET DEFAULT 'km';

ALTER TABLE "User"
ADD CONSTRAINT "User_preferredLanguage_check"
CHECK ("preferredLanguage" IN ('km', 'en'));

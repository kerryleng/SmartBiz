ALTER TABLE "User"
ADD COLUMN "preferredLanguage" TEXT NOT NULL DEFAULT 'km';

ALTER TABLE "User"
ADD CONSTRAINT "User_preferredLanguage_check"
CHECK ("preferredLanguage" IN ('km', 'en'));

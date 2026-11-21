CREATE TABLE "MerchantCategoryPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "merchantKey" TEXT NOT NULL,
    "categoryId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MerchantCategoryPreference_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PersonalItemCategoryRule" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL,
    "categoryId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonalItemCategoryRule_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MerchantCategoryPreference_userId_merchantKey_key"
ON "MerchantCategoryPreference"("userId", "merchantKey");

CREATE UNIQUE INDEX "PersonalItemCategoryRule_userId_itemKey_key"
ON "PersonalItemCategoryRule"("userId", "itemKey");

ALTER TABLE "MerchantCategoryPreference"
ADD CONSTRAINT "MerchantCategoryPreference_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MerchantCategoryPreference"
ADD CONSTRAINT "MerchantCategoryPreference_categoryId_fkey"
FOREIGN KEY ("categoryId") REFERENCES "Category"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PersonalItemCategoryRule"
ADD CONSTRAINT "PersonalItemCategoryRule_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PersonalItemCategoryRule"
ADD CONSTRAINT "PersonalItemCategoryRule_categoryId_fkey"
FOREIGN KEY ("categoryId") REFERENCES "Category"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

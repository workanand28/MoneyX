ALTER TABLE "Goal"
ADD COLUMN "targetMonths" INTEGER,
ADD COLUMN "selectedOptionId" TEXT,
ADD COLUMN "plannedMonthlyPaise" BIGINT,
ADD COLUMN "plannedPocketPaise" BIGINT,
ADD COLUMN "plannedExtraPaise" BIGINT,
ADD COLUMN "plannedMonths" INTEGER,
ADD COLUMN "plannedStartedAt" TIMESTAMP(3);

CREATE TABLE "ExtraIncome" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amountPaise" BIGINT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExtraIncome_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ExtraIncome_userId_clientId_key"
ON "ExtraIncome"("userId", "clientId");
CREATE INDEX "ExtraIncome_userId_receivedAt_idx"
ON "ExtraIncome"("userId", "receivedAt");

ALTER TABLE "ExtraIncome"
ADD CONSTRAINT "ExtraIncome_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

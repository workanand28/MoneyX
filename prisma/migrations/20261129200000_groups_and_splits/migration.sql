CREATE TABLE "BillSplit" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "payerId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillSplit_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Share" ADD COLUMN "splitId" TEXT;

CREATE UNIQUE INDEX "BillSplit_billId_key" ON "BillSplit"("billId");
CREATE INDEX "BillSplit_groupId_createdAt_idx" ON "BillSplit"("groupId", "createdAt");

ALTER TABLE "BillSplit"
ADD CONSTRAINT "BillSplit_groupId_fkey"
FOREIGN KEY ("groupId") REFERENCES "Group"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BillSplit"
ADD CONSTRAINT "BillSplit_billId_fkey"
FOREIGN KEY ("billId") REFERENCES "Bill"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BillSplit"
ADD CONSTRAINT "BillSplit_payerId_fkey"
FOREIGN KEY ("payerId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Share"
ADD CONSTRAINT "Share_splitId_fkey"
FOREIGN KEY ("splitId") REFERENCES "BillSplit"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

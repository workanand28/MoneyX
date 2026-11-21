ALTER TABLE "Profile" ADD COLUMN "upiVpa" TEXT;

ALTER TABLE "Settlement"
ADD COLUMN "groupId" TEXT,
ADD COLUMN "recipientVpa" TEXT,
ADD COLUMN "senderConfirmedAt" TIMESTAMP(3),
ADD COLUMN "recipientConfirmedAt" TIMESTAMP(3);

CREATE INDEX "Settlement_groupId_status_idx" ON "Settlement"("groupId", "status");

ALTER TABLE "Settlement"
ADD CONSTRAINT "Settlement_groupId_fkey"
FOREIGN KEY ("groupId") REFERENCES "Group"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

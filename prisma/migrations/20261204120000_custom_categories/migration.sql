-- A user's own categories. Built-in ones keep "userId" null and stay shared.
ALTER TABLE "Category" ADD COLUMN "userId" TEXT;

CREATE INDEX "Category_userId_idx" ON "Category"("userId");

ALTER TABLE "Category"
ADD CONSTRAINT "Category_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

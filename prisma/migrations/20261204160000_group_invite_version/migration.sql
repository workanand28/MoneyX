-- Invite links carry the group's version; raising it turns off older links.
ALTER TABLE "Group" ADD COLUMN "inviteVersion" INTEGER NOT NULL DEFAULT 0;

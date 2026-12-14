-- CreateEnum
CREATE TYPE "WorkspaceRole" AS ENUM ('owner', 'admin', 'editor', 'moderator', 'viewer');

-- CreateTable: Workspace
CREATE TABLE "Workspace" (
    "id"        TEXT NOT NULL,
    "name"      TEXT NOT NULL,
    "slug"      TEXT NOT NULL,
    "plan"      TEXT NOT NULL DEFAULT 'free',
    "logoUrl"   TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Workspace_slug_key" ON "Workspace"("slug");

-- CreateTable: WorkspaceMember
CREATE TABLE "WorkspaceMember" (
    "id"          TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId"      TEXT,
    "role"        "WorkspaceRole" NOT NULL DEFAULT 'viewer',
    "inviteEmail" TEXT,
    "inviteToken" TEXT,
    "invitedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt"  TIMESTAMP(3),
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkspaceMember_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WorkspaceMember_inviteToken_key" ON "WorkspaceMember"("inviteToken");
CREATE UNIQUE INDEX "WorkspaceMember_workspaceId_userId_key" ON "WorkspaceMember"("workspaceId", "userId");

ALTER TABLE "WorkspaceMember"
    ADD CONSTRAINT "WorkspaceMember_workspaceId_fkey"
        FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WorkspaceMember"
    ADD CONSTRAINT "WorkspaceMember_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: AuditLog
CREATE TABLE "AuditLog" (
    "id"          TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId"      TEXT NOT NULL,
    "action"      TEXT NOT NULL,
    "metadata"    JSONB,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AuditLog_workspaceId_createdAt_idx" ON "AuditLog"("workspaceId", "createdAt" DESC);

ALTER TABLE "AuditLog"
    ADD CONSTRAINT "AuditLog_workspaceId_fkey"
        FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AuditLog"
    ADD CONSTRAINT "AuditLog_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Alter Stream: add workspaceId (nullable)
ALTER TABLE "Stream" ADD COLUMN "workspaceId" TEXT;

ALTER TABLE "Stream"
    ADD CONSTRAINT "Stream_workspaceId_fkey"
        FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Stream_workspaceId_idx" ON "Stream"("workspaceId");

-- Bootstrap: create a personal workspace for every existing user and migrate their streams
-- This runs as a function so we can iterate
DO $$
DECLARE
    u RECORD;
    ws_id TEXT;
BEGIN
    FOR u IN SELECT "id", "username", "email" FROM "User" LOOP
        -- Create workspace with slug = username
        ws_id := gen_random_uuid()::text;
        INSERT INTO "Workspace" ("id", "name", "slug", "plan", "createdAt", "updatedAt")
        VALUES (ws_id, u.username || '''s Channel', u.username, 'free', NOW(), NOW())
        ON CONFLICT ("slug") DO NOTHING;

        -- Fetch the actual workspace id (may already exist from conflict)
        SELECT "id" INTO ws_id FROM "Workspace" WHERE "slug" = u.username;

        -- Add user as owner
        INSERT INTO "WorkspaceMember" ("id", "workspaceId", "userId", "role", "invitedAt", "acceptedAt", "createdAt")
        VALUES (gen_random_uuid()::text, ws_id, u.id, 'owner', NOW(), NOW(), NOW())
        ON CONFLICT ("workspaceId", "userId") DO NOTHING;

        -- Associate existing streams to this workspace
        UPDATE "Stream" SET "workspaceId" = ws_id WHERE "userId" = u.id AND "workspaceId" IS NULL;
    END LOOP;
END $$;

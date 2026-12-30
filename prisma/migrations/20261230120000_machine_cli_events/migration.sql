-- CreateTable
CREATE TABLE "Machine" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "hostname" TEXT,
    "userLabel" TEXT,
    "tokenHash" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Machine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CliEvent" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "command" TEXT,
    "repo" TEXT,
    "rule" TEXT,
    "path" TEXT,
    "line" INTEGER,
    "fileHash" TEXT,
    "cliVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CliEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Machine_tokenHash_key" ON "Machine"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "CliEvent_eventId_key" ON "CliEvent"("eventId");

-- CreateIndex
CREATE INDEX "CliEvent_machineId_createdAt_idx" ON "CliEvent"("machineId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "CliEvent_repo_createdAt_idx" ON "CliEvent"("repo", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "CliEvent_type_createdAt_idx" ON "CliEvent"("type", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "CliEvent" ADD CONSTRAINT "CliEvent_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

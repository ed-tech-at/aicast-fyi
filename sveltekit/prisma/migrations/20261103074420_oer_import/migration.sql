-- CreateTable
CREATE TABLE "OerImport" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "userId" TEXT NOT NULL,
    "trackId" TEXT,
    "apiKeyLLMId" INTEGER,
    "apiKeyAudioId" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'converting',
    "fileName" TEXT,
    "mimeType" TEXT,
    "markdown" TEXT,
    "analysis" JSONB,
    "questions" JSONB,
    "teacherAnswers" JSONB,
    "agentLog" JSONB,
    "error" TEXT,

    CONSTRAINT "OerImport_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "OerImport" ADD CONSTRAINT "OerImport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OerImport" ADD CONSTRAINT "OerImport_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE SET NULL ON UPDATE CASCADE;

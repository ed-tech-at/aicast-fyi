ALTER TABLE "Audio" ADD COLUMN "fileName" TEXT;
ALTER TABLE "Audio" ADD COLUMN "sourceAudioId" TEXT;

ALTER TABLE "Audio"
ADD CONSTRAINT "Audio_sourceAudioId_fkey"
FOREIGN KEY ("sourceAudioId") REFERENCES "Audio"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Audio_sourceAudioId_idx" ON "Audio"("sourceAudioId");

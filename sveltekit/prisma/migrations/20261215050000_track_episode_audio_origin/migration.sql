ALTER TABLE "Audio" ADD COLUMN "sourceEpisodeId" TEXT;

CREATE INDEX "Audio_sourceEpisodeId_idx" ON "Audio"("sourceEpisodeId");

ALTER TABLE "Audio"
ADD CONSTRAINT "Audio_sourceEpisodeId_fkey"
FOREIGN KEY ("sourceEpisodeId") REFERENCES "Episode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

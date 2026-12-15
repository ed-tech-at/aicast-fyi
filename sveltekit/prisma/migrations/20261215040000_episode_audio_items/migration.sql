CREATE TABLE "EpisodeAudioItem" (
    "id" TEXT NOT NULL,
    "createdDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "episodeId" TEXT NOT NULL,
    "audioId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 10,
    "title" TEXT NOT NULL,

    CONSTRAINT "EpisodeAudioItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EpisodeAudioItem_episodeId_position_idx" ON "EpisodeAudioItem"("episodeId", "position");

ALTER TABLE "EpisodeAudioItem"
ADD CONSTRAINT "EpisodeAudioItem_episodeId_fkey"
FOREIGN KEY ("episodeId") REFERENCES "Episode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EpisodeAudioItem"
ADD CONSTRAINT "EpisodeAudioItem_audioId_fkey"
FOREIGN KEY ("audioId") REFERENCES "Audio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

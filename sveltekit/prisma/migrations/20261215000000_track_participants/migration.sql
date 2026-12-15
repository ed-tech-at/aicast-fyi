CREATE TABLE "TrackParticipant" (
    "id" TEXT NOT NULL,
    "createdDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "trackId" TEXT NOT NULL,
    "participantType" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "passwordHash" TEXT,
    "answers" TEXT,

    CONSTRAINT "TrackParticipant_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Episode"
ADD COLUMN "participantName" TEXT,
ADD COLUMN "participantId" TEXT;

CREATE UNIQUE INDEX "TrackParticipant_trackId_participantType_identifier_key"
ON "TrackParticipant"("trackId", "participantType", "identifier");

CREATE INDEX "TrackParticipant_trackId_idx" ON "TrackParticipant"("trackId");

ALTER TABLE "TrackParticipant"
ADD CONSTRAINT "TrackParticipant_trackId_fkey"
FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Episode"
ADD CONSTRAINT "Episode_participantId_fkey"
FOREIGN KEY ("participantId") REFERENCES "TrackParticipant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

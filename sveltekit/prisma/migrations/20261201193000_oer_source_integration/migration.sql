-- Store OER metadata and source passages for grounded podcast generation.
CREATE TABLE "OerSource" (
    "id" TEXT NOT NULL,
    "createdDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedDate" TIMESTAMP(3) NOT NULL,
    "trackId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "creators" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "doi" TEXT,
    "licenceId" TEXT NOT NULL,
    "licenceUrl" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'de',
    "publicationYear" INTEGER,
    "retrievedDate" TIMESTAMP(3),
    "adaptationNote" TEXT,

    CONSTRAINT "OerSource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OerPassage" (
    "id" TEXT NOT NULL,
    "createdDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedDate" TIMESTAMP(3) NOT NULL,
    "sourceId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "pageNumber" INTEGER,
    "position" INTEGER NOT NULL DEFAULT 10,

    CONSTRAINT "OerPassage_pkey" PRIMARY KEY ("id")
);

-- Prisma implicit many-to-many relation between segments and selected OER passages.
CREATE TABLE "_SegmentOerPassages" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL
);

-- Prisma implicit many-to-many relation recording passages used by generated text.
CREATE TABLE "_GeneratedTextOerPassages" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL
);

ALTER TABLE "Episode" ADD COLUMN "oerSourceSnapshot" TEXT;
ALTER TABLE "LLMGeneratedText" ADD COLUMN "sourceContextHash" TEXT;

CREATE UNIQUE INDEX "_SegmentOerPassages_AB_unique" ON "_SegmentOerPassages"("A", "B");
CREATE INDEX "_SegmentOerPassages_B_index" ON "_SegmentOerPassages"("B");
CREATE UNIQUE INDEX "_GeneratedTextOerPassages_AB_unique" ON "_GeneratedTextOerPassages"("A", "B");
CREATE INDEX "_GeneratedTextOerPassages_B_index" ON "_GeneratedTextOerPassages"("B");
CREATE INDEX "OerSource_trackId_idx" ON "OerSource"("trackId");
CREATE INDEX "OerPassage_sourceId_idx" ON "OerPassage"("sourceId");

ALTER TABLE "OerSource" ADD CONSTRAINT "OerSource_trackId_fkey"
    FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OerPassage" ADD CONSTRAINT "OerPassage_sourceId_fkey"
    FOREIGN KEY ("sourceId") REFERENCES "OerSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "_SegmentOerPassages" ADD CONSTRAINT "_SegmentOerPassages_A_fkey"
    FOREIGN KEY ("A") REFERENCES "OerPassage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "_SegmentOerPassages" ADD CONSTRAINT "_SegmentOerPassages_B_fkey"
    FOREIGN KEY ("B") REFERENCES "Segment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "_GeneratedTextOerPassages" ADD CONSTRAINT "_GeneratedTextOerPassages_A_fkey"
    FOREIGN KEY ("A") REFERENCES "LLMGeneratedText"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "_GeneratedTextOerPassages" ADD CONSTRAINT "_GeneratedTextOerPassages_B_fkey"
    FOREIGN KEY ("B") REFERENCES "OerPassage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

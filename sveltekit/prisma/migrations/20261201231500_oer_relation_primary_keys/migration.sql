-- Match Prisma's expected compound primary keys for implicit many-to-many relations.
ALTER TABLE "_GeneratedTextOerPassages"
    ADD CONSTRAINT "_GeneratedTextOerPassages_AB_pkey" PRIMARY KEY ("A", "B");

DROP INDEX "_GeneratedTextOerPassages_AB_unique";

ALTER TABLE "_SegmentOerPassages"
    ADD CONSTRAINT "_SegmentOerPassages_AB_pkey" PRIMARY KEY ("A", "B");

DROP INDEX "_SegmentOerPassages_AB_unique";

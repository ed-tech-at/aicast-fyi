ALTER TABLE "LLMGeneratedText"
ADD COLUMN "provider" TEXT,
ADD COLUMN "model" TEXT;

CREATE INDEX "LLMGeneratedText_segmentId_provider_model_idx"
ON "LLMGeneratedText"("segmentId", "provider", "model");

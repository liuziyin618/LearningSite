CREATE UNIQUE INDEX "User_single_admin" ON "User" (("role")) WHERE "role" = 'admin';
ALTER TABLE "MathCarry" ADD CONSTRAINT "MathCarry_valid_seconds" CHECK ("seconds" >= 0 AND "seconds" < 180);
ALTER TABLE "WordProgress" ADD CONSTRAINT "WordProgress_nonnegative" CHECK ("passedCount" >= 1 AND "reviewCount" >= 0 AND "extraReviews" >= 0);
CREATE FUNCTION prevent_ledger_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'LedgerEntry is immutable; insert a reversal instead';
END;
$$;
CREATE TRIGGER ledger_immutable BEFORE UPDATE OR DELETE ON "LedgerEntry"
FOR EACH ROW EXECUTE FUNCTION prevent_ledger_mutation();
CREATE FUNCTION protect_admin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."role" = 'admin' AND (TG_OP = 'DELETE' OR NEW."role" <> 'admin' OR NOT NEW."active") THEN
    RAISE EXCEPTION 'The sole administrator cannot be removed or disabled';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER admin_protected BEFORE UPDATE OR DELETE ON "User"
FOR EACH ROW EXECUTE FUNCTION protect_admin();

CREATE UNIQUE INDEX "MathRun_one_active" ON "MathRun"("childId","topicCode") WHERE "status"='active';
ALTER TABLE "MathRun" ADD CONSTRAINT "MathRun_stage_check" CHECK ("stage" BETWEEN 1 AND 5);
ALTER TABLE "MathStageProgress" ADD CONSTRAINT "MathStageProgress_stage_check" CHECK ("stage" BETWEEN 1 AND 5);
ALTER TABLE "WordProgress" ADD CONSTRAINT "WordProgress_reviewIntervalDays_check" CHECK ("reviewIntervalDays" BETWEEN 1 AND 120);
ALTER TABLE "VocabularyDraft" ADD CONSTRAINT "VocabularyDraft_status_check" CHECK ("status" IN ('pending','imported','known','deleted'));
ALTER TABLE "VocabularyDraft" ADD CONSTRAINT "VocabularyDraft_version_check" CHECK ("version" >= 1);
ALTER TABLE "OiProgress" ADD CONSTRAINT "OiProgress_queue_state" CHECK ("queuePosition" IS NULL OR NOT "completed");

CREATE FUNCTION enforce_word_pronunciation_content() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."bookCode" = 'grammar' AND NEW."status" = 'active' AND (
    length(btrim(NEW."phoneticUK")) = 0 OR length(btrim(NEW."phoneticUS")) = 0 OR
    NEW."pronunciationKey" <> encode(sha256(convert_to(concat_ws(chr(31), NEW."term", NEW."bookCode", NEW."meaning", NEW."grammar", NEW."phoneticUK", NEW."phoneticUS"), 'UTF8')), 'hex')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'Word_active_pronunciation_required',
      MESSAGE = '启用词条必须具备英美音标、对应录音核验及匹配当前内容的pronunciationKey；请使用统一录入入口完成核验，或保留pending';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "Word_active_pronunciation_required"
BEFORE INSERT OR UPDATE OF "status", "term", "bookCode", "meaning", "grammar", "phoneticUK", "phoneticUS", "pronunciationKey"
ON "Word" FOR EACH ROW EXECUTE FUNCTION enforce_word_pronunciation_content();

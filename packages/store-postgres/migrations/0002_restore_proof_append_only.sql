-- Restore proofs are append-only, like audit entries: reject UPDATE and DELETE at the database,
-- whatever the caller. A correction is a new proof.
CREATE FUNCTION records_reject_restore_proof_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'restore-proof records are append-only' USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER records_restore_proof_append_only
  BEFORE UPDATE OR DELETE ON records
  FOR EACH ROW WHEN (OLD.type = 'restore-proof')
  EXECUTE FUNCTION records_reject_restore_proof_change();

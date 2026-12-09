-- 0001_init: the built-in record store (ADR-0011, research R10).
-- One generic table holds every record type. `type` is the record type, `id` the store-independent
-- id, `version` the compare-and-set counter, `body` the full record as JSON. `seq` is set only for
-- append-only types and is gap-free per type. `created_at` drives time-range queries and ordering.

CREATE TABLE records (
  type       text        NOT NULL,
  id         text        NOT NULL,
  version    integer     NOT NULL,
  created_at timestamptz NOT NULL,
  seq        bigint,
  body       jsonb       NOT NULL,
  PRIMARY KEY (type, id)
);

CREATE INDEX records_type_created_at_idx ON records (type, created_at DESC, id DESC);
CREATE INDEX records_type_seq_idx ON records (type, seq);

-- Audit entries are append-only: reject UPDATE and DELETE at the database, whatever the caller.
CREATE FUNCTION records_reject_audit_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit records are append-only' USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER records_audit_append_only
  BEFORE UPDATE OR DELETE ON records
  FOR EACH ROW WHEN (OLD.type = 'audit')
  EXECUTE FUNCTION records_reject_audit_change();
